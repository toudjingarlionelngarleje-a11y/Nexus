import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const paths = new Map([
  ['next/link', 'runtime.tsx'],
  ['next/navigation', 'runtime.tsx'],
  ['next/image', 'images.tsx'],
  ['@/lib/server/locale', 'runtime.tsx'],
  ['@/lib/server/workspace', 'no-services.ts'],
  ['@/lib/server/env', 'no-services.ts'],
  ['@/lib/server/supabase', 'no-services.ts'],
  ['@/lib/server/owner', 'no-services.ts'],
]);
const dataURI = (bytes, media) => `data:${media};base64,${bytes.toString('base64')}`;
const asset = async (path, mime) => dataURI(await readFile(join(root, path)), mime);
const icon = await asset('src/app/icon.svg', 'image/svg+xml');
const images = {
  '/icon.svg': icon,
  '/assets/vendiai-hero.webp': await asset('public/assets/vendiai-hero.webp', 'image/webp'),
};

const chunks = join(root, '.next/static/chunks');
const styles = (await readdir(chunks).catch(() => [])).filter((name) => name.endsWith('.css')).sort();
if (!styles.length) throw new Error('Exécuter « npm run build » avant de fabriquer l’aperçu autonome.');
let css = (await Promise.all(styles.map((name) => readFile(join(chunks, name), 'utf8')))).join('\n');
// Retain the font subsets used in FR/EN/AR. All kept assets are embedded, not fetched.
css = css.replace(/@font-face\s*\{[^{}]*?url\(\.\.\/media\/([^)]+)\)[^{}]*?\}/g, (rule, font) =>
  /(?:-latin(?:-ext)?-wght|-arabic-wght)-normal/.test(font) ? rule : '',
);
for (const match of new Set([...css.matchAll(/url\(\.\.\/media\/([^)]+)\)/g)].map((hit) => hit[1]))) {
  if (basename(match) !== match || !match.endsWith('.woff2')) throw new Error('Ressource CSS inattendue.');
  const uri = await asset('.next/static/media/' + match, 'font/woff2');
  css = css.replaceAll(`url(../media/${match})`, `url(${uri})`);
}
if (/url\((?!["']?data:)/.test(css))
  throw new Error('La feuille de style ne doit contenir aucun lien externe.');

const script = await build({
  absWorkingDir: root,
  entryPoints: ['preview/main.tsx'],
  bundle: true,
  minify: true,
  format: 'iife',
  jsx: 'automatic',
  platform: 'browser',
  target: ['es2022'],
  write: false,
  metafile: true,
  legalComments: 'inline',
  inject: [join(root, 'preview/memory.ts')],
  define: { 'process.env.NODE_ENV': '"production"', VENDIAI_PREVIEW_IMAGES: JSON.stringify(images) },
  plugins: [
    {
      name: 'vendiai-standalone',
      setup(builder) {
        builder.onResolve(
          { filter: /^(next\/(link|navigation|image)|@\/lib\/server\/(locale|workspace|env|supabase|owner))$/ },
          ({ path }) => ({ path: join(root, 'preview', paths.get(path)) }),
        );
      },
    },
  ],
});
if (
  Object.keys(script.metafile.inputs).some((file) =>
    /(?:@supabase\/|src\/lib\/server\/|src\/lib\/ai\/)/.test(file),
  )
) {
  throw new Error('Un module serveur s’est retrouvé dans l’aperçu.');
}
const styling = `
html{height:auto}.standalone-ribbon{border-bottom:1px solid #dfE7f4;background:#f2f5ff;color:#253b65;display:flex;align-items:center;gap:9px;padding:9px clamp(14px,2.5vw,32px);font-size:12px;flex-wrap:wrap}.standalone-dot{inline-size:7px;block-size:7px;background:#5b46d1;border-radius:50%;flex:none}.standalone-ribbon strong{font-weight:750}.standalone-note{color:#495a78;font-size:12px}.standalone-loading{padding:32px;color:#495a78}.standalone-ribbon bdi{font-size:inherit}@media(max-width:480px){.standalone-ribbon{gap:3px 7px}.standalone-note{flex-basis:100%;padding-inline-start:14px}.workarea{min-inline-size:0}}
`;
const out = join(root, 'VendiAI', 'Ouvrir VendiAI.html');
const js = script.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = `<!doctype html>
<html lang="fr" dir="ltr"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#F4F6FA">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'">
<title>VendiAI — Aperçu interactif</title><link rel="icon" href="${icon}">
<style>${css}\n${styling}</style></head><body>
<div id="vendiai-root"><p class="standalone-loading">Chargement de VendiAI…</p></div>
<noscript><p class="standalone-loading">L’aperçu interactif demande JavaScript. Ouvre ce fichier HTML dans un navigateur avec JavaScript activé.</p></noscript>
<script>${js}</script></body></html>\n`;
await mkdir(join(root, 'VendiAI'), { recursive: true });
await writeFile(out, html);
console.log(`Fichier d’aperçu : VendiAI/Ouvrir VendiAI.html · ${Buffer.byteLength(html)} octets`);
