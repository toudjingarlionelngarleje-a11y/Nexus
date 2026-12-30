import { isIP } from 'node:net';
import { pathToFileURL } from 'node:url';

function publicName(name) {
  return (
    !isIP(name) &&
    name === name.trim() &&
    name.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name) &&
    !/(?:^|\.)(?:localhost|local|test|invalid|example|example\.com|example\.net|example\.org)$/.test(name)
  );
}

function httpsOrigin(value) {
  try {
    const url = new URL(value);
    if (
      `https://${url.hostname}` === url.origin &&
      [url.origin, `${url.origin}/`].includes(value) &&
      publicName(url.hostname)
    ) {
      return url.origin;
    }
  } catch {
    /* Missing or malformed configuration. */
  }
  return null;
}

function keyIs(value, prefix, role) {
  if (value.length > 4096) return false;
  if (value.startsWith(prefix) && /^[a-zA-Z0-9_-]{12,}$/.test(value.slice(prefix.length))) return true;
  const jwt = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(value);
  if (jwt) {
    try {
      return JSON.parse(Buffer.from(jwt[2], 'base64url').toString('utf8')).role === role;
    } catch {
      /* Offline role/type check; Supabase verifies the signature. */
    }
  }
  return false;
}

export function inspectPreproduction(env, { requireAI = false } = {}) {
  const errors = [];
  const host = env.VENDIAI_HOST ?? '';
  const site = `https://${host}`;
  if (!publicName(host))
    errors.push('VENDIAI_HOST : nom DNS public en minuscules, sans protocole, chemin ni port.');
  if (env.VENDIAI_SITE_URL && env.VENDIAI_SITE_URL !== site) {
    errors.push('VENDIAI_SITE_URL : doit correspondre à https:// suivi de VENDIAI_HOST, sans barre finale.');
  }
  const database = httpsOrigin(env.SUPABASE_URL);
  if (!database || database === site)
    errors.push('SUPABASE_URL : origine HTTPS du projet hébergé, distincte du site.');
  if (!keyIs(env.SUPABASE_PUBLISHABLE_KEY ?? '', 'sb_publishable_', 'anon')) {
    errors.push(
      'SUPABASE_PUBLISHABLE_KEY : clé publishable ou anon requise ; ne pas utiliser une clé privilégiée.',
    );
  }
  if (env.VENDIAI_ALLOW_EMBED && env.VENDIAI_ALLOW_EMBED !== 'false') {
    errors.push('VENDIAI_ALLOW_EMBED : doit rester false en préproduction.');
  }
  for (const name of ['VENDIAI_AUTH_GOOGLE', 'VENDIAI_AUTH_PHONE', 'VENDIAI_AUTH_RATE_REQUIRED']) {
    if (env[name] !== undefined && !['true', 'false'].includes(env[name]))
      errors.push(`${name} : true ou false.`);
  }
  if (
    Object.keys(env).some(
      (name) =>
        /^NEXT_PUBLIC_(?:OPENAI_.*(?:KEY|TOKEN|SECRET)|SUPABASE_.*(?:SECRET|SERVICE_ROLE))/.test(name) &&
        Boolean(env[name]),
    )
  ) {
    errors.push(
      'Une variable NEXT_PUBLIC_ expose une configuration réservée au serveur. Retirer et renouveler toute clé publiée.',
    );
  }

  const key = env.OPENAI_API_KEY ?? '';
  const quotaKey = env.SUPABASE_SECRET_KEY ?? '';
  const authGuard = env.VENDIAI_AUTH_RATE_REQUIRED === 'true';
  if ((key && !quotaKey) || (requireAI && !key)) {
    errors.push('OPENAI_API_KEY et SUPABASE_SECRET_KEY : fournir les deux pour activer l’IA.');
  }
  if (authGuard && !quotaKey) {
    errors.push('VENDIAI_AUTH_RATE_REQUIRED : le limiteur Auth exige SUPABASE_SECRET_KEY, même sans IA.');
  }
  if (key && !/^sk-[a-zA-Z0-9_-]{16,500}$/.test(key))
    errors.push('OPENAI_API_KEY : format de clé serveur inattendu.');
  if (quotaKey && !keyIs(quotaKey, 'sb_secret_', 'service_role')) {
    errors.push('SUPABASE_SECRET_KEY : clé secret ou service_role requise pour les limites serveur.');
  }
  for (const name of ['OPENAI_MODEL', 'OPENAI_REASONING_MODEL', 'OPENAI_SEARCH_MODEL']) {
    if (env[name] && !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/.test(env[name]))
      errors.push(`${name} : identifiant de modèle invalide.`);
  }
  if (env.VENDIAI_AI_WEB_SEARCH !== undefined && !['true', 'false'].includes(env.VENDIAI_AI_WEB_SEARCH)) {
    errors.push('VENDIAI_AI_WEB_SEARCH : true ou false.');
  }
  if (env.VENDIAI_AI_PROVIDER && env.VENDIAI_AI_PROVIDER !== 'openai')
    errors.push('VENDIAI_AI_PROVIDER : seul openai est embarqué dans cette version.');
  for (const [name, max] of [
    ['VENDIAI_AI_DAILY_LIMIT', 2000],
    ['VENDIAI_AI_MAX_PARALLEL', 20],
  ]) {
    const value = env[name];
    if (value !== undefined && (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > max)) {
      errors.push(`${name} : entier entre 1 et ${max}.`);
    }
  }
  return { errors, aiConfigured: Boolean(key && quotaKey) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--require-ai')) {
    console.error('Usage : node --env-file=.env.preproduction deploy/preflight.mjs [--require-ai]');
    process.exitCode = 2;
  } else {
    const result = inspectPreproduction(process.env, { requireAI: args.length === 1 });
    if (result.errors.length) {
      console.error('Préproduction : démarrage refusé.');
      for (const reason of result.errors) console.error(`- ${reason}`);
      process.exitCode = 1;
    } else {
      console.log(
        `Préproduction : configuration locale cohérente. OpenAI ${result.aiConfigured ? 'configuré, non testé' : 'désactivé'}.`,
      );
      console.log('Contrôle hors ligne : aucune requête ni validation chez les fournisseurs.');
    }
  }
}
