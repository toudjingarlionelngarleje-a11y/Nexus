import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const pages = [
  ['/', 'Bienvenue sur VendiAI !', 'Welcome to VendiAI!', 'أهلًا بك في VendiAI!'],
  ['/creer', 'Créer une publicité', 'Create an ad', 'إنشاء إعلان'],
  ['/produits', 'Mes produits', 'My products', 'منتجاتي'],
  ['/historique', 'Historique', 'History', 'السجل'],
  ['/abonnement', 'Abonnement', 'Subscription', 'الاشتراك'],
  ['/parametres', 'Paramètres', 'Settings', 'الإعدادات'],
  ['/connexion', 'Connexion', 'Sign in', 'تسجيل الدخول'],
] as const;

for (const [i, language] of ['fr', 'en', 'ar'].entries()) {
  for (const row of pages) {
    const [path] = row,
      title = row[i + 1];
    test(`${language} ${path} : écran localisé sans débordement à 360px`, async ({
      page,
      context,
      baseURL,
    }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error' && /Content Security Policy|hydration/.test(msg.text()))
          errors.push(msg.text());
      });
      await context.addCookies([{ name: 'vendiai_lang', value: language, url: baseURL! }]);
      await page.setViewportSize({ width: 360, height: 800 });
      expect((await page.goto(path))?.ok()).toBe(true);
      await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
      await page.evaluate(() => document.fonts.ready.then(() => true));
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      expect(errors).toEqual([]);
    });
  }
}

test('navigation et guide utilisables au clavier', async ({ page }) => {
  await page.goto('/');
  const shortcut = page.getByRole('button', { name: 'Premiers pas avec VendiAI' });
  await shortcut.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Premiers pas avec VendiAI' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(shortcut).toBeFocused();
  await page.getByRole('main').getByRole('link', { name: 'Créer une publicité', exact: true }).click();
  await expect(page).toHaveURL(/\/creer$/);
  await expect(
    page
      .getByRole('navigation', { name: 'Navigation principale' })
      .getByRole('link', { name: 'Créer une publicité' }),
  ).toHaveAttribute('aria-current', 'page');
});

