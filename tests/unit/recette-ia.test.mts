import assert from 'node:assert/strict';
import { createServer, type ServerResponse } from 'node:http';
import { test } from 'node:test';
import { configForReceipt, runReceipt, type SmokeConfig } from '../../scripts/recette-ia.mjs';

const allow = ['--autoriser-1-appel'];
const account = { kind: 'login' as const, email: 'essai@example.test', password: 'fixture-local-only' };
const shapeEnv = {
  VENDIAI_RECETTE_URL: 'https://recette.example.test',
  VENDIAI_RECETTE_EMAIL: account.email,
  VENDIAI_RECETTE_PASSWORD: account.password,
};
test('la recette IA réelle exige un consentement explicite au coût et refuse la CI', () => {
  assert.throws(() => configForReceipt([], shapeEnv), /peut être facturé/);
  assert.throws(() => configForReceipt(allow, { ...shapeEnv, GITHUB_ACTIONS: 'true' }), /pas tourner en CI/);
});
test('la recette IA n’accepte que l’origine exacte et un compte de test', () => {
  assert.throws(
    () => configForReceipt(allow, { ...shapeEnv, VENDIAI_RECETTE_URL: 'http://recette.example.test' }),
    /origine exacte/,
  );
  assert.throws(
    () => configForReceipt(allow, { ...shapeEnv, VENDIAI_RECETTE_URL: 'https://recette.example.test/creer' }),
    /origine exacte/,
  );
  assert.throws(() => configForReceipt(allow, { ...shapeEnv, VENDIAI_RECETTE_EMAIL: '' }), /compte de test/);
  assert.equal(configForReceipt([...allow, '--langue=ar'], shapeEnv).language, 'ar');
  assert.equal(configForReceipt([...allow, '--mode=reflexion'], shapeEnv).mode, 'strategy');
  assert.equal(configForReceipt([...allow, '--mode=recherche'], shapeEnv).mode, 'research');
  assert.throws(() => configForReceipt([...allow, '--mode=autre'], shapeEnv), /Usage/);
  assert.equal(
    configForReceipt(allow, { ...shapeEnv, VENDIAI_RECETTE_URL: 'http://127.0.0.1:3210' }).origin,
    'http://127.0.0.1:3210',
  );
});

const ticket = 'db95572b-5916-4dd2-8976-3681712d44c1';
const adId = '58cf2d44-c071-4265-98da-1cda201f60cf';
const item = {
  title: 'Recette locale',
  intro: 'Intro de test',
  body: 'Corps de test',
  cta: 'Continuer',
  hashtags: [],
};
function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}
// HTTP fixtures for the test tool, not an AI provider or a runnable demo for the application.
async function withFixture(fail: boolean, grader: (config: SmokeConfig, calls: string[]) => Promise<void>) {
  const calls: string[] = [];
  let product = '';
  const server = createServer(async (req, res) => {
    const path = req.url?.split('?')[0] ?? '';
    let data: Record<string, unknown> = {};
    const buffers: Buffer[] = [];
    for await (const chunk of req) buffers.push(chunk);
    if (buffers.length) data = JSON.parse(Buffer.concat(buffers).toString('utf8'));
    const method = `${req.method} ${path}${path === '/api/auth' ? ` · ${'kind' in data ? data.kind : ''}` : ''}`;
    calls.push(method);
    if (method === 'POST /api/auth · login') {
      res.setHeader('Set-Cookie', 'fixture-session=1; Path=/; HttpOnly');
      json(res, 200, { ok: true, data: { result: 'signedIn' } });
    } else if (!req.headers.cookie?.includes('fixture-session=1'))
      json(res, 401, { ok: false, code: 'noAuth' });
    else if (path === '/api/assistant') {
      const usage = { used: 1, limit: 10 };
      if (data.mode === 'strategy' && 'context' in data && !('query' in data)) {
        json(res, 200, {
          ok: true,
          data: {
            mode: 'strategy',
            usage,
            plan: {
              diagnosis: 'Test',
              steps: [{ title: 'Test', action: 'Essai', rationale: 'Motif', signal: 'Mesure' }],
              checks: ['Vérification'],
            },
          },
        });
      } else if (data.mode === 'research' && data.publicOnly === true && !('context' in data)) {
        json(res, 200, {
          ok: true,
          data: {
            mode: 'research',
            usage,
            report: {
              blocks: [{ text: 'Constat', citations: [0] }],
              sources: [{ url: 'https://example.org/public', title: 'Source fixture' }],
              checkedAt: '2026-11-18T09:00:00Z',
            },
          },
        });
      } else json(res, 400, { ok: false, code: 'invalid' });
    } else if (path === '/api/generate') {
      if (fail) json(res, 502, { ok: false, code: 'aiUnsafe', message: 'détail privé non transmis' });
      else
        json(res, 200, {
          ok: true,
          data: {
            id: ticket,
            variants: { professional: item, catchy: item, persuasive: item },
            usage: { used: 1, limit: 10 },
          },
        });
    } else if (
      path === '/api/ads' &&
      req.method === 'POST' &&
      'product_name' in data &&
      data.generation_id === ticket
    ) {
      product = String(data.product_name);
      json(res, 201, { ok: true, data: { id: adId } });
    } else if (path === '/historique') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<article>${product}</article>`);
    } else if (method === `DELETE /api/ads/${adId}` || method === 'POST /api/auth · logout') {
      json(res, 200, { ok: true });
    } else json(res, 404, { ok: false, code: 'notFound' });
  });
  await new Promise<void>((accept) => server.listen(0, '127.0.0.1', accept));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    await grader({ origin: `http://127.0.0.1:${address.port}`, account, language: 'fr' }, calls);
  } finally {
    await new Promise<void>((accept, reject) => {
      server.close((error) => (error ? reject(error) : accept()));
      server.closeAllConnections();
    });
  }
}
test('l’outil de recette vérifie une seule génération, un aller-retour d’historique et le nettoyage', async () => {
  await withFixture(false, async (config, calls) => {
    assert.deepEqual(await runReceipt(config, () => {}), { used: 1, limit: 10 });
    assert.deepEqual(calls, [
      'POST /api/auth · login',
      'POST /api/generate',
      'POST /api/ads',
      'GET /historique',
      `DELETE /api/ads/${adId}`,
      'POST /api/auth · logout',
    ]);
  });
});
test('une génération échouée n’est jamais réessayée ; la session est fermée', async () => {
  await withFixture(true, async (config, calls) => {
    await assert.rejects(
      runReceipt(config, () => {}),
      (error: Error) =>
        /HTTP 502 \(aiUnsafe\)/.test(error.message) && !error.message.includes('détail privé'),
    );
    assert.deepEqual(calls, ['POST /api/auth · login', 'POST /api/generate', 'POST /api/auth · logout']);
  });
});

test('la recette de réflexion et de recherche mesure un seul appel chacune sans écrire d’annonce', async () => {
  for (const mode of ['strategy', 'research'] as const) {
    await withFixture(false, async (config, calls) => {
      const messages: string[] = [];
      assert.deepEqual(await runReceipt({ ...config, mode }, (message) => messages.push(message)), {
        used: 1,
        limit: 10,
      });
      assert.deepEqual(calls, ['POST /api/auth · login', 'POST /api/assistant', 'POST /api/auth · logout']);
      assert.match(messages.join(' '), /Délai de réponse/);
    });
  }
});
