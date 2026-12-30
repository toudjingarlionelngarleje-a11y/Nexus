import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('l’assistant réutilise uniquement le brief choisi, conserve les champs et ne lance rien en aperçu', async ({
  page,
}) => {
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') posts.push(request.url());
  });
  await page.goto('/creer');
  // The restored draft must be hydrated before we type into the controlled fields.
  await expect(page.getByRole('button', { name: 'Vérifier le brief', exact: true })).toBeEnabled();
  await page.locator('#ad-name').fill('Sac en toile');
  await page.locator('#ad-desc').fill('Sac avec deux anses et une poche intérieure.');
  await page.getByRole('main').getByRole('link', { name: 'Assistant IA', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Assistant IA' })).toBeVisible();
  await expect(page.getByText('IA non connectée', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Contexte (facultatif)')).toHaveValue('');
  await page.getByRole('button', { name: 'Reprendre le brief' }).click();
  await expect(page.getByLabel('Contexte (facultatif)')).toHaveValue(/Sac en toile/);
  await page.getByLabel('Question marketing').fill('Quel premier test sur Instagram ?');
  await page.getByLabel('Langue de la réponse').selectOption('en');
  await expect(page.getByRole('button', { name: 'Construire le plan' })).toBeDisabled();
  await page.getByRole('button', { name: /^Rechercher Des informations/ }).click();
  await expect(page.getByLabel('Sujet public à rechercher')).toHaveValue('');
  await expect(page.getByLabel('Contexte (facultatif)')).toHaveCount(0);
  await page.getByLabel('Sujet public à rechercher').fill('Fonctions publiques de WhatsApp Business');
  const confirm = page.getByRole('checkbox');
  await confirm.check();
  await expect(page.getByRole('button', { name: 'Lancer la recherche' })).toBeDisabled();
  await page.getByLabel('Marché (facultatif)').fill('Tchad');
  await expect(confirm).not.toBeChecked();
  await page.getByRole('button', { name: /^Réfléchir Des actions/ }).click();
  await page.locator('.locale-control summary').click();
  await page.getByRole('button', { name: 'العربية', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('#assistant-question')).toHaveValue('Quel premier test sur Instagram ?');
  await expect(page.locator('#assistant-language')).toHaveValue('en');
  await expect(page.locator('#assistant-context')).toHaveValue(/Sac en toile/);
  await page.getByRole('link', { name: /^إنشاء إعلان ثلاث نسخ/ }).click();
  await expect(page.locator('#ad-name')).toHaveValue('Sac en toile');
  expect(posts).toEqual([]);
});

test('assistant : RTL et accessibilité de la recherche sur téléphone', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'vendiai_lang', value: 'ar', url: baseURL! }]);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/assistant');
  await expect(page.getByRole('heading', { level: 1, name: 'مساعد الذكاء الاصطناعي' })).toBeVisible();
  await page.getByRole('button', { name: /^البحث نتائج/ }).click();
  await expect(page.getByRole('button', { name: 'بدء البحث على الويب' })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    violations.map(({ id, nodes }) => ({
      id,
      elements: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
    })),
  ).toEqual([]);
});
