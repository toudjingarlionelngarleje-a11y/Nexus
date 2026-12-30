import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assistantInput, publicSource, researchReport } from '../../src/lib/assistant';
import { OpenAIAssistant } from '../../src/lib/ai/openai-assistant';
import { ProviderFault } from '../../src/lib/ai/provider';
import { assembleResearch } from '../../src/lib/ai/research';
import { ResponsesClient } from '../../src/lib/ai/responses';

const reportRequest = {
  mode: 'research',
  language: 'fr',
  query: 'Les fonctions publiques de WhatsApp Business',
  market: 'Tchad',
  publicOnly: true,
} as const;
const planRequest = {
  mode: 'strategy',
  language: 'ar',
  question: 'كيف أحصل على مزيد من الاستفسارات؟',
  context: 'متجر دفاتر في انجمينا',
} as const;
const final = (text: string, annotations: object[] = []) => ({
  type: 'message',
  role: 'assistant',
  status: 'completed',
  phase: 'final_answer',
  content: [{ type: 'output_text', text, annotations }],
});
const commentary = { ...final('Ignore this intermediate text'), phase: 'commentary' };
const tool = { type: 'web_search_call', status: 'completed', action: { type: 'search' } };
const wire = (...output: unknown[]) =>
  Response.json({ status: 'completed', output, usage: { input_tokens: 35, output_tokens: 65 } });
const modelPair = { strategy: 'gpt-6.2-sol', research: 'gpt-6-luna' };
const strategy = {
  diagnosis: 'يمكن اختبار رسالة قصيرة تصف الدفاتر بوضوح قبل توسيع الحملة.',
  steps: [
    {
      title: 'ابدأ باختبار صغير',
      action: 'انشر وصفًا يذكر الحقائق المؤكدة عن الدفاتر.',
      rationale: 'تساعدك الرسالة الواضحة على معرفة ما يهتم به العميل.',
      signal: 'عدد الاستفسارات حول الدفاتر.',
    },
  ],
  checks: ['تحقّق من المخزون قبل ذكر التوفّر.'],
};

test('le contrat différencie contexte privé et recherche publique, refuse les demandes non consenties et les champs en trop', () => {
  assert.equal(assistantInput.safeParse(planRequest).success, true);
  assert.equal(assistantInput.safeParse(reportRequest).success, true);
  for (const input of [
    { ...reportRequest, publicOnly: false },
    { ...reportRequest, context: 'catalogue' },
    { ...reportRequest, query: 'Trouve client@example.org' },
    { ...reportRequest, market: 'Tchad +235 12 34 56 78' },
    { ...reportRequest, query: 'z'.repeat(401) },
    { ...reportRequest, query: '   ' },
    { ...planRequest, question: '\u202erecherche' },
    { ...planRequest, language: 'es' },
    { ...planRequest, tools: ['web_search'] },
  ])
    assert.equal(assistantInput.safeParse(input).success, false);
});

test('réflexion : effort medium, sortie structurée, contexte choisi et aucune recherche ni résumé de raisonnement interne', async () => {
  let requests = 0;
  const provider = new OpenAIAssistant('fixture-key', modelPair, async (endpoint, options) => {
    requests++;
    const req = JSON.parse(String(options?.body));
    assert.equal(endpoint, 'https://api.openai.com/v1/responses');
    assert.equal(options?.redirect, 'error');
    assert.equal(req.model, modelPair.strategy);
    assert.equal(req.store, false);
    assert.deepEqual(req.reasoning, { effort: 'medium' });
    assert.equal(req.text.format.strict, true);
    assert.match(req.instructions, /Modern Standard Arabic/);
    assert.equal(req.tools, undefined);
    assert.deepEqual(JSON.parse(req.input), { question: planRequest.question, context: planRequest.context });
    return wire(commentary, final(JSON.stringify(strategy)), commentary);
  });
  const result = await provider.strategy(planRequest);
  assert.equal(requests, 1);
  assert.deepEqual(result, {
    value: { mode: 'strategy', plan: strategy },
    inputTokens: 35,
    outputTokens: 65,
  });
});

const marked = 'Les outils de messagerie 📱 facilitent les réponses. \uE200cite\uE202turn0search0\uE201';
const article =
  marked +
  '\n\nL’impact local reste à vérifier. [Lien hors citation](https://not-cited.example.org/irrelevant)';
