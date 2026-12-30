import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { inspectPreproduction } from '../../deploy/preflight.mjs';

const valid = {
  VENDIAI_HOST: 'stage.vendiai-recette.net',
  SUPABASE_URL: 'https://db.vendiai-recette.net',
  SUPABASE_PUBLISHABLE_KEY: `sb_publishable_${'a'.repeat(24)}`,
};
const ai = {
  OPENAI_API_KEY: `sk-${'a'.repeat(24)}`,
  SUPABASE_SECRET_KEY: `sb_secret_${'b'.repeat(24)}`,
};
const legacyKey = (role) => `e30.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.sign`;
const faults = (overrides) => inspectPreproduction({ ...valid, ...overrides }).errors.join('\n');

test('préproduction : accepte une configuration complète, IA désactivée par défaut', () => {
  assert.deepEqual(inspectPreproduction(valid), { errors: [], aiConfigured: false });
  assert.equal(inspectPreproduction({}).errors.length, 3);
  assert.equal(faults({ VENDIAI_SITE_URL: `https://${valid.VENDIAI_HOST}` }), '');
  assert.match(faults({ VENDIAI_SITE_URL: 'https://autre-domaine.net' }), /VENDIAI_SITE_URL/);
});

test('préproduction : rejette les origines non HTTPS, chemins et domaines non publics', () => {
  for (const host of [
    '127.0.0.1',
    'localhost',
    'app.example.com',
    'site.local',
    'https://app.net',
    'stage.app.net:444',
    '*.app.net',
    'stage.app.net\n',
  ]) {
    assert.match(faults({ VENDIAI_HOST: host }), /VENDIAI_HOST/);
  }
  for (const origin of [
    'http://db.domain.net',
    'https://db.domain.net/key',
    'https://db.domain.net/?token=x',
    'https://db.domain.net/#',
    `https://${valid.VENDIAI_HOST}`,
  ]) {
    assert.match(faults({ SUPABASE_URL: origin }), /SUPABASE_URL/);
  }
});

test('préproduction : ne mélange pas les rôles Supabase ni les variables publiques', () => {
  assert.equal(faults({ SUPABASE_PUBLISHABLE_KEY: legacyKey('anon') }), '');
  assert.match(faults({ SUPABASE_PUBLISHABLE_KEY: legacyKey('service_role') }), /SUPABASE_PUBLISHABLE_KEY/);
  assert.match(faults({ SUPABASE_PUBLISHABLE_KEY: ai.SUPABASE_SECRET_KEY }), /SUPABASE_PUBLISHABLE_KEY/);
  assert.match(faults({ ...ai, SUPABASE_SECRET_KEY: valid.SUPABASE_PUBLISHABLE_KEY }), /SUPABASE_SECRET_KEY/);
  assert.match(faults({ NEXT_PUBLIC_OPENAI_API_KEY: ai.OPENAI_API_KEY }), /NEXT_PUBLIC_/);
  assert.match(
    faults({ VENDIAI_ALLOW_EMBED: 'true', VENDIAI_AUTH_PHONE: 'yes' }),
    /VENDIAI_ALLOW_EMBED.*\n.*VENDIAI_AUTH_PHONE/,
  );
});

test('préproduction : exige deux clés IA ensemble et détecte un quota invalide', () => {
  assert.deepEqual(inspectPreproduction({ ...valid, ...ai }), { errors: [], aiConfigured: true });
  assert.deepEqual(
    inspectPreproduction(
      { ...valid, ...ai, SUPABASE_SECRET_KEY: legacyKey('service_role') },
      { requireAI: true },
    ).errors,
    [],
  );
  assert.match(faults({ OPENAI_API_KEY: ai.OPENAI_API_KEY }), /OPENAI_API_KEY et SUPABASE_SECRET_KEY/);
  assert.match(
    inspectPreproduction(valid, { requireAI: true }).errors.join('\n'),
    /OPENAI_API_KEY et SUPABASE_SECRET_KEY/,
  );
  assert.match(
    faults({ VENDIAI_AI_DAILY_LIMIT: '2500', VENDIAI_AI_MAX_PARALLEL: '0' }),
    /DAILY_LIMIT.*\n.*MAX_PARALLEL/,
  );
});

test('préproduction : limiteur Auth indépendant de l’activation OpenAI', () => {
  const on = { VENDIAI_AUTH_RATE_REQUIRED: 'true' };
  assert.match(faults(on), /VENDIAI_AUTH_RATE_REQUIRED.*SUPABASE_SECRET_KEY/);
  assert.deepEqual(inspectPreproduction({ ...valid, ...on, SUPABASE_SECRET_KEY: ai.SUPABASE_SECRET_KEY }), {
    errors: [],
    aiConfigured: false,
  });
  assert.match(faults({ VENDIAI_AUTH_RATE_REQUIRED: 'oui' }), /VENDIAI_AUTH_RATE_REQUIRED/);
});

test('préproduction : démarrage refusé sans afficher les valeurs de configuration', () => {
  const sample = 'jeton-test-a-ne-pas-afficher';
  const script = fileURLToPath(new URL('../../deploy/preflight.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script], {
    encoding: 'utf8',
    env: { ...valid, SUPABASE_PUBLISHABLE_KEY: sample },
    timeout: 5000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /démarrage refusé/);
  assert.ok(!`${result.stdout}${result.stderr}`.includes(sample));
});

test('préproduction : les trois noms de modèle et le commutateur web sont contrôlés sans exposer leur valeur', () => {
  assert.equal(
    faults({
      ...ai,
      OPENAI_MODEL: 'gpt-6-luna',
      OPENAI_REASONING_MODEL: 'gpt-6.2-sol',
      OPENAI_SEARCH_MODEL: 'gpt-6-luna',
      VENDIAI_AI_WEB_SEARCH: 'true',
    }),
    '',
  );
  const sample = 'valeur / non recevable';
  const errors = faults({ ...ai, OPENAI_REASONING_MODEL: sample, VENDIAI_AI_WEB_SEARCH: 'oui' });
  assert.match(errors, /OPENAI_REASONING_MODEL.*\n.*VENDIAI_AI_WEB_SEARCH/);
  assert.ok(!errors.includes(sample));
});
