import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { request, type APIResponse } from '@playwright/test';
import { z } from 'zod';
import { researchReport, strategyPlan, type AiKind } from '../src/lib/assistant';
import { localeIds, type Locale } from '../src/lib/catalog';
import { authInput, errorCodes, newBrief, uidSchema, variantSetSchema } from '../src/lib/domain';

class ReceiptFault extends Error {}
const usage =
  'Usage : npm run recette:ia -- --autoriser-1-appel [--mode=publicite|reflexion|recherche] [--langue=fr|en|ar]';
const modes = [
  ['publicite', 'ads'],
  ['reflexion', 'strategy'],
  ['recherche', 'research'],
] as const;
const countersShape = z
  .object({ used: z.number().int().positive(), limit: z.number().int().positive() })
  .refine(({ used, limit }) => used <= limit);
const completion = z.object({
  id: uidSchema,
  variants: variantSetSchema,
  usage: countersShape,
});
const advice = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('strategy'), plan: strategyPlan, usage: countersShape }),
  z.strictObject({ mode: z.literal('research'), report: researchReport, usage: countersShape }),
]);
const savedAd = z.object({ id: uidSchema });
const loginResult = z.object({ result: z.literal('signedIn') });
const examples = {
  fr: 'Carnet de notes à couverture bleue, avec des pages lignées.',
  en: 'A notebook with a blue cover and ruled pages.',
  ar: 'دفتر ملاحظات بغطاء أزرق وصفحات مسطرة.',
};

const strategyQuestions = {
  fr: 'Quels premiers tests mener pour présenter ce carnet sur WhatsApp ?',
  en: 'What should I test first to introduce this notebook on WhatsApp?',
  ar: 'ما أول الاختبارات لعرض دفتر الملاحظات هذا على واتساب؟',
};
const researchQuestions = {
  fr: 'Que dit la documentation officielle sur les fonctions de catalogue de WhatsApp Business ?',
  en: 'What does the official documentation say about WhatsApp Business catalog features?',
  ar: 'ماذا توضّح الوثائق الرسمية عن ميزات الكتالوج في واتساب للأعمال؟',
};

export type SmokeConfig = {
  origin: string;
  account: { kind: 'login'; email: string; password: string };
  language: Locale;
  mode?: AiKind;
};
export function configForReceipt(args: string[], env: Record<string, string | undefined>): SmokeConfig {
  if (['CI', 'GITHUB_ACTIONS'].some((name) => /^(?:true|1)$/i.test(env[name] ?? ''))) {
    throw new ReceiptFault('La recette avec un appel réel ne doit pas tourner en CI.');
  }
  let approved: boolean | undefined;
  let code: string | undefined;
  let selection: string | undefined;
  try {
    const { values } = parseArgs({
      args,
      options: {
        'autoriser-1-appel': { type: 'boolean' },
        langue: { type: 'string', default: 'fr' },
        mode: { type: 'string', default: 'publicite' },
      },
    });
    approved = values['autoriser-1-appel'];
    code = values.langue;
    selection = values.mode;
  } catch {
    throw new ReceiptFault(usage);
  }
  if (!approved) throw new ReceiptFault(`Ce test consomme un crédit et peut être facturé. ${usage}`);
  const language = localeIds.find((id) => id === code);
  const mode = modes.find(([name]) => name === selection)?.[1];
  if (!language || !mode) throw new ReceiptFault(usage);
  const origin = env.VENDIAI_RECETTE_URL ?? '';
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new ReceiptFault('Renseigner VENDIAI_RECETTE_URL dans le fichier de recette.');
  }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
    ![url.origin, url.origin + '/'].includes(origin)
  ) {
    throw new ReceiptFault(
      'VENDIAI_RECETTE_URL doit être l’origine exacte de ton site de test, en HTTPS (ou HTTP loopback).',
    );
  }
  const parsed = authInput.safeParse({
    kind: 'login',
    email: env.VENDIAI_RECETTE_EMAIL,
    password: env.VENDIAI_RECETTE_PASSWORD,
  });
  if (!parsed.success || parsed.data.kind !== 'login')
    throw new ReceiptFault('Renseigner les identifiants d’un compte de test déjà confirmé.');
  return { origin: url.origin, account: parsed.data, language, mode };
}

const wire = z.object({ ok: z.boolean(), data: z.unknown().optional(), code: z.string().optional() });
async function read<T>(response: APIResponse, shape: z.ZodType<T>, stage: string) {
  const decoded = wire.safeParse(await response.json().catch(() => null));
  if (!response.ok() || !decoded.success || !decoded.data.ok) {
    const supplied = decoded.success ? decoded.data.code : undefined;
    const safe = errorCodes.find((code) => code === supplied);
    throw new ReceiptFault(`${stage} : HTTP ${response.status()}${safe ? ` (${safe})` : ''}.`);
  }
  const data = shape.safeParse(decoded.data.data);
  if (!data.success) throw new ReceiptFault(`${stage} : réponse inattendue.`);
  return data.data;
}

