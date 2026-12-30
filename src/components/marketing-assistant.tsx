'use client';

import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  BrainCircuit,
  Clipboard,
  FileInput,
  Globe2,
  ListChecks,
  LoaderCircle,
  LockKeyhole,
  Megaphone,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import {
  assistantInput,
  assistantLimits,
  assistantResult,
  type AssistantMode,
  type AssistantResult,
} from '@/lib/assistant';
import { direction, locales, type Locale } from '@/lib/catalog';
import { copyText, draftKey, mutate } from '@/lib/client';
import { draftSchema, type Usage } from '@/lib/domain';
import type { Message, Translate } from '@/lib/i18n';
import { EmptyState } from './empty-state';
import { useLocale } from './locale';
import { useOffline } from './pwa';
import { Action, Notice, PageHeading, SectionIcon, SelectFrame } from './ui';

type LocalResult = { data: AssistantResult; language: Locale };
type AssistantReply = AssistantResult & { usage: Usage };
const modes = [
  { id: 'ads', icon: Megaphone },
  { id: 'strategy', icon: BrainCircuit },
  { id: 'research', icon: Search },
] as const;

function planText(result: AssistantResult, t: Translate) {
  if (result.mode === 'strategy') {
    const { diagnosis, steps, checks } = result.plan;
    return [
      diagnosis,
      ...steps.map(
        (step, index) =>
          `${index + 1}. ${step.title}\n${step.action}\n${t('assistant.why')} : ${step.rationale}\n${t('assistant.measure')} : ${step.signal}`,
      ),
      `${t('assistant.checks')}\n${checks.map((check) => `• ${check}`).join('\n')}`,
    ].join('\n\n');
  }
  return [
    ...result.report.blocks.map(
      ({ text, citations }) =>
        `${text}${citations.length ? ` ${citations.map((index) => `[${index + 1}]`).join(' ')}` : ` (${t('assistant.unsourced')})`}`,
    ),
    ...result.report.sources.map(({ url, title }, index) => `[${index + 1}] ${title} — ${url}`),
  ].join('\n\n');
}

