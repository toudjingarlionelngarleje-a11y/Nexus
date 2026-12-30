import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { access } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium, expect as playwrightExpect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import {
  checkLoopbackPort,
  docker,
  localServices,
  startLocalApp,
  startLocalContainer,
  LOCAL_SITE,
  LOCAL_HTTPS_SITE,
  LOCAL_HTTP_PROXY,
  LOCAL_IMAGE,
} from './local-runtime.mjs';

// Only the isolated loopback stack is tested; a local service key is used for the authentication budget, no AI key.
const args = process.argv.slice(2);
const useHttps = args.length === 1 && args[0] === '--https';
const useDocker = useHttps || (args.length === 1 && args[0] === '--docker');
const site = useHttps ? LOCAL_HTTPS_SITE : LOCAL_SITE;
const tag = randomBytes(6).toString('hex');
const containerName = `vendiai-test-${tag}`;
const A = {
  email: `vendiai-a-${tag}@example.com`,
  name: `Recette A ${tag}`,
  pass: `Aa1-${randomBytes(16).toString('hex')}`,
};
const B = {
  email: `vendiai-b-${tag}@example.com`,
  name: `Recette B ${tag}`,
  pass: `Bb2-${randomBytes(16).toString('hex')}`,
};
const product = `Produit de recette ${tag}`;
const consumedMail = new Set();
const expect = playwrightExpect.configure({ timeout: 15_000 });
let stage = 'configuration locale';
let browser;
let app;
let stopApp;
let admin;
let services;
let finished = false;
let stageFacts = '';
const say = (text) => console.log(`✓ ${text}`);

async function checkedRequest(context, path, method, status, data) {
  const response = await context.request.fetch(site + path, {
    method,
    headers: { origin: site },
    ...(data ? { data } : {}),
  });
  assert.equal(response.status(), status, `${method} ${path.split('?')[0]}`);
  return response.json();
}

