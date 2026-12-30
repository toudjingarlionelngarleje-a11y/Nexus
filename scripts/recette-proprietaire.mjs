import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { access } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import {
  checkLoopbackPort,
  docker,
  localServices,
  startLocalApp,
  LOCAL_HTTPS_SITE,
  LOCAL_SITE,
  LOCAL_PROJECT,
} from './local-runtime.mjs';

const https = process.argv.includes('--https');
const site = https ? LOCAL_HTTPS_SITE : LOCAL_SITE;
const vault = JSON.stringify({ current: 'test', keys: { test: randomBytes(32).toString('base64') } });
let app, browser, admin, owner, other, appClosed;
let started = false;
let stage = 'prérequis et coffre local vide';
let contactId;
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
function sqlId(id) {
  assert.match(id, idPattern);
  return `'${id}'::uuid`;
}
async function sql(query) {
  return (
    await docker([
      'exec',
      `supabase_db_${LOCAL_PROJECT}`,
      'psql',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'postgres',
      '-Atqc',
      query,
    ])
  ).stdout.trim();
}
// Only used for the two disposable accounts on the isolated loopback stack.
function otp(base32) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  assert.match(base32, /^[A-Z2-7]+$/);
  const secret = Buffer.from(
    base32
      .split('')
      .map((c) => alphabet.indexOf(c).toString(2).padStart(5, '0'))
      .join('')
      .match(/[01]{8}/g)
      .map((b) => parseInt(b, 2)),
  );
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac('sha1', secret).update(msg).digest();
  return ((digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
}
async function post(context, path, data, status, origin = site) {
  const response = await context.request.post(path, { data, headers: { origin } });
  assert.equal(response.status(), status, `${data.kind} ${path}`);
  assert.match(response.headers()['cache-control'] ?? '', /no-store/);
  return response.json();
}
const ownerPost = (context, data, status = 200) => post(context, '/api/proprietaire', data, status);
async function newAccount() {
  const email = `vendiai-owner-test-${randomBytes(8).toString('hex')}@example.test`;
  const pass = randomBytes(24).toString('base64url') + '-Aa9';
  const { data, error } = await admin.auth.admin.createUser({ email, password: pass, email_confirm: true });
  assert.ok(!error && data.user);
  return { id: data.user.id, email, password: pass };
}
async function context(account) {
  const c = await browser.newContext({ baseURL: site, serviceWorkers: 'block' });
  await c.route('**/*', (route) =>
    new URL(route.request().url()).origin === site ? route.continue() : route.abort(),
  );
  if (account)
    await post(c, '/api/auth', { kind: 'login', email: account.email, password: account.password }, 200);
  return c;
}
async function setup(c, label) {
  stage = `page Sécurité — ${label}`;
  const page = await c.newPage();
  await page.setViewportSize({ width: 360, height: 780 });
  const security = await page.goto('/securite', { waitUntil: 'networkidle' });
  assert.equal(security?.status(), 200);
  await expect(page.getByRole('heading', { level: 1, name: 'Sécurité du compte' })).toBeVisible();
  stage = `demande d’enrôlement TOTP — ${label}`;
  const response = page.waitForResponse(
    (r) => r.url() === site + '/api/securite' && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Configurer l’authentification', exact: true }).click();
  const enrolled = await response;
  assert.equal(enrolled.status(), 200);
  assert.match(enrolled.headers()['cache-control'] ?? '', /no-store/);
  const { data } = await enrolled.json();
  stage = `QR compact chargé sur écran étroit — ${label}`;
  assert.ok(typeof data.secret === 'string' && data.secret.length > 0);
  assert.ok(typeof data.qr === 'string' && data.qr.startsWith('data:image/gif;base64,'));
  assert.ok(data.qr.length <= 32_000);
  const qr = page.getByRole('img', { name: 'QR code secret de configuration TOTP' });
  await expect(qr).toBeVisible();
  await expect.poll(() => qr.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  stage = `configuration manuelle — ${label}`;
  await page.getByText('Afficher le secret pour une saisie manuelle', { exact: true }).click();
  const manual = page.locator('.security-enrollment code');
  await expect(manual).toBeVisible();
  assert.ok(await manual.evaluate((item, seed) => item.textContent === seed, data.secret));
  stage = `vérification du code — ${label}`;
  await page.locator('#totp-code').fill(otp(data.secret));
  const verified = page.waitForResponse(
    (r) => r.url() === site + '/api/securite' && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Vérifier le code', exact: true }).click();
  assert.equal((await verified).status(), 200);
  stage = `confirmation visuelle après vérification — ${label}`;
  await expect(page.getByText('Code vérifié. La double authentification est prête.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'QR code secret de configuration TOTP' })).toHaveCount(0);
}

try {
  await access('.next/BUILD_ID');
  await checkLoopbackPort(3210);
  const services = await localServices();
  assert.ok(services.testAdminKey);
  assert.equal(
    await sql(
      `select (select count(*) from vendiai_owner.operator) || ':' || (select count(*) from vendiai_owner.contacts) || ':' || (select count(*) from vendiai_owner.audit) || ':' || (select (not published and title='' and message='' and show_guide)::text from vendiai_owner.display_settings)`,
    ),
    '0:0:0:true',
  );
  admin = createClient(services.url, services.testAdminKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  owner = await newAccount();
  other = await newAccount();
  stage = 'démarrage de Next.js sans clé OpenAI ni service_role';
  app = startLocalApp(services, 'start', ['ignore', 'ignore', 'ignore'], { https, vault });
  let failure = false;
  app.once('error', () => {
    failure = true;
  });
  appClosed = new Promise((resolve) => app.once('close', resolve));
  for (let i = 0; i < 55; i++) {
    const res = await fetch(site + '/connexion', {
      signal: AbortSignal.timeout(1200),
      redirect: 'error',
    }).catch(() => null);
    if (res?.ok) {
      started = true;
      break;
    }
    if (failure || app.exitCode !== null) break;
    await wait(200);
  }
  assert.ok(started);
  const home = process.env.VENDIAI_TEST_CHROMIUM_HOME;
  assert.ok(!https || home);
  browser = await chromium.launch({
    headless: true,
    ...(https
      ? {
          env: {
            ...process.env,
            HOME: home,
            XDG_DATA_HOME: `${home}/.local/share`,
            XDG_CONFIG_HOME: `${home}/.config`,
          },
        }
      : {}),
  });
  const anonymous = await context();
  assert.equal((await anonymous.request.get('/proprietaire', { maxRedirects: 0 })).status(), 307);
  await ownerPost(anonymous, { kind: 'list', page: 0 }, 401);
  const a = await context(owner);
  const b = await context(other);
  stage = 'enrôlement TOTP réel sur les deux comptes et attribution explicite';
  await setup(a, 'compte A');
  await setup(b, 'compte B');
  stage = 'attribution explicite et contrôles négatifs avec la vraie session';
  await sql(`select vendiai_owner.bind_owner(${sqlId(owner.id)})`);
  const pwOnly = await context(owner);
  assert.deepEqual(await ownerPost(pwOnly, { kind: 'list', page: 0 }, 403), { ok: false, code: 'ownerMfa' });
  assert.deepEqual(await ownerPost(b, { kind: 'list', page: 0 }, 404), { ok: false, code: 'notFound' });
  await ownerPost(
    b,
    { kind: 'publish', display: { title: 'Refusé', message: 'Refusé', published: true, showGuide: false } },
    404,
  );
  await post(a, '/api/proprietaire', { kind: 'list', page: 0 }, 403, 'https://foreign.example.test');
  if (https)
    assert.ok(
      (await a.cookies()).some(
        (c) =>
          c.name.startsWith('__Host-vendiai-sb') &&
          c.secure &&
          c.httpOnly &&
          c.sameSite === 'Lax' &&
          c.path === '/',
      ),
    );
  console.log(
    '✓ TOTP Supabase réel : visiteur, compte ordinaire avec MFA, mot de passe seul et origine étrangère refusés.',
  );

  stage = 'fiche fictive chiffrée et édition via le navigateur';
  const page = await a.newPage();
  const html = await page.goto('/proprietaire', { waitUntil: 'networkidle' });
  assert.equal(html?.status(), 200);
  assert.equal(html.headers()['x-frame-options'], 'DENY');
  assert.match(html.headers()['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(html.headers()['cache-control'], /no-store/);
  await expect(page.getByRole('heading', { name: 'Registre clients privé' })).toBeVisible();
  const name = 'Contact fictif de validation';
  const email = 'fictif-coffre@example.test';
  await page.getByRole('button', { name: 'Ajouter une fiche', exact: true }).click();
  await page.locator('#client-name').fill(name);
  await page.locator('#client-email').fill(email);
  const create = page.waitForResponse(
    (r) => r.url() === site + '/api/proprietaire' && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  const response = await create;
  assert.equal(response.status(), 201);
  contactId = (await response.json()).data.id;
  const sealed = await sql(
    `select to_jsonb(c)::text from vendiai_owner.contacts c where id=${sqlId(contactId)}`,
  );
  assert.ok(sealed.includes('ciphertext') && !sealed.includes(name) && !sealed.includes(email));
  await page.getByRole('button', { name: 'Afficher le registre', exact: true }).click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  await page.locator('#client-status').selectOption('contacted');
  const update = page.waitForResponse(
    (r) => r.url() === site + '/api/proprietaire' && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  assert.equal((await update).status(), 200);
  assert.equal((await ownerPost(a, { kind: 'list', page: 0 })).data.items[0].status, 'contacted');
  await page.reload();
  await expect(page.getByText(email, { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Afficher le registre', exact: true }).click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Masquer les données', exact: true }).click();
  await expect(page.getByText(email, { exact: true })).toHaveCount(0);
  await ownerPost(a, { kind: 'delete', id: contactId });
  assert.equal((await ownerPost(a, { kind: 'list', page: 0 })).data.items.length, 0);
  console.log('✓ Création, lecture, édition, effacement ; la base ne reçoit que l’enveloppe chiffrée.');

  stage = 'publication texte, journal sans coordonnées et expiration MFA';
  const display = {
    title: 'Info de test',
    message: '<b>Ce texte reste du texte.</b>',
    published: true,
    showGuide: false,
  };
  stage = 'enregistrer un brouillon';
  await ownerPost(a, { kind: 'publish', display: { ...display, published: false } });
  const overview = await b.newPage();
  await overview.goto('/');
  await expect(overview.getByText(display.title, { exact: true })).toHaveCount(0);
  stage = 'afficher une annonce en texte simple';
  await ownerPost(a, { kind: 'publish', display });
  await overview.reload();
  await expect(overview.getByText(display.message, { exact: true })).toBeVisible();
  stage = 'lecture du journal sans coordonnées';
  const audit = (await ownerPost(a, { kind: 'audit' })).data;
  assert.ok(
    audit.some(({ action }) => action === 'update') && audit.some(({ action }) => action === 'delete'),
  );
  assert.ok(!JSON.stringify(audit).includes(email));
  stage = 'expiration de la double authentification';
  await sql(
    `update auth.mfa_amr_claims set updated_at=now()-interval '11 minutes' where authentication_method='totp' and session_id in (select id from auth.sessions where user_id=${sqlId(owner.id)})`,
  );
  await ownerPost(a, { kind: 'list', page: 0 }, 403);
  console.log(
    '✓ Brouillons privés, texte non exécutable, journal sans coordonnées et preuve ancienne refusée.',
  );
} catch (error) {
  // Print only fixed stage names and HTTP status assertion labels, not JWTs or MFA seeds.
  console.error(`Échec de la recette propriétaire : ${stage}.`);
  if (
    error instanceof assert.AssertionError &&
    typeof error.actual === 'number' &&
    typeof error.expected === 'number'
  )
    console.error(`État observé : ${error.actual} ; attendu : ${error.expected}.`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (app && app.exitCode === null && app.signalCode === null) app.kill('SIGTERM');
  if (appClosed) await Promise.race([appClosed, wait(2000, undefined, { ref: false })]);
  try {
    if (owner) {
      const actor = sqlId(owner.id);
      const stillTest = await sql(
        `select exists(select 1 from vendiai_owner.operator where user_id=${actor})`,
      );
      if (stillTest === 't')
        await sql(`begin;
        delete from vendiai_owner.contacts where id in (select record_id from vendiai_owner.audit where actor_id=${actor} and action='create');
        update vendiai_owner.display_settings set title='',message='',published=false,show_guide=true;
        delete from vendiai_owner.burst;
        delete from vendiai_owner.audit where actor_id=${actor};
        delete from vendiai_owner.operator where user_id=${actor}; commit;`);
    }
    for (const user of [owner, other])
      if (user) {
        const { error } = await admin.auth.admin.deleteUser(user.id);
        assert.ok(!error);
      }
    if (started && !process.exitCode)
      console.log(
        'Recette propriétaire terminée. Identités et données locales nettoyées ; aucun appel OpenAI.',
      );
  } catch {
    console.error('Nettoyage local à vérifier. Aucune base distante n’a été contactée.');
    process.exitCode = 1;
  }
}
