import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OpenAIProvider } from '../../src/lib/ai/openai';
import { ProviderFault } from '../../src/lib/ai/provider';
import { checkVariants } from '../../src/lib/ai/guard';
import {
  authInput,
  briefSchema,
  newBrief,
  sanitizeSearch,
  variantSetSchema,
  type VariantSet,
} from '../../src/lib/domain';
import fr from '../../src/lib/messages/fr.json';
import en from '../../src/lib/messages/en.json';
import ar from '../../src/lib/messages/ar.json';

const brief = {
  ...newBrief('fr'),
  productName: 'Café Tchad',
  description: 'Café moulu',
  features: 'paquet de 250 g',
  price: '5 000 FCFA',
};
const text: VariantSet = {
  professional: {
    title: 'Café Tchad',
    intro: 'Découvrez notre café moulu.',
    body: 'Ce produit se présente en paquet de 250 g à 5 000 FCFA.',
    cta: 'Découvrez le produit.',
    hashtags: ['Café'],
  },
  catchy: {
    title: 'Parlons café',
    intro: 'Pour votre prochain café ?',
    body: 'Café Tchad : une façon simple de découvrir une nouvelle saveur.',
    cta: 'Dites-nous ce qui vous intéresse.',
    hashtags: [],
  },
  persuasive: {
    title: 'Votre moment café',
    intro: 'Choisissez un café selon vos goûts.',
    body: 'Retrouvez le café moulu et voyez s’il correspond à vos envies.',
    cta: 'Demandez plus de détails.',
    hashtags: [],
  },
};
const wire = (variants: unknown) =>
  Response.json({
    status: 'completed',
    output: [
      {
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text: JSON.stringify(variants) }],
      },
    ],
    usage: { input_tokens: 100, output_tokens: 210 },
  });

test('validation de domaines : champs manquants, E.164, contrôles et tailles', () => {
  assert.equal(briefSchema.safeParse(brief).success, true);
  assert.equal(briefSchema.safeParse({ ...brief, productName: '   ' }).success, false);
  assert.equal(briefSchema.safeParse({ ...brief, description: 'X'.repeat(1001) }).success, false);
  assert.equal(briefSchema.safeParse({ ...brief, description: '\u202Eabc' }).success, false);
  assert.equal(authInput.safeParse({ kind: 'verify', phone: '+23512345678', code: '123456' }).success, true);
  assert.equal(authInput.safeParse({ kind: 'updatePassword', password: 'أ'.repeat(50) }).success, false);
  assert.equal(sanitizeSearch('قهوة, ou(test)'), 'قهوة  ou test');
});
test('garde-fous : trois styles distincts et assertions chiffrées reliées au brief', () => {
  assert.equal(checkVariants(brief, text, []), true);
  assert.equal(checkVariants(brief, text, ['Café Tchad']), false);
  assert.equal(
    checkVariants(brief, { ...text, catchy: { ...text.catchy, body: text.professional.body } }, []),
    false,
  );
  for (const body of [
    'Café à 250 FCFA',
    'Remise de 80 %',
    'Certifié ISO',
    'Livraison gratuite',
    'Qualité garantie',
    'Visitez https://example.test',
  ]) {
    assert.equal(
      checkVariants(brief, { ...text, professional: { ...text.professional, body } }, []),
      false,
      body,
    );
  }
  assert.equal(checkVariants({ ...brief, language: 'ar' }, text, []), false);
  assert.equal(checkVariants({ ...brief, platform: 'whatsapp' }, text, []), false);
});
test('adaptateur OpenAI : payload sécurisé et structure des trois variantes (transport de test uniquement)', async () => {
  const provider = new OpenAIProvider('test-key', 'test-model', async (input, options) => {
    assert.equal(input, 'https://api.openai.com/v1/responses');
    assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer test-key');
    const body = JSON.parse(String(options?.body));
    assert.equal(body.store, false);
    assert.equal(body.max_output_tokens, 3000);
    assert.equal(body.tools, undefined);
    assert.equal(options?.redirect, 'error');
    assert.equal(body.text.format.strict, true);
    assert.equal(JSON.parse(body.input).productName, brief.productName);
    return wire(text);
  });
  assert.deepEqual(await provider.generate(brief, []), {
    variants: text,
    inputTokens: 100,
    outputTokens: 210,
  });
  const invalid = new OpenAIProvider('test-key', 'test-model', async () =>
    wire({ professional: text.professional }),
  );
  await assert.rejects(invalid.generate(brief, []), ProviderFault);
  const unavailable = new OpenAIProvider(
    'test-key',
    'test-model',
    async () => new Response('', { status: 429 }),
  );
  await assert.rejects(unavailable.generate(brief, []), ProviderFault);
  assert.equal(variantSetSchema.safeParse({ ...text, extra: text.professional }).success, false);
});
test('catalogues FR/EN/AR : mêmes clés et interpolations', () => {
  for (const translations of [en, ar]) {
    assert.deepEqual(Object.keys(translations).sort(), Object.keys(fr).sort());
    for (const [k, v] of Object.entries(fr)) {
      const translated = translations[k as keyof typeof fr];
      assert.ok(translated.trim(), k);
      const variables = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      assert.deepEqual(variables(translated), variables(v), k);
    }
  }
});