test('menu mobile, passage au français depuis l’arabe puis fermeture de la navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const menu = page.getByRole('button', { name: 'Ouvrir le menu' });
  await menu.click();
  const dialog = page.getByRole('dialog', { name: 'Menu VendiAI' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('link', { name: 'Mes produits' }).click();
  await expect(page).toHaveURL(/\/produits$/);
  await expect(dialog).not.toBeVisible();
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await page.locator('.locale-control summary').click();
  await page.getByRole('button', { name: 'العربية', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.getByRole('button', { name: 'فتح القائمة' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'السجل' }).click();
  await expect(page).toHaveURL(/\/historique$/);
  await page.locator('.locale-control summary').click();
  await page.getByRole('button', { name: 'Français', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});

test('le brouillon est conservé après FR → EN → AR, navigation et rechargement, sans génération simulée', async ({
  page,
}) => {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())) writes.push(request.url());
  });
  await page.goto('/creer');
  const check = page.getByRole('button', { name: 'Vérifier le brief' });
  await check.click();
  const name = page.locator('#ad-name');
  expect(await name.evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
  await name.fill('   ');
  await page.locator('#ad-desc').fill('Paquet de café moulu, 250 g.');
  await check.click();
  await expect(page.getByText('Vérifiez les champs et les longueurs indiquées.')).toBeVisible();
  await name.fill('Café moulu');
  await page.locator('#ad-language').selectOption('en');
  await page.getByText('WhatsApp', { exact: true }).click();
  await expect(page.getByRole('radio', { name: 'WhatsApp' })).toBeChecked();
  await page.getByText('Accrocheuse', { exact: true }).click();
  await expect(page.getByText('Structure de la version · Accrocheuse')).toBeVisible();
  await check.click();
  await expect(page.getByText('Brief vérifié.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Générer 3 versions' })).toBeDisabled();
  for (const [language, label] of [
    ['en', 'English'],
    ['ar', 'العربية'],
  ]) {
    await page.locator('.locale-control summary').click();
    await page.getByRole('button', { name: label, exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', language);
    await expect(name).toHaveValue('Café moulu');
    await expect(page.locator('#ad-language')).toHaveValue('en');
  }
  await page
    .getByRole('navigation', { name: 'القائمة الرئيسية' })
    .getByRole('link', { name: 'السجل' })
    .click();
  await page
    .getByRole('navigation', { name: 'القائمة الرئيسية' })
    .getByRole('link', { name: 'إنشاء إعلان' })
    .click();
  await expect(name).toHaveValue('Café moulu');
  await page.reload();
  await expect(name).toHaveValue('Café moulu');
  await page.getByRole('button', { name: 'مسح المسودة' }).click();
  await expect(name).toHaveValue('');
  expect(writes).toEqual([]);
});

test('la fiche produit prévisualise une image, refuse les formats incorrects et n’écrit aucune donnée en mode aperçu', async ({
  page,
}) => {
  await page.goto('/produits');
  const trigger = page.getByRole('button', { name: 'Ajouter un produit', exact: true }).first();
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Ajouter un produit' });
  const file = dialog.locator('input[type=file]');
  await expect(dialog).toBeVisible();
  await dialog.locator('#product-name').fill('Café');
  await file.setInputFiles({
    name: 'invalid.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not an image'),
  });
  await expect(dialog.getByRole('alert')).toHaveText(/JPG, PNG ou WebP/);
  await file.setInputFiles({
    name: 'image.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await expect(dialog.getByRole('img', { name: 'Aperçu de l’image sélectionnée' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Enregistrer', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(dialog.locator('#product-name')).toHaveValue('');
});

test('recherche, filtre réseau et remise à zéro de l’historique', async ({ page }) => {
  await page.goto('/historique');
  await expect(page.getByText('Aucune publicité enregistrée')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Rechercher une publicité' }).fill('café');
  await page.getByLabel('Filtrer par plateforme').selectOption('instagram');
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
  await expect(page).toHaveURL(/platform=instagram/);
  await expect(page.getByText('Aucun résultat', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Réinitialiser les filtres' }).click();
  await expect(page).toHaveURL(/\/historique$/);
  await expect(page.getByLabel('Filtrer par plateforme')).toHaveValue('');
});

test('authentification, paiement et génération sans configuration refusent les actions réelles', async ({
  page,
  request,
}) => {
  await page.goto('/connexion');
  await expect(page.getByLabel('Adresse e-mail')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Continuer avec Google' })).toBeDisabled();
  await page.getByRole('button', { name: 'Inscription', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Créer un compte' })).toBeVisible();
  await page.getByRole('button', { name: 'Voir la connexion par téléphone' }).click();
  await expect(page.getByLabel('Numéro de téléphone')).toBeDisabled();
  await page.getByRole('button', { name: 'Voir l’écran de vérification' }).click();
  await expect(page.getByLabel('Code de vérification')).toBeDisabled();
  await page.getByRole('button', { name: 'Retour au téléphone' }).click();
  await page.getByRole('button', { name: 'Retour à la connexion' }).click();
  await page.getByRole('button', { name: /Mot de passe oublié/ }).click();
  await expect(page.getByRole('button', { name: 'Envoyer le lien de réinitialisation' })).toBeDisabled();
  await page.goto('/abonnement');
  const billing = page.getByRole('button', { name: 'Souscription non disponible' });
  await expect(billing).toHaveCount(2);
  for (const button of await billing.all()) await expect(button).toBeDisabled();
  for (const endpoint of ['/api/auth', '/api/generate', '/api/assistant', '/api/products', '/api/ads']) {
    const response = await request.post(endpoint, { data: {} });
    expect(response.status()).toBe(503);
    expect(await response.json()).toEqual({ ok: false, code: 'notConfigured' });
    expect(response.headers()['cache-control']).toContain('no-store');
  }
});

for (const [path, width, language] of [
  ['/', 1440, 'fr'],
  ['/creer', 820, 'en'],
  ['/produits', 390, 'ar'],
  ['/historique', 768, 'fr'],
  ['/abonnement', 1440, 'en'],
  ['/parametres', 390, 'ar'],
  ['/connexion', 360, 'fr'],
] as const) {
  test(`accessibilité automatisée : ${path} (${language}, ${width}px)`, async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'vendiai_lang', value: language, url: baseURL! }]);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(path);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(
      violations.map(({ id, nodes }) => ({
        id,
        elements: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
      })),
    ).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test('manifeste, icônes et récupération hors ligne sans cache privé', async ({ page, context, request }) => {
  const answer = await request.get('/manifest.webmanifest');
  expect(answer.ok()).toBe(true);
  const manifest = await answer.json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.scope).toBe('/');
  for (const { src } of manifest.icons) expect((await request.get(src)).ok()).toBe(true);
  const pageRes = await page.goto('/creer');
  await expect(page.locator('link[rel=manifest]')).toHaveAttribute('href', '/manifest.webmanifest');
  if (!pageRes?.headers()['content-security-policy']) return; // Development intentionally does not install the service worker.
  expect(pageRes.headers()['content-security-policy']).toMatch(/'nonce-[^']+'/);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const saved = await page.evaluate(async () => {
    const keys = await caches.keys();
    return (
      await Promise.all(
        keys.map(async (key) =>
          (await (await caches.open(key)).keys()).map((req) => new URL(req.url).pathname),
        ),
      )
    ).flat();
  });
  expect(saved).toEqual(['/hors-ligne.html']);
  await context.setOffline(true);
  await page.goto('/historique');
  await expect(page.getByRole('heading', { name: 'Vous êtes hors ligne' })).toBeVisible();
  await context.setOffline(false);
  await page.getByRole('link', { name: /Réessayer/ }).click();
  await expect(page.getByRole('heading', { name: 'Bienvenue sur VendiAI !' })).toBeVisible();
});
