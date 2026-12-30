import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  assertLocalDocker,
  assertLoopbackPorts,
  checkLoopbackPort,
  docker,
  LOCAL_HTTP_PROXY,
  LOCAL_HTTPS_SITE,
} from './local-runtime.mjs';

// Short-lived test proxy: no public bind, DNS challenge, production secrets or system-wide CA.
const image = 'caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0';
const name = `vendiai-tls-${randomBytes(5).toString('hex')}`;
const caddyfile = fileURLToPath(new URL('../deploy/Caddyfile', import.meta.url));
const recipe = process.argv.includes('--owner') ? './recette-proprietaire.mjs' : './recette-locale.mjs';
const localRecipe = fileURLToPath(new URL(recipe, import.meta.url));
const exec = promisify(execFile);
let proxyStarted = false;
let work;
let step =
  'prérequis (Linux, Docker local, certutil et pile Supabase arrêtée puis redémarrée si le config.toml a changé)';

try {
  if (process.platform !== 'linux') throw new Error();
  await assertLocalDocker();
  await assertLoopbackPorts();
  await exec('certutil', ['-H'], { timeout: 3000 }).catch((error) => {
    if (error.code !== 1) throw error;
  });
  await Promise.all(
    [3210, Number(new URL(LOCAL_HTTP_PROXY).port), Number(new URL(LOCAL_HTTPS_SITE).port)].map(
      checkLoopbackPort,
    ),
  );

  step = 'démarrage de Caddy (image épinglée ; voir docs/PREPRODUCTION.md pour la commande docker pull)';
  work = await mkdtemp(join(tmpdir(), 'vendiai-https-'));
  const ca = join(work, 'root.crt');
  const chromeHome = join(work, 'chromium');
  const trustDb = join(chromeHome, '.pki', 'nssdb');
  await mkdir(trustDb, { recursive: true, mode: 0o700 });
  await docker([
    'run',
    '-d',
    '--rm',
    '--init',
    '--pull=never',
    '--network=host',
    '--name',
    name,
    '--cap-drop=ALL',
    '--cap-add=NET_BIND_SERVICE',
    '--security-opt=no-new-privileges',
    '-v',
    `${caddyfile}:/etc/caddy/Caddyfile:ro`,
    '-e',
    `VENDIAI_HOST=${new URL(LOCAL_HTTPS_SITE).host}`,
    '-e',
    `VENDIAI_HTTP_PORT=${new URL(LOCAL_HTTP_PROXY).port}`,
    '-e',
    'VENDIAI_BIND=127.0.0.1',
    '-e',
    'VENDIAI_UPSTREAM=127.0.0.1:3210',
    image,
  ]);
  proxyStarted = true;

  step = 'création de l’autorité TLS locale et import dans un profil Chromium temporaire';
  let caReady = false;
  for (let attempt = 0; attempt < 24; attempt++) {
    try {
      await docker(['cp', `${name}:/data/caddy/pki/authorities/local/root.crt`, ca]);
      caReady = true;
      break;
    } catch {
      await wait(250);
    }
  }
  if (!caReady) throw new Error();
  await exec('certutil', ['-N', '-d', `sql:${trustDb}`, '--empty-password'], { timeout: 10_000 });
  await exec(
    'certutil',
    ['-A', '-d', `sql:${trustDb}`, '-n', 'VendiAI Recette Locale', '-t', 'C,,', '-i', ca],
    { timeout: 10_000 },
  );

  step = 'parcours Supabase derrière le proxy HTTPS';
  const child = spawn(process.execPath, [localRecipe, '--https'], {
    stdio: 'inherit',
    env: { ...process.env, NODE_EXTRA_CA_CERTS: ca, VENDIAI_TEST_CHROMIUM_HOME: chromeHome },
  });
  const result = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
  if (result !== 0) process.exitCode = 1;
} catch {
  console.error(`Recette HTTPS : échec — ${step}.`);
  process.exitCode = 1;
} finally {
  if (proxyStarted)
    await docker(['rm', '-fv', name]).catch(() => {
      console.error(
        'Arrêt du proxy local non confirmé. Contrôler les conteneurs vendiai-tls-* créés pour la recette.',
      );
      process.exitCode = 1;
    });
  if (work) await rm(work, { recursive: true, force: true });
}