export async function runReceipt(config: SmokeConfig, announce: (message: string) => void = console.log) {
  const context = await request.newContext({
    baseURL: config.origin,
    extraHTTPHeaders: { Origin: config.origin },
    timeout: 85_000,
    maxRedirects: 0,
  });
  const once = { maxRedirects: 0, maxRetries: 0 } as const;
  const mode = config.mode ?? 'ads';
  const unique = Array.from(randomBytes(6), (byte) => String.fromCharCode(65 + (byte % 26))).join('');
  const brief = {
    ...newBrief(config.language),
    productName: `Noro ${unique}`,
    description: examples[config.language],
    platform: 'whatsapp' as const,
  };
  let stage = 'Connexion du compte de test';
  let signedIn = false;
  let adId: string | undefined;
  let fault: Error | undefined;
  let counters: z.infer<typeof completion>['usage'] | undefined;
  let cleanupComplete = true;
  try {
    await read(await context.post('/api/auth', { ...once, data: config.account }), loginResult, stage);
    signedIn = true;
    stage = 'Demande IA : ' + (modes.find((item) => item[1] === mode)?.[0] ?? 'publicite');
    announce('Envoi d’une seule demande réelle au studio (peut être facturée). Pas de relance automatique.');
    const started = performance.now();
    if (mode !== 'ads') {
      const data =
        mode === 'strategy'
          ? {
              mode,
              language: config.language,
              question: strategyQuestions[config.language],
              context: examples[config.language],
            }
          : {
              mode,
              language: config.language,
              query: researchQuestions[config.language],
              market: '',
              publicOnly: true,
            };
      const answer = await read(await context.post('/api/assistant', { ...once, data }), advice, stage);
      if (answer.mode !== mode) throw new ReceiptFault(`${stage} : type de réponse inattendu.`);
      counters = answer.usage;
      announce(`Délai de réponse de l’assistant : ${((performance.now() - started) / 1000).toFixed(2)} s.`);
    } else {
      const generated = await read(
        await context.post('/api/generate', { ...once, data: { brief, avoidTitles: [] } }),
        completion,
        stage,
      );
      counters = generated.usage;
      announce(`Délai de réponse du studio : ${((performance.now() - started) / 1000).toFixed(2)} s.`);
      stage = 'Sauvegarde de l’annonce de test';
      const result = await read(
        await context.post('/api/ads', {
          ...once,
          data: {
            ...generated.variants.professional,
            generation_id: generated.id,
            variant: 'professional',
            platform: brief.platform,
            language: brief.language,
            product_name: brief.productName,
          },
        }),
        savedAd,
        stage,
      );
      adId = result.id;
      stage = 'Lecture dans l’historique';
      const history = await context.get(`/historique?ad=${encodeURIComponent(adId)}`, once);
      if (!history.ok() || !(await history.text()).includes(brief.productName)) {
        throw new ReceiptFault('L’annonce enregistrée n’a pas été retrouvée dans l’historique de test.');
      }
    }
  } catch (error) {
    fault =
      error instanceof ReceiptFault ? error : new ReceiptFault(`${stage} : échec réseau ou délai dépassé.`);
  } finally {
    const done = async (operation: () => Promise<APIResponse>) => {
      try {
        const res = await operation();
        const body = wire.safeParse(await res.json().catch(() => null));
        return res.ok() && body.success && body.data.ok;
      } catch {
        return false;
      }
    };
    if (adId) cleanupComplete = await done(() => context.delete(`/api/ads/${adId}`, once));
    if (signedIn && !(await done(() => context.post('/api/auth', { ...once, data: { kind: 'logout' } }))))
      cleanupComplete = false;
    await context.dispose();
  }
  if (!cleanupComplete)
    announce('Nettoyage non confirmé : vérifier l’annonce et la session du compte de test.');
  if (fault) throw fault;
  if (!cleanupComplete || !counters) throw new ReceiptFault('La recette n’a pas pu confirmer le nettoyage.');
  return counters;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const config = configForReceipt(process.argv.slice(2), process.env);
    const counters = await runReceipt(config);
    const verified =
      config.mode === 'strategy'
        ? 'plan d’action structuré et déconnexion'
        : config.mode === 'research'
          ? 'note de recherche avec citations HTTPS et déconnexion'
          : 'trois variantes, historique, suppression de l’annonce de test et déconnexion';
    console.log(`Recette IA validée (${config.language.toUpperCase()}) : ${verified}.`);
    console.log(
      `Compteur du compte de test : ${counters.used}/${counters.limit}. Le crédit IA n’est pas remboursé.`,
    );
  } catch (error) {
    console.error(
      error instanceof ReceiptFault
        ? error.message
        : 'Recette arrêtée. Pas de nouvelle tentative automatique.',
    );
    process.exitCode = 1;
  }
}
