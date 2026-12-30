import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';

test('le fichier interactif réutilise le studio dans le lecteur sandboxé, sans réseau', async ({ page }) => {
  test.skip(
    process.env.PLAYWRIGHT_PRODUCTION !== '1',
    'Construire le fichier avec npm run apercu:fichier ; lancer en mode production.',
  );
  const html = await readFile('VendiAI/Ouvrir VendiAI.html', 'utf8');
  const external: string[] = [];
  const errors: string[] = [];
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.context().setOffline(true);
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) external.push(req.url());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setContent(
    '<html><head><style>html,body{margin:0;height:100%}iframe{display:block;width:100%;height:100%;border:0}</style></head><body><iframe sandbox="allow-scripts" title="Aperçu VendiAI"></iframe></body></html>',
  );
  await page.locator('iframe').evaluate((iframe, document) => {
    (iframe as HTMLIFrameElement).srcdoc = document;
  }, html);
  const view = page.frameLocator('iframe');
  await expect(view.getByRole('heading', { name: 'Bienvenue sur VendiAI !' })).toBeVisible();
  await view.getByRole('link', { name: 'Ouvrir le studio', exact: true }).click();
  await view.locator('#ad-name').fill('Carnet de recette');
  await view.locator('#ad-desc').fill('Carnet avec une couverture bleue.');
  await view.getByRole('button', { name: 'Vérifier le brief', exact: true }).click();
  await expect(view.getByText('Brief vérifié. Aucun contenu n’a été envoyé ni généré.')).toBeVisible();
  await expect(view.getByRole('button', { name: 'Générer 3 versions', exact: true })).toBeDisabled();
  await view.locator('.locale-control summary').click();
  await view.getByRole('button', { name: 'العربية', exact: true }).click();
  await expect(view.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(view.locator('#ad-name')).toHaveValue('Carnet de recette');
  await view.locator('.locale-control summary').click();
  await view.getByRole('button', { name: 'Français', exact: true }).click();
  const navigation = view.getByRole('navigation', { name: 'Navigation principale' });
  await navigation.getByRole('link', { name: 'Mes produits' }).click();
  await view.getByRole('button', { name: 'Ajouter un produit', exact: true }).first().click();
  const dialog = view.getByRole('dialog', { name: 'Ajouter un produit' });
  const buffer = await sharp({ create: { width: 40, height: 28, channels: 3, background: '#7656e8' } })
    .png()
    .toBuffer();
  await dialog
    .locator('input[type=file]')
    .setInputFiles({ name: 'essai.png', mimeType: 'image/png', buffer });
  await expect(dialog.getByRole('img', { name: 'Aperçu de l’image sélectionnée' })).toHaveJSProperty(
    'naturalWidth',
    40,
  );
  await expect(dialog.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await navigation.getByRole('link', { name: 'Créer une publicité' }).click();
  await expect(view.locator('#ad-name')).toHaveValue('Carnet de recette');
  await navigation.getByRole('link', { name: 'Assistant IA' }).click();
  await expect(view.getByRole('heading', { level: 1, name: 'Assistant IA' })).toBeVisible();
  await view.getByRole('button', { name: 'Reprendre le brief' }).click();
  await expect(view.locator('#assistant-context')).toHaveValue(/Carnet de recette/);
  await view.getByRole('button', { name: /^Rechercher Des informations/ }).click();
  await expect(view.locator('#assistant-query')).toHaveValue('');
  await expect(view.getByRole('button', { name: 'Lancer la recherche' })).toBeDisabled();
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});