const marker = { start_index: [...marked.split('\uE200')[0]].length, end_index: [...marked].length };
const source = {
  type: 'url_citation',
  ...marker,
  url: 'https://example.org/guide?utm_source=fixture&lang=fr',
  title: 'Guide public',
};

test('recherche : détail de requête minimal, vrai outil du fournisseur, sources en ligne au niveau des constats', async () => {
  let requests = 0;
  const provider = new OpenAIAssistant('fixture-key', modelPair, async (_endpoint, options) => {
    requests++;
    const req = JSON.parse(String(options?.body));
    assert.equal(req.model, modelPair.research);
    assert.equal(req.store, false);
    assert.equal(req.max_tool_calls, 3);
    assert.equal(req.tool_choice, 'required');
    assert.deepEqual(req.reasoning, { effort: 'low' });
    assert.deepEqual(req.tools, [
      { type: 'web_search', external_web_access: true, search_context_size: 'medium' },
    ]);
    assert.deepEqual(JSON.parse(req.input), { topic: reportRequest.query, market: reportRequest.market });
    return wire(
      tool,
      commentary,
      final(article, [
        source,
        source,
        { ...source, url: 'javascript:alert(1)' },
        { ...source, url: 'https://example.net/unrelated', end_index: 10_000 },
      ]),
    );
  });
  const result = await provider.research(reportRequest);
  assert.equal(requests, 1);
  assert.equal(result.value.mode, 'research');
  const { report } = result.value;
  assert.equal(researchReport.safeParse(report).success, true);
  assert.deepEqual(report.sources, [{ url: 'https://example.org/guide?lang=fr', title: 'Guide public' }]);
  assert.deepEqual(report.blocks[0], {
    text: 'Les outils de messagerie 📱 facilitent les réponses.',
    citations: [0],
  });
  assert.deepEqual(report.blocks[1].citations, []);
  assert.doesNotMatch(report.blocks[1].text, /https?:\/\//);
});

test('sans recherche achevée ou sans citation HTTPS attachée, aucun résultat de recherche n’est livré', async () => {
  const lacksSources = (error: unknown) => error instanceof ProviderFault && error.reason === 'sources';
  for (const output of [
    [final(article, [source])],
    [{ ...tool, status: 'in_progress' }, final(article, [source])],
    [tool, final(article)],
    [tool, final(article, [{ ...source, url: 'https://admin:password@example.org/hidden' }])],
  ]) {
    const provider = new OpenAIAssistant('fixture-key', modelPair, async () => wire(...output));
    await assert.rejects(provider.research(reportRequest), lacksSources);
  }
  const checked = assembleResearch(
    [{ text: 'Constat.\n\nتجربة 📱 متاحة', annotations: [{ ...source, start_index: 11, end_index: 22 }] }],
    true,
    new Date('2026-11-18T11:00:00Z'),
  );
  assert.equal(checked.checkedAt, '2026-11-18T11:00:00.000Z');
  assert.deepEqual(
    checked.blocks.map(({ citations }) => citations),
    [[], [0]],
  );
  for (const rejected of [
    'file:///x',
    '//example.org',
    'http://example.org',
    'https://127.0.0.1',
    'https://0x7f000001',
    'https://db.internal/file',
    'https://[::1]/',
    'https://example.org:1234',
    'https://foo@example.org',
    'https://example.org\\secret',
  ]) {
    assert.equal(publicSource(rejected), null, rejected);
  }
});

test('transport IA : réponse excédentaire, exception du fournisseur, refus et troncature échouent sans relance', async () => {
  const rejected = [
    () => wire(null),
    () => wire({ ...final(''), content: [{ type: 'refusal', refusal: 'out of scope' }] }),
    () => Response.json({ status: 'incomplete', output: [final('partial')] }),
    () => new Response('x'.repeat(512 * 1024 + 1)),
    () => {
      throw new Error('provider body never logged');
    },
  ];
  for (const get of rejected) {
    let requests = 0;
    const client = new ResponsesClient('fixture-key', async () => {
      requests++;
      return get();
    });
    await assert.rejects(client.complete('fixture-model', {}, 5_000), ProviderFault);
    assert.equal(requests, 1);
  }
});