async function prepareContext() {
  const context = await browser.newContext({
    baseURL: site,
    serviceWorkers: 'block',
    viewport: { width: 1280, height: 850 },
  });
  await context.route('**/*', (route) => {
    const host = new URL(route.request().url()).origin;
    return host === site || host === services.url ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.setDefaultNavigationTimeout(20_000);
  return { context, page };
}

async function messagesFor(address) {
  const query = new URLSearchParams({ query: 'to:' + address, limit: '20' });
  const response = await fetch(`${services.mail}/api/v1/search?${query}`, {
    redirect: 'error',
    signal: AbortSignal.timeout(2_000),
  });
  assert.ok(response.ok, 'collecteur SMTP');
  const { messages } = await response.json();
  return (messages ?? []).filter(({ To }) => To?.length === 1 && To[0].Address === address);
}

async function inbox(address) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const entry = (await messagesFor(address)).find(({ ID }) => !consumedMail.has(ID));
    if (entry) {
      const read = await fetch(`${services.mail}/api/v1/message/${encodeURIComponent(entry.ID)}`, {
        redirect: 'error',
        signal: AbortSignal.timeout(2_000),
      });
      assert.ok(read.ok, 'lecture SMTP');
      const { HTML, Text } = await read.json();
      const candidates =
        `${HTML ?? ''}\n${Text ?? ''}`.replaceAll('&amp;', '&').match(/https?:\/\/[^\s"'<>]+/g) ?? [];
      for (const candidate of candidates) {
        const url = new URL(candidate.replace(/\)$/, ''));
        if (url.origin !== services.url || url.pathname !== '/auth/v1/verify') continue;
        const redirect = new URL(url.searchParams.get('redirect_to') || site);
        assert.equal(redirect.origin, site, 'retour e-mail local seulement');
        consumedMail.add(entry.ID);
        return url;
      }
      throw new Error('Le message ne contient pas le lien de validation local attendu.');
    }
    await wait(350);
  }
  throw new Error('Aucun e-mail de test reçu.');
}

async function confirmSignup(page, account) {
  await page.goto('/connexion');
  await page.getByRole('button', { name: 'Inscription', exact: true }).click();
  await page.locator('#access-name').fill(account.name);
  await page.locator('#access-email').fill(account.email);
  await page.locator('#access-password').fill(account.pass);
  const output = page.waitForResponse(
    (res) => new URL(res.url()).pathname === '/api/auth' && res.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Créer un compte', exact: true }).click();
  assert.deepEqual(await (await output).json(), { ok: true, data: { result: 'mail' } });
  await expect(page.getByRole('status')).toContainText('un e-mail vous a été envoyé');
  const privateBeforeConfirmation = await page.request.get(site + '/produits', { maxRedirects: 0 });
  assert.equal(privateBeforeConfirmation.status(), 307, 'aucune session avant confirmation');
  const link = await inbox(account.email);
  await page.goto(link.toString());
  await expect(page.getByRole('heading', { level: 1 })).toContainText(account.name);
}

async function login(page, account, password = account.pass) {
  await page.goto('/connexion');
  await page.locator('#access-email').fill(account.email);
  await page.locator('#access-password').fill(password);
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await page.waitForURL((url) => url.pathname === '/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(account.name);
}

function dataClient(key, testAccessToken) {
  return createClient(services.url, key, {
    ...(testAccessToken ? { accessToken: async () => testAccessToken } : {}),
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        assert.equal(url.origin, services.url);
        const timeout = AbortSignal.timeout(8_000);
        return fetch(input, {
          ...init,
          redirect: 'error',
          signal: init?.signal ? AbortSignal.any([timeout, init.signal]) : timeout,
        });
      },
    },
  });
}

async function clean() {
  if (!admin) return;
  const sought = new Set([A.email, B.email]);
  for (let number = 1; number <= 20 && sought.size; number++) {
    const result = await admin.auth.admin.listUsers({ page: number, perPage: 100 });
    if (result.error) throw new Error('Nettoyage des seuls comptes de recette non confirmé.');
    for (const user of result.data.users) {
      if (!sought.has(user.email)) continue;
      const assets = await admin.storage.from('product-images').list(user.id, { limit: 25 });
      if (assets.error) throw new Error('Nettoyage des images de recette non confirmé.');
      const names = assets.data.filter((row) => row.id).map((row) => `${user.id}/${row.name}`);
      if (names.length && (await admin.storage.from('product-images').remove(names)).error)
        throw new Error('Suppression des images de recette incomplète.');
      if ((await admin.auth.admin.deleteUser(user.id)).error)
        throw new Error('Suppression d’un compte de recette non confirmée.');
      sought.delete(user.email);
    }
    if (!result.data.nextPage || result.data.users.length < 100) break;
    if (number === 20 && sought.size) throw new Error('Nettoyage des comptes de recette non confirmé.');
  }
  const messages = [...(await messagesFor(A.email)), ...(await messagesFor(B.email))];
  if (messages.length) {
    // Mailpit batch deletion; never empty another recipient's inbox.
    const deletion = await fetch(`${services.mail}/api/v1/messages`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ IDs: messages.map(({ ID }) => ID) }),
      redirect: 'error',
      signal: AbortSignal.timeout(2_000),
    });
    assert.ok(deletion.ok, 'nettoyage des seuls e-mails de recette');
  }
}