export function MarketingAssistant({
  scope,
  onlineAI,
  webSearch,
  usage: initialUsage,
  dataError,
}: {
  scope: string;
  onlineAI: boolean;
  webSearch: boolean;
  usage: Usage | null;
  dataError: boolean;
}) {
  const { t, locale } = useLocale();
  const offline = useOffline();
  const [mode, setMode] = useState<AssistantMode>('strategy');
  const [languageChoice, setLanguage] = useState<Locale>();
  const language = languageChoice ?? locale;
  const [question, setQuestion] = useState('');
  const [context, setContext] = useState('');
  const [query, setQuery] = useState('');
  const [market, setMarket] = useState('');
  const [publicOnly, setPublicOnly] = useState(false);
  const [usage, setUsage] = useState(initialUsage);
  const [results, setResults] = useState<Partial<Record<AssistantMode, LocalResult>>>({});
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: Message; info?: boolean }>();
  const [copyFeedback, setCopyFeedback] = useState<Message>();
  const inFlight = useRef(false);
  const responseRef = useRef<HTMLElement>(null);
  const isResearch = mode === 'research';
  const result = results[mode];
  const hasQuota = !usage || usage.used < usage.limit;
  const available = onlineAI && !dataError && (!isResearch || webSearch);
  const capable = available && !offline && hasQuota;
  const feedbackId = 'assistant-feedback';
  const blockedId = 'assistant-status';

  function useBrief() {
    try {
      const raw = draftSchema.safeParse(JSON.parse(sessionStorage.getItem(draftKey(scope)) ?? 'null'));
      if (raw.success && (raw.data.productName.trim() || raw.data.description.trim())) {
        const { productName, description, features, audience } = raw.data;
        setContext(
          [productName, description, features, audience]
            .filter((item) => item.trim())
            .join('\n')
            .slice(0, assistantLimits.context),
        );
        setFeedback({ message: 'assistant.briefReady', info: true });
        return;
      }
    } catch {
      /* in a restricted browser, the user can still type the context */
    }
    setFeedback({ message: 'assistant.briefMissing', info: true });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!capable || inFlight.current) return;
    const parsed = assistantInput.safeParse(
      isResearch ? { mode, query, market, language, publicOnly } : { mode, question, context, language },
    );
    if (!parsed.success) {
      setFeedback({ message: 'error.invalid' });
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setFeedback(undefined);
    setCopyFeedback(undefined);
    if (isResearch) setPublicOnly(false);
    try {
      const response = await mutate<AssistantReply>('/api/assistant', 'POST', parsed.data);
      if (!response.ok) {
        if (response.usage) setUsage(response.usage);
        setFeedback({ message: `error.${response.code}` });
        return;
      }
      const { usage: after, ...answer } = response.data;
      const checked = assistantResult.safeParse(answer);
      if (after) setUsage(after);
      if (!checked.success || checked.data.mode !== mode) {
        setFeedback({ message: 'error.ai' });
        return;
      }
      setResults((previous) => ({ ...previous, [mode]: { data: checked.data, language } }));
      requestAnimationFrame(() => {
        if (matchMedia('(max-width: 960px)').matches) responseRef.current?.scrollIntoView({ block: 'start' });
        responseRef.current?.focus({ preventScroll: true });
      });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="page-stack assistant">
      <PageHeading
        title={t('nav.assistant')}
        eyebrow={t('assistant.eyebrow')}
        description={t('assistant.lead')}
      />
      <div className="assistant-modes" role="group" aria-label={t('assistant.modes')}>
        {modes.map(({ id, icon: Icon }, i) => {
          const content = (
            <>
              <span className="assistant-mode-icon">
                <Icon size={19} aria-hidden="true" />
              </span>
              <span className="assistant-mode-copy">
                <span className="assistant-mode-label">{t(`assistant.${id}`)}</span>
                <span className="assistant-mode-hint">{t(`assistant.${id}Hint`)}</span>
              </span>
              {id === 'ads' ? (
                <ArrowRight className="directional assistant-mode-arrow" size={16} aria-hidden="true" />
              ) : (
                <span className="assistant-mode-num" aria-hidden="true">
                  0{i + 1}
                </span>
              )}
            </>
          );
          return id === 'ads' ? (
            <Link href="/creer" key={id} className="assistant-mode">
              {content}
            </Link>
          ) : (
            <button
              type="button"
              key={id}
              className="assistant-mode"
              aria-pressed={mode === id}
              disabled={busy}
              onClick={() => {
                setMode(id);
                setFeedback(undefined);
                setCopyFeedback(undefined);
                setPublicOnly(false);
              }}
            >
              {content}
            </button>
          );
        })}
      </div>
      {!onlineAI && (
        <Notice id={blockedId}>
          <strong>{t('assistant.unavailable')}</strong>
          <br />
          {t('assistant.unavailableDesc')}
        </Notice>
      )}
      {onlineAI && isResearch && !webSearch && <Notice id={blockedId}>{t('assistant.webOff')}</Notice>}
      {dataError && <Notice>{t('error.database')}</Notice>}
      <div className="assistant-grid">
        <form
          className="panel assistant-form"
          onSubmit={submit}
          aria-busy={busy}
          aria-labelledby="assistant-form-heading"
        >
          <div className="module-heading">
            <SectionIcon color={isResearch ? 'blue' : 'violet'}>
              {isResearch ? <Globe2 size={20} /> : <BrainCircuit size={20} />}
            </SectionIcon>
            <div>
              <h2 id="assistant-form-heading">
                {t(isResearch ? 'assistant.researchForm' : 'assistant.strategyForm')}
              </h2>
              <p>{t(isResearch ? 'assistant.researchFormHint' : 'assistant.strategyFormHint')}</p>
            </div>
          </div>
          {isResearch ? (
            <>
              <div className="field">
                <label htmlFor="assistant-query">{t('assistant.query')}</label>
                <textarea
                  id="assistant-query"
                  rows={3}
                  required
                  minLength={8}
                  maxLength={assistantLimits.query}
                  value={query}
                  disabled={busy}
                  placeholder={t('assistant.queryExample')}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setPublicOnly(false);
                    setFeedback(undefined);
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor="assistant-market">{t('assistant.market')}</label>
                <input
                  id="assistant-market"
                  maxLength={assistantLimits.market}
                  value={market}
                  disabled={busy}
                  placeholder={t('assistant.marketExample')}
                  onChange={(event) => {
                    setMarket(event.target.value);
                    setPublicOnly(false);
                    setFeedback(undefined);
                  }}
                />
              </div>
            </>
          ) : (
            <>
              <div className="field">
                <label htmlFor="assistant-question">{t('assistant.question')}</label>
                <textarea
                  id="assistant-question"
                  rows={3}
                  required
                  minLength={8}
                  maxLength={assistantLimits.question}
                  value={question}
                  disabled={busy}
                  placeholder={t('assistant.questionExample')}
                  onChange={(event) => {
                    setQuestion(event.target.value);
                    setFeedback(undefined);
                  }}
                />
              </div>
              <div className="field">
                <div className="assistant-field-action">
                  <label className="field-label" htmlFor="assistant-context">
                    {t('assistant.context')}
                  </label>
                  <Action tone="quiet" className="assistant-import" disabled={busy} onClick={useBrief}>
                    <FileInput size={15} aria-hidden="true" />
                    {t('assistant.useBrief')}
                  </Action>
                </div>
                <textarea
                  id="assistant-context"
                  rows={3}
                  maxLength={assistantLimits.context}
                  value={context}
                  disabled={busy}
                  placeholder={t('assistant.contextExample')}
                  onChange={(event) => {
                    setContext(event.target.value);
                    setFeedback(undefined);
                  }}
                />
              </div>
            </>
          )}
          <div className="field">
            <label htmlFor="assistant-language">{t('assistant.language')}</label>
            <SelectFrame>
              <select
                id="assistant-language"
                value={language}
                disabled={busy}
                onChange={(event) => setLanguage(event.target.value as Locale)}
              >
                {locales.map(({ id, label }) => (
                  <option value={id} key={id} lang={id}>
                    {label}
                  </option>
                ))}
              </select>
            </SelectFrame>
          </div>
          {isResearch ? (
            <div className="assistant-policy">
              <p id="assistant-public-help">
                <LockKeyhole size={15} aria-hidden="true" />
                {t('assistant.publicHint')}
              </p>
              <label className="assistant-consent">
                <input
                  type="checkbox"
                  checked={publicOnly}
                  disabled={busy}
                  aria-describedby="assistant-public-help"
                  onChange={(event) => setPublicOnly(event.target.checked)}
                />
                {t('assistant.publicConfirm')}
              </label>
            </div>
          ) : (
            <p className="assistant-privacy helper-text">
              <ShieldCheck size={15} aria-hidden="true" />
              {t('assistant.privateHint')}
            </p>
          )}
          <div className="assistant-submit">
            <Action
              type="submit"
              disabled={busy || !capable || (isResearch && !publicOnly)}
              aria-describedby={
                !available && (!onlineAI || (isResearch && !webSearch)) ? blockedId : undefined
              }
            >
              {busy ? (
                <LoaderCircle size={17} className="spin" aria-hidden="true" />
              ) : isResearch ? (
                <Search size={17} aria-hidden="true" />
              ) : (
                <Sparkles size={17} aria-hidden="true" />
              )}
              {t(isResearch ? 'assistant.runResearch' : 'assistant.runStrategy')}
            </Action>
            {usage && (
              <span className="assistant-credit" role="status">
                {t('assistant.credits', {
                  used: new Intl.NumberFormat(locale).format(usage.used),
                  limit: new Intl.NumberFormat(locale).format(usage.limit),
                })}
              </span>
            )}
          </div>
          {busy && (
            <p className="helper-text" role="status">
              {t(isResearch ? 'assistant.searching' : 'assistant.thinking')}
            </p>
          )}
          {!hasQuota && <p className="helper-text">{t('error.quota')}</p>}
          {feedback && (
            <p
              id={feedbackId}
              className={feedback.info ? 'helper-text' : 'assistant-error'}
              role={feedback.info ? 'status' : 'alert'}
            >
              {t(feedback.message)}
            </p>
          )}
        </form>
        <section
          className="panel assistant-output"
          aria-labelledby="assistant-output-heading"
          aria-busy={busy}
          ref={responseRef}
          tabIndex={-1}
        >
          <div className="assistant-output-header">
            <div className="module-heading">
              <SectionIcon color={isResearch ? 'blue' : 'violet'}>
                {isResearch ? <Search size={20} /> : <ListChecks size={20} />}
              </SectionIcon>
              <div>
                <h2 id="assistant-output-heading">
                  {t(isResearch ? 'assistant.researchResult' : 'assistant.strategyResult')}
                </h2>
                <p>{t(isResearch ? 'assistant.researchResultHint' : 'assistant.strategyResultHint')}</p>
              </div>
            </div>
            {result && (
              <Action
                tone="secondary"
                className="assistant-copy"
                onClick={async () => setCopyFeedback(await copyText(planText(result.data, t)))}
              >
                <Clipboard size={16} aria-hidden="true" />
                {t('common.copy')}
              </Action>
            )}
          </div>
          {!result ? (
            <EmptyState
              kind="results"
              title={t(isResearch ? 'assistant.noResearch' : 'assistant.noStrategy')}
              description={t(isResearch ? 'assistant.noResearchHint' : 'assistant.noStrategyHint')}
              className="assistant-empty"
            />
          ) : result.data.mode === 'strategy' ? (
            <div className="assistant-answer">
              <p className="assistant-diagnosis" lang={result.language} dir={direction(result.language)}>
                {result.data.plan.diagnosis}
              </p>
              <ol className="assistant-actions">
                {result.data.plan.steps.map((step, i) => (
                  <li key={i}>
                    <span className="assistant-step-index" aria-hidden="true">
                      {new Intl.NumberFormat(locale).format(i + 1)}
                    </span>
                    <div>
                      <h3 lang={result.language} dir={direction(result.language)}>
                        {step.title}
                      </h3>
                      <p lang={result.language} dir={direction(result.language)}>
                        {step.action}
                      </p>
                      <p>
                        <strong>{t('assistant.why')} :</strong>{' '}
                        <bdi lang={result.language}>{step.rationale}</bdi>
                      </p>
                      <p>
                        <strong>{t('assistant.measure')} :</strong>{' '}
                        <bdi lang={result.language}>{step.signal}</bdi>
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="assistant-checks">
                <h3>{t('assistant.checks')}</h3>
                <ul lang={result.language} dir={direction(result.language)}>
                  {result.data.plan.checks.map((check, i) => (
                    <li key={i}>{check}</li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <ResearchContent value={result.data.report} language={result.language} locale={locale} t={t} />
          )}
          {copyFeedback && (
            <p className="helper-text" role="status">
              {t(copyFeedback)}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function ResearchContent({
  value,
  language,
  locale,
  t,
}: {
  value: Extract<AssistantResult, { mode: 'research' }>['report'];
  language: Locale;
  locale: Locale;
  t: Translate;
}) {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(value.checkedAt),
  );
  return (
    <div className="assistant-answer assistant-report">
      <p className="assistant-date">
        <Globe2 size={15} aria-hidden="true" />
        {t('assistant.checkedAt', { date })}
      </p>
      {value.blocks.map(({ text, citations }, i) => (
        <div className="assistant-research-block" key={i}>
          <p lang={language} dir={direction(language)}>
            {text}
          </p>
          {citations.length ? (
            <span className="assistant-citations">
              {citations.map((index) => {
                const source = value.sources[index];
                const host = new URL(source.url).hostname;
                return (
                  <a
                    key={index}
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    referrerPolicy="no-referrer"
                    title={source.title}
                    aria-label={t('assistant.source', { number: index + 1, title: source.title })}
                  >
                    <span dir="ltr">
                      {index + 1} · {host}
                    </span>
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </a>
                );
              })}
            </span>
          ) : (
            <span className="assistant-unsourced">{t('assistant.unsourced')}</span>
          )}
        </div>
      ))}
      <p className="assistant-privacy helper-text">
        <ShieldCheck size={15} aria-hidden="true" />
        {t('assistant.checkSources')}
      </p>
    </div>
  );
}
