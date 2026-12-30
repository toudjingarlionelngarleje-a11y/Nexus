import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { createServer } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';

await access('.next/BUILD_ID');
const probe = createServer();
await new Promise((resolve, reject) => probe.listen(0, '127.0.0.1', resolve).once('error', reject));
const port = probe.address().port;
await new Promise((resolve, reject) => probe.close((error) => (error ? reject(error) : resolve())));
const origin = `http://127.0.0.1:${port}`;
// No external service or session is provisioned. Only the configured deployment's negative paths are tested.
const server = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)],
  {
    env: {
      ...process.env,
      VENDIAI_SITE_URL: origin,
      SUPABASE_URL: 'http://127.0.0.1:54321',
      SUPABASE_PUBLISHABLE_KEY: 'test-local-unprovisioned',
      SUPABASE_SECRET_KEY: '',
      OPENAI_API_KEY: '',
      VENDIAI_AUTH_GOOGLE: 'false',
      VENDIAI_AUTH_PHONE: 'false',
      VENDIAI_ALLOW_EMBED: 'false',
      NEXT_TELEMETRY_DISABLED: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);
let log = '';
server.stdout.on('data', (chunk) => (log = (log + chunk).slice(-2000)));
server.stderr.on('data', (chunk) => (log = (log + chunk).slice(-2000)));
async function expectFault(path, method, expectedStatus, code, headers, body) {
  const response = await fetch(origin + path, { method, headers, body });
  assert.equal(response.status, expectedStatus, `${method} ${path}`);
  assert.deepEqual(await response.json(), { ok: false, code });
  assert.match(response.headers.get('cache-control') ?? '', /no-store/);
}
try {
  let login;
  for (let i = 0; i < 50; i++) {
    try {
      login = await fetch(origin + '/connexion', { signal: AbortSignal.timeout(2500) });
      if (login.ok) break;
    } catch {
      /* Startup */
    }
    if (server.exitCode !== null) throw new Error(log);
    await wait(150);
  }
  assert.ok(login?.ok, 'Connexion screen available');
  assert.match(login.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  for (const path of [
    '/',
    '/creer',
    '/assistant',
    '/produits',
    '/historique',
    '/parametres',
    '/abonnement',
    '/proprietaire',
    '/securite',
  ]) {
    const response = await fetch(origin + path, { redirect: 'manual' });
    assert.equal(response.status, 307, path);
    assert.equal(new URL(response.headers.get('location'), origin).href, origin + '/connexion');
  }
  const json = { 'content-type': 'application/json', origin };
  await expectFault(
    '/api/generate',
    'POST',
    403,
    'forbidden',
    { ...json, origin: 'https://different.example' },
    '{}',
  );
  await expectFault('/api/products', 'POST', 403, 'forbidden', { 'content-type': 'application/json' }, '{}');
  await expectFault('/api/generate', 'POST', 401, 'noAuth', json, '{}');
  await expectFault('/api/assistant', 'POST', 401, 'noAuth', json, '{}');
  await expectFault(
    '/api/assistant',
    'POST',
    403,
    'forbidden',
    { ...json, origin: 'https://different.example' },
    '{}',
  );
  for (const route of ['/api/proprietaire', '/api/securite']) {
    await expectFault(route, 'POST', 401, 'noAuth', json, '{}');
    await expectFault(
      route,
      'POST',
      403,
      'forbidden',
      { ...json, origin: 'https://different.example' },
      '{}',
    );
  }
  await expectFault('/api/ads', 'POST', 401, 'noAuth', json, '{}');
  await expectFault('/api/profile', 'PATCH', 401, 'noAuth', json, '{}');
  await expectFault('/api/products/2381673c-e78a-4eb0-a7b0-c67236227162', 'GET', 401, 'noAuth', {});
  await expectFault('/api/products/2381673c-e78a-4eb0-a7b0-c67236227162/image', 'GET', 401, 'noAuth', {});
  await expectFault('/api/auth', 'POST', 401, 'noAuth', json, JSON.stringify({ kind: 'logoutAll' }));
  await expectFault('/api/auth', 'POST', 403, 'feature', json, JSON.stringify({ kind: 'google' }));
  await expectFault(
    '/api/auth',
    'POST',
    413,
    'tooLarge',
    json,
    JSON.stringify({ kind: 'login', email: 'test@example.test', password: 'x'.repeat(6000) }),
  );
  console.log(
    'Protection vérifiée : 9 redirections, origine, absence de session, provider désactivé, limite de taille et CSP.',
  );
} catch (error) {
  console.error(log);
  throw error;
} finally {
  server.kill('SIGTERM');
}
