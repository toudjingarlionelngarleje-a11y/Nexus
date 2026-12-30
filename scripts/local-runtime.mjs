import { execFile, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

export const LOCAL_SITE = 'http://127.0.0.1:3210';
export const LOCAL_HTTPS_SITE = 'https://127.0.0.1:3443';
export const LOCAL_HTTP_PROXY = 'http://127.0.0.1:3380';
export const LOCAL_PROJECT = 'vendiai-recette';
export const LOCAL_IMAGE = 'vendiai:1.2.1';
export const LOCAL_NET = 'vendiai-recette-loopback';
export const LOCAL_MAIL = 'http://127.0.0.1:55324';
const LOCAL_API = 'http://127.0.0.1:55321';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const exec = promisify(execFile);

export function docker(args) {
  return exec('docker', args, { timeout: 20_000 });
}

export async function checkLoopbackPort(port) {
  const socket = createServer();
  await new Promise((resolve, reject) => {
    socket
      .once('error', () => reject(new Error(`Le port local ${port} doit être libre.`)))
      .listen(port, '127.0.0.1', resolve);
  });
  await new Promise((resolve) => socket.close(resolve));
}

export async function assertLocalDocker() {
  const endpoint =
    process.env.DOCKER_HOST ||
    (await docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'])).stdout.trim();
  if (!endpoint.startsWith('unix://'))
    throw new Error('Un moteur Docker local est nécessaire (Linux, macOS ou WSL).');
}

export function supabaseCommand(args, timeout = 45_000) {
  return exec(
    'npm',
    [
      'exec',
      '--yes',
      '--package=supabase@3.2.0',
      '--',
      'supabase',
      ...args,
      '--workdir',
      ROOT,
      '--agent',
      'no',
    ],
    {
      timeout,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, SUPABASE_ACCESS_TOKEN: '', SUPABASE_TELEMETRY_DISABLED: '1' },
    },
  );
}

export async function assertLoopbackPorts() {
  const containers = ['kong', 'db', 'inbucket'].map((name) => `supabase_${name}_${LOCAL_PROJECT}`);
  const { stdout } = await docker([
    'inspect',
    '--type',
    'container',
    '--format',
    '{{json .NetworkSettings.Ports}}',
    ...containers,
  ]);
  const ports = stdout.trim().split('\n').map(JSON.parse);
  const expected = [
    ['8000/tcp', '55321'],
    ['5432/tcp', '55322'],
    ['8025/tcp', '55324'],
  ];
  if (
    ports.length !== expected.length ||
    !expected.every(([internal, external], i) => {
      const all = Object.values(ports[i] ?? {}).flatMap((list) => list ?? []);
      return (
        all.length === 1 && ports[i]?.[internal]?.[0]?.HostPort === external && all[0].HostIp === '127.0.0.1'
      );
    })
  )
    throw new Error('Les ports Supabase de recette doivent être limités à 127.0.0.1.');
}

export async function localServices() {
  let status;
  try {
    await assertLocalDocker();
    await assertLoopbackPorts();
    const { stdout } = await supabaseCommand(['status', '--output', 'json']);
    status = JSON.parse(stdout);
  } catch {
    throw new Error(
      'Supabase local est indisponible ou n’est pas isolé. Démarrez Docker et exécutez « npm run supabase:local ».',
    );
  }
  const url = status.API_URL?.replace(/\/$/, '');
  const mail = String(status.MAILPIT_URL || status.INBUCKET_URL || LOCAL_MAIL).replace(/\/$/, '');
  const publicKey = status.PUBLISHABLE_KEY || status.ANON_KEY;
  const testAdminKey = status.SECRET_KEY || status.SERVICE_ROLE_KEY;
  if (url !== LOCAL_API || mail !== LOCAL_MAIL || typeof publicKey !== 'string' || !publicKey) {
    throw new Error('Origine ou clé locale inattendue. Utilisez supabase/config.toml de VendiAI.');
  }
  return { url, mail, publicKey, testAdminKey };
}

function localEnv(services, site = LOCAL_SITE, guard = false) {
  if (guard && (services.url !== LOCAL_API || !services.testAdminKey))
    throw new Error('Recette de quota exige la pile de test isolée.');
  return {
    NEXT_TELEMETRY_DISABLED: '1',
    VENDIAI_SITE_URL: site,
    SUPABASE_URL: services.url,
    SUPABASE_PUBLISHABLE_KEY: services.publicKey,
    SUPABASE_SECRET_KEY: guard ? services.testAdminKey : '',
    VENDIAI_AUTH_RATE_REQUIRED: guard ? 'true' : 'false',
    VENDIAI_TRUST_CADDY: guard && site === LOCAL_HTTPS_SITE ? 'true' : 'false',
    VERCEL: '',
    VERCEL_ENV: '',
    OPENAI_API_KEY: '',
    VENDIAI_CLIENT_VAULT_KEYS: '',
    VENDIAI_AUTH_GOOGLE: 'false',
    VENDIAI_AUTH_PHONE: 'false',
    VENDIAI_ALLOW_EMBED: 'false',
  };
}

export function startLocalApp(
  services,
  mode,
  stdio = 'inherit',
  { https = false, vault = '', guard = false } = {},
) {
  return spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', mode, '--hostname', '127.0.0.1', '--port', '3210'],
    {
      stdio,
      cwd: ROOT,
      env: {
        ...process.env,
        ...localEnv(services, https ? LOCAL_HTTPS_SITE : LOCAL_SITE, guard),
        VENDIAI_CLIENT_VAULT_KEYS: vault,
      },
    },
  );
}

// Tests Docker Linux uniquement : le retour PKCE utilise la même boucle locale que le navigateur.
export function startLocalContainer(services, name, stdio, { https = false, guard = false } = {}) {
  const site = https ? LOCAL_HTTPS_SITE : LOCAL_SITE;
  const settings = { ...localEnv(services, site, guard), HOSTNAME: '127.0.0.1', PORT: '3210' };
  return spawn(
    'docker',
    [
      'run',
      '--pull=never',
      '--rm',
      '--init',
      '--network=host',
      '--name',
      name,
      '--cap-drop=ALL',
      '--security-opt=no-new-privileges',
      ...Object.keys(settings).flatMap((key) => ['--env', key]),
      LOCAL_IMAGE,
    ],
    { stdio, env: { ...process.env, ...settings } },
  );
}