try {
  if (args.length && !useDocker)
    throw new Error(
      'Seule l’option --docker est attendue ici. Pour HTTPS, utilisez « npm run recette:https ».',
    );
  if (useHttps && (!process.env.NODE_EXTRA_CA_CERTS || !process.env.VENDIAI_TEST_CHROMIUM_HOME))
    throw new Error('Utilisez « npm run recette:https » pour préparer le proxy et sa CA jetable.');
  if (useDocker && process.platform !== 'linux')
    throw new Error('La recette Docker exige un moteur Linux local.');
  await checkLoopbackPort(3210);
  if (useDocker) {
    await docker(['image', 'inspect', LOCAL_IMAGE]).catch(() => {
      throw new Error(`Construisez d’abord l’image : docker build -t ${LOCAL_IMAGE} .`);
    });
  } else {
    await access('.next/BUILD_ID').catch(() => {
      throw new Error('Exécutez « npm run build » avant la recette.');
    });
  }
  services = await localServices();
  if (!services.testAdminKey) throw new Error('Clé de nettoyage locale introuvable.');
  admin = dataClient(services.testAdminKey);
  stage = useDocker ? 'démarrage conteneur local' : 'démarrage Next.js isolé';
  const stdio = ['ignore', 'pipe', 'pipe'];
  app = useDocker
    ? startLocalContainer(services, containerName, stdio, { https: useHttps, guard: true })
    : startLocalApp(services, 'start', stdio, { guard: true });
  app.stdout.resume();
  app.stderr.on('data', (data) => {
    stageFacts = (stageFacts + data.toString()).slice(-400);
  });
  let spawnFailed = false;
  app.once('error', () => {
    spawnFailed = true;
  });
  stopApp = new Promise((resolve) => app.once('close', resolve));
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const response = await fetch(site + '/connexion', {
        signal: AbortSignal.timeout(1_500),
        redirect: 'manual',
      });
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      /* startup */
    }
    if (app.exitCode !== null || spawnFailed) break;
    await wait(200);
  }
  assert.ok(ready && app.exitCode === null && !spawnFailed, 'démarrage local');
  if (useHttps) {
    stage = 'redirection HTTP et en-têtes HTTPS derrière Caddy';
    const redirect = await fetch(LOCAL_HTTP_PROXY + '/connexion', {
      redirect: 'manual',
      signal: AbortSignal.timeout(3000),
    });
    assert.equal(redirect.status, 308);
    assert.equal(redirect.headers.get('location'), site + '/connexion');
    const secure = await fetch(site + '/connexion', { redirect: 'error', signal: AbortSignal.timeout(3000) });
    assert.equal(secure.status, 200);
    assert.match(secure.headers.get('strict-transport-security') ?? '', /max-age=86400/);
    assert.match(secure.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
    assert.match(secure.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(secure.headers.has('server'), false);
    say('Redirection HTTP → HTTPS, certificat local vérifié, HSTS, CSP et absence de cache privé.');
  }
  stage = 'navigateur Chromium';
  const tempHome = process.env.VENDIAI_TEST_CHROMIUM_HOME;
  browser = await chromium.launch({
    headless: true,
    ...(useHttps
      ? {
          env: {
            ...process.env,
            HOME: tempHome,
            XDG_DATA_HOME: `${tempHome}/.local/share`,
            XDG_CONFIG_HOME: `${tempHome}/.config`,
          },
        }
      : {}),
  });
  const a = await prepareContext();
  const b = await prepareContext();

  stage = 'accès sans session puis confirmation e-mail du compte A';
  await a.page.goto('/produits');
  await a.page.waitForURL((url) => url.pathname === '/connexion');
  await confirmSignup(a.page, A);
  const cookies = await a.context.cookies(site);
  assert.ok(
    cookies.some(
      (cookie) =>
        (useHttps ? /^__Host-vendiai-sb(?:\.\d+)?$/ : /^vendiai-sb(?:\.\d+)?$/).test(cookie.name) &&
        cookie.httpOnly &&
        cookie.sameSite === 'Lax' &&
        cookie.secure === useHttps,
    ),
    'cookie HttpOnly, SameSite=Lax et Secure en HTTPS',
  );
  say('Accès privé protégé et vraie confirmation e-mail Supabase (A).');

  stage = 'création et modification d’un produit avec une image';
  const image = await (
    useHttps
      ? sharp(randomBytes(1280 * 1280 * 3), { raw: { width: 1280, height: 1280, channels: 3 } })
      : sharp({ create: { width: 104, height: 62, channels: 3, background: '#7656e8' } })
  )
    .png()
    .toBuffer();
  if (useHttps) assert.ok(image.length >= 4.6 * 1024 ** 2 && image.length <= 5 * 1024 ** 2);
  await a.page.goto('/produits');
  await a.page.getByRole('button', { name: 'Ajouter un produit', exact: true }).first().click();
  const card = a.page.getByRole('dialog', { name: 'Ajouter un produit' });
  await card.locator('#product-name').fill(product);
  await card.locator('#product-price').fill('1250 XAF');
  await card.locator('#product-description').fill('Fiche isolée de validation locale');
  await card
    .locator('input[type=file]')
    .setInputFiles({ name: 'recette.png', mimeType: 'image/png', buffer: image });
  const created = a.page.waitForResponse(
    (res) => res.url() === site + '/api/products' && res.request().method() === 'POST',
  );
  await card.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  const creation = await created;
  assert.equal(creation.status(), 201, 'création via le backend');
  const {
    data: { id },
  } = await creation.json();
  await expect(a.page.getByRole('heading', { name: product })).toBeVisible();
  await a.page.getByRole('button', { name: `Modifier · ${product}` }).click();
  const edit = a.page.getByRole('dialog', { name: 'Modifier le produit' });
  await edit.locator('#product-price').fill('1500 XAF');
  await edit.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(a.page.getByText('1500 XAF', { exact: true })).toBeVisible();
  await a.page.reload();
  await expect(a.page.getByText('1500 XAF', { exact: true })).toBeVisible();
  const renderedImage = a.page.locator('.record-product img');
  await expect(renderedImage).toHaveJSProperty('naturalWidth', useHttps ? 1024 : 104);
  const imageSrc = await renderedImage.getAttribute('src');
  assert.ok(
    imageSrc?.startsWith(`/api/products/${id}/image?rev=`) && !imageSrc.includes('token='),
    'URL interne sans jeton',
  );
  const uploaded = await a.context.request.get(site + imageSrc);
  assert.ok(uploaded.ok(), 'rendu autorisé');
  assert.match(uploaded.headers()['content-type'] || '', /image\/webp/);
  assert.match(uploaded.headers()['cache-control'] || '', /no-store/);
  assert.equal(uploaded.headers()['cross-origin-resource-policy'], 'same-origin');
  assert.equal((await b.context.request.get(site + imageSrc)).status(), 401);
  assert.equal(
    (await a.context.request.get(site + imageSrc, { headers: { 'sec-fetch-site': 'cross-site' } })).status(),
    403,
  );
  const imageDb = dataClient(services.publicKey);
  const imageLogin = await imageDb.auth.signInWithPassword({ email: A.email, password: A.pass });
  assert.ok(!imageLogin.error && imageLogin.data.session);
  const testToken = imageLogin.data.session.access_token;
  const claims = JSON.parse(Buffer.from(testToken.split('.')[1], 'base64url').toString());
  assert.equal(claims.exp - claims.iat, 900, 'jeton court en recette');
  const imageLookup = await imageDb.from('products').select('image_path').eq('id', id).single();
  assert.ok(!imageLookup.error && imageLookup.data.image_path, 'fichier privé lié à la ligne');
  // Verify the old version's Storage signing still works for an active session.
  assert.ok(
    !(await imageDb.storage.from('product-images').createSignedUrl(imageLookup.data.image_path, 30)).error,
  );
  assert.ok(!(await imageDb.auth.signOut({ scope: 'local' })).error);
  // A fixture-only access token, from the signed-out session, must no longer authorize private REST and Storage reads.
  const signedOutDb = dataClient(services.publicKey, testToken);
  const revoked = await signedOutDb.from('products').select('id').eq('id', id);
  assert.ok(!revoked.error && revoked.data.length === 0, 'la RLS refuse la lecture après déconnexion');
  assert.ok((await signedOutDb.storage.from('product-images').download(imageLookup.data.image_path)).error);
  say('Jeton de la session déconnectée refusé par PostgREST et Storage, avant sa date d’expiration.');
  await a.page.getByRole('link', { name: /Utiliser dans le studio/ }).click();
  await expect(a.page.locator('#ad-name')).toHaveValue(product);
  await expect(a.page.locator('#ad-price')).toHaveValue('1500 XAF');
  await expect(a.page.getByRole('button', { name: 'Générer 3 versions' })).toBeDisabled();
  say(
    useHttps
      ? 'Catalogue : PNG de 4,7 Mio transmis par le proxy, WebP servi uniquement pendant la session, édition et réutilisation dans le studio.'
      : 'Catalogue réel : ajout, WebP privé lié à la session, modification persistante et reprise dans le studio.',
  );

  stage = 'confirmation du compte B et cloisonnement entre deux comptes réels';
  await confirmSignup(b.page, B);
  await b.page.goto('/produits');
  await expect(b.page.getByRole('heading', { name: product })).toHaveCount(0);
  assert.equal((await checkedRequest(b.context, `/api/products/${id}`, 'GET', 404)).code, 'notFound');
  assert.equal((await b.context.request.get(site + imageSrc)).status(), 404);
  assert.equal((await checkedRequest(b.context, `/api/products/${id}`, 'DELETE', 404)).code, 'notFound');
  const bDb = dataClient(services.publicKey);
  assert.ok(!(await bDb.auth.signInWithPassword({ email: B.email, password: B.pass })).error);
  const forbiddenRead = await bDb.from('products').select('id').eq('id', id);
  assert.ok(!forbiddenRead.error && forbiddenRead.data.length === 0, 'politique RLS PostgREST');
  assert.ok(
    (await bDb.storage.from('product-images').createSignedUrl(imageLookup.data.image_path, 60)).error,
    'politique RLS Storage',
  );
  say('Compte B : lecture et suppression refusées par l’app ; RLS effective dans PostgREST et Storage.');

  stage = 'enregistrement du profil et persistance du nom d’affichage';
  await a.page.goto('/parametres');
  A.name += ' mis à jour';
  await a.page.locator('#profile-name').fill(A.name);
  await a.page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(a.page.getByRole('status')).toContainText('Enregistré');
  await a.page.goto('/');
  await expect(a.page.getByRole('heading', { level: 1 })).toContainText(A.name);
  stage = 'suppression du produit et de son image privée';
  await a.page.goto('/produits');
  await a.page.getByRole('button', { name: `Supprimer · ${product}` }).click();
  await a.page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(a.page.getByRole('heading', { name: product })).toHaveCount(0);
  assert.equal((await checkedRequest(a.context, `/api/products/${id}`, 'GET', 404)).code, 'notFound');
  assert.ok(
    (await admin.storage.from('product-images').download(imageLookup.data.image_path)).error,
    'fichier supprimé',
  );
  stage = 'historique vide et génération désactivée sans clé';
  await a.page.goto('/historique');
  await expect(a.page.getByText('Aucune publicité enregistrée', { exact: true })).toBeVisible();
  assert.equal((await checkedRequest(a.context, '/api/generate', 'POST', 503, {})).code, 'notConfigured');
  await a.page.goto('/assistant');
  await expect(a.page.getByRole('heading', { name: 'Assistant IA', level: 1 })).toBeVisible();
  await expect(a.page.getByRole('button', { name: 'Construire le plan' })).toBeDisabled();
  await a.page.getByRole('button', { name: /^Rechercher Des informations/ }).click();
  await expect(a.page.getByRole('button', { name: 'Lancer la recherche' })).toBeDisabled();
  assert.equal((await checkedRequest(a.context, '/api/assistant', 'POST', 503, {})).code, 'notConfigured');
  say(
    'Profil et suppression persistants. Assistant accessible au compte vérifié, IA réellement désactivée sans clé.',
  );

  stage = 'déconnexion, récupération e-mail et reconnexion avec le nouveau mot de passe';
  await a.page.goto('/parametres');
  await a.page.getByRole('button', { name: 'Se déconnecter', exact: true }).click();
  await a.page.waitForURL((url) => url.pathname === '/connexion');
  await a.page.goto('/parametres');
  await a.page.waitForURL((url) => url.pathname === '/connexion');
  await a.page.getByRole('button', { name: 'Mot de passe oublié ?' }).click();
  await a.page.locator('#access-email').fill(A.email);
  await a.page.getByRole('button', { name: 'Envoyer le lien de réinitialisation' }).click();
  await expect(a.page.getByRole('status')).toContainText('un e-mail vous a été envoyé');
  await a.page.goto((await inbox(A.email)).toString());
  await expect(a.page.getByRole('heading', { name: 'Nouveau mot de passe', exact: true })).toBeVisible();
  const replacement = `Cc3-${randomBytes(16).toString('hex')}`;
  await a.page.locator('#access-password').fill(replacement);
  await a.page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(a.page.getByRole('status')).toContainText('Le mot de passe a été modifié');
  const fresh = await prepareContext();
  await login(fresh.page, A, replacement);
  say('Déconnexion, récupération PKCE par e-mail, modification et reconnexion vérifiées.');
  stage = 'budget distribué avant Auth';
  const fingerprint = (purpose, value) =>
    createHmac('sha256', services.testAdminKey)
      .update('vendiai:auth-limit:v1\0')
      .update(purpose)
      .update('\0')
      .update(value)
      .digest('hex');
  const email = `vendiai-budget-${tag}@example.com`;
  // Charge a fixture budget via the local RPC; no loop of actual login attempts is sent.
  const attempts = await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      admin.rpc('vendiai_limit_auth', {
        p_kind: 'login',
        p_peer: fingerprint('peer', `fixture:${tag}:${index % 2}`),
        p_credential: fingerprint('credential', email),
      }),
    ),
  );
  assert.ok(
    attempts.every(({ error, data }) => !error && Number.isInteger(data) && data >= 0 && data <= 300),
  );
  assert.equal(attempts.filter(({ data }) => data === 0).length, 14, 'inscriptions atomiques au même budget');
  const blocked = await fresh.context.request.post(site + '/api/auth', {
    headers: { origin: site },
    data: { kind: 'login', email, password: replacement },
  });
  assert.equal(blocked.status(), 429);
  assert.ok(Number(blocked.headers()['retry-after']) > 0);
  assert.deepEqual(await blocked.json(), { ok: false, code: 'authLimit' });
  say('Plafond atomique partagé vérifié sous concurrence (PostgREST, HTTP 429 et Retry-After).');

  stage = 'déconnexion globale du seul compte A';
  const otherDevice = await prepareContext();
  await login(otherDevice.page, A, replacement);
  await fresh.page.goto('/parametres');
  await fresh.page.getByRole('button', { name: 'Déconnecter tous mes appareils', exact: true }).waitFor();
  fresh.page.once('dialog', (dialog) => dialog.accept());
  await fresh.page.getByRole('button', { name: 'Déconnecter tous mes appareils', exact: true }).click();
  await fresh.page.waitForURL((url) => url.pathname === '/connexion');
  const gone = await otherDevice.context.request.get(site + '/produits', { maxRedirects: 0 });
  assert.equal(gone.status(), 307);
  assert.equal(new URL(gone.headers().location, site).pathname, '/connexion');
  assert.equal((await otherDevice.context.request.get(site + imageSrc)).status(), 401);
  await b.page.goto('/');
  await expect(b.page.getByRole('heading', { level: 1 })).toContainText(B.name);
  say(
    'Déconnexion de tous les appareils : l’autre session du compte A est révoquée, le compte B reste connecté.',
  );
  finished = true;
} catch (error) {
  // Neither browser/request diagnostics nor SMTP links are printed: they may contain credentials.
  const detail = stage === 'configuration locale' && error instanceof Error ? ` ${error.message}` : '';
  console.error(`Échec de la recette : ${stage}.${detail}`);
  if (stageFacts.includes('EADDRINUSE'))
    console.error('Le port 3210 est déjà occupé. Arrêtez le serveur local avant de relancer.');
  process.exitCode = 1;
} finally {
  await browser?.close();
  try {
    await clean();
  } catch {
    console.error('Nettoyage des identités de recette non confirmé. Le projet reste local.');
    process.exitCode = 1;
  }
  if (app && app.exitCode === null && app.signalCode === null) {
    if (useDocker) await docker(['rm', '-f', containerName]).catch(() => app.kill('SIGTERM'));
    else app.kill('SIGTERM');
  }
  if (stopApp) await Promise.race([stopApp, wait(2_000, undefined, { ref: false })]);
}
if (finished && !process.exitCode) {
  console.log(
    `Recette locale validée (${useHttps ? 'image Docker via Caddy HTTPS' : useDocker ? 'image Docker' : 'Next.js'}). Comptes et messages de test nettoyés.`,
  );
  console.log('Aucun appel OpenAI, aucun paiement, aucun e-mail externe.');
}
