'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlignLeft,
  BriefcaseBusiness,
  Camera,
  CircleCheck,
  CircleHelp,
  Copy,
  FileText,
  Hash,
  History,
  LoaderCircle,
  Megaphone,
  MessageCircle,
  MousePointer2,
  Music2,
  Package,
  Pencil,
  Radio,
  RefreshCw,
  Save,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Type,
} from 'lucide-react';
import {
  direction,
  locales,
  objectiveIds,
  platforms,
  styleIds,
  toneIds,
  type AdStyle,
  type Platform,
} from '@/lib/catalog';
import { deliverText, discardDraft, draftKey, mutate } from '@/lib/client';
import {
  adContentSchema,
  briefSchema,
  draftSchema,
  newBrief,
  type AdContent,
  type Brief,
  type GenerateResult,
  type ProductBrief,
  type Usage,
} from '@/lib/domain';
import type { Message } from '@/lib/i18n';
import { AdText } from './ad-text';
import { Dialog } from './dialog';
import { EmptyState } from './empty-state';
import { useLocale } from './locale';
import { useOffline } from './pwa';
import { Action, ActionLink, Notice, PageHeading, SectionIcon, SelectFrame } from './ui';

const platformIcons = {
  facebook: Radio,
  instagram: Camera,
  tiktok: Music2,
  whatsapp: MessageCircle,
  linkedin: BriefcaseBusiness,
};
const outputSections = [
  { key: 'studio.titleField', icon: Type },
  { key: 'studio.intro', icon: AlignLeft },
  { key: 'studio.body', icon: FileText },
  { key: 'studio.cta', icon: MousePointer2 },
  { key: 'studio.tags', icon: Hash },
] as const;
const fillProduct = (draft: Brief, product: ProductBrief): Brief => ({
  ...draft,
  productName: product.name,
  price: product.price,
  description: product.description,
  features: product.features,
});

type Generation = GenerateResult & { brief: Brief };
export function AdStudio({
  scope,
  canGenerate,
  usage: initialUsage,
  products,
  chosen,
  dataError,
}: {
  scope: string;
  canGenerate: boolean;
  usage: Usage | null;
  products: Pick<ProductBrief, 'id' | 'name'>[];
  chosen?: ProductBrief;
  dataError: boolean;
}) {
  const { t, locale } = useLocale();
  const offline = useOffline();
  const initial = useRef({ locale, chosen });
  const [brief, setBrief] = useState<Brief>(() =>
    chosen ? fillProduct(newBrief(locale), chosen) : newBrief(locale),
  );
  const [hydrated, setHydrated] = useState(false);
  const [catalogProduct, setCatalogProduct] = useState(chosen?.id ?? '');
  const [active, setActive] = useState<AdStyle>('professional');
  const [usage, setUsage] = useState(initialUsage);
  const [generation, setGeneration] = useState<Generation | null>(null);
  const [busy, setBusy] = useState<'generate' | 'save' | 'product' | null>(null);
  const [feedback, setFeedback] = useState<Message>();
  const [outputFeedback, setOutputFeedback] = useState<Message>();
  const [editing, setEditing] = useState(false);
  const [stored, setStored] = useState<Partial<Record<AdStyle, boolean>>>({});
  const formRef = useRef<HTMLFormElement>(null);
  const resultRef = useRef<HTMLElement>(null);
  const number = (value: number) => new Intl.NumberFormat(locale).format(value);
  useEffect(() => {
    let next = newBrief(initial.current.locale);
    try {
      const result = draftSchema.safeParse(JSON.parse(sessionStorage.getItem(draftKey(scope)) ?? 'null'));
      if (result.success) next = result.data;
    } catch {
      /* no storage available */
    }
    const source = initial.current.chosen;
    setBrief(source ? fillProduct(next, source) : next);
    setHydrated(true);
  }, [scope]);
  useEffect(() => {
    if (!hydrated) return;
    try {
      sessionStorage.setItem(draftKey(scope), JSON.stringify(brief));
    } catch {
      /* drafts are optional in restricted browsers */
    }
  }, [hydrated, brief, scope]);

  function edit<K extends keyof Brief>(key: K, value: Brief[K]) {
    setBrief((last) => ({ ...last, [key]: value }));
    setFeedback(undefined);
  }
  async function selectProduct(id: string) {
    const prior = catalogProduct;
    setCatalogProduct(id);
    setFeedback(undefined);
    if (!id) return;
    setBusy('product');
    const result = await mutate<ProductBrief>(`/api/products/${id}`, 'GET');
    setBusy(null);
    if (!result.ok) {
      setCatalogProduct(prior);
      setFeedback(`error.${result.code}`);
      return;
    }
    setBrief((draft) => fillProduct(draft, result.data));
  }
  function resetDraft() {
    discardDraft(scope);
    setBrief(newBrief(locale));
    setCatalogProduct('');
    setFeedback(undefined);
    formRef.current?.querySelector<HTMLInputElement>('#ad-name')?.focus();
  }
  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !hydrated || (canGenerate && offline)) return;
    const parsed = briefSchema.safeParse(brief);
    if (!parsed.success) {
      setFeedback('error.invalid');
      const name = String(parsed.error.issues[0]?.path[0]);
      const field = formRef.current?.elements.namedItem(name);
      if (field instanceof HTMLElement) field.focus();
      return;
    }
    if (!canGenerate) {
      setFeedback('studio.verified');
      return;
    }
    setBusy('generate');
    setFeedback(undefined);
    setOutputFeedback(undefined);
    const result = await mutate<GenerateResult>('/api/generate', 'POST', {
      brief: parsed.data,
      avoidTitles: generation ? styleIds.map((id) => generation.variants[id].title) : [],
    });
    setBusy(null);
    if (!result.ok) {
      if (result.usage) setUsage(result.usage);
      setFeedback(`error.${result.code}`);
      if (generation) setOutputFeedback(`error.${result.code}`);
      return;
    }
    setGeneration({ ...result.data, brief: parsed.data });
    setUsage(result.data.usage);
    setActive('professional');
    setStored({});
    requestAnimationFrame(() => {
      if (window.matchMedia('(max-width:780px)').matches)
        resultRef.current?.scrollIntoView({ block: 'start' });
      resultRef.current?.focus({ preventScroll: true });
    });
  }
  const ad = generation?.variants[active];
  const currentBrief = briefSchema.safeParse(brief);
  const changed =
    !!generation &&
    (!currentBrief.success || JSON.stringify(generation.brief) !== JSON.stringify(currentBrief.data));
  const exhausted = !!usage && usage.used >= usage.limit;
  const disabledGenerate = !!busy || !hydrated || (canGenerate && (offline || exhausted));
  async function save() {
    if (!generation || !ad || busy || offline) return;
    setBusy('save');
    setOutputFeedback(undefined);
    const response = await mutate('/api/ads', 'POST', {
      ...ad,
      generation_id: generation.id,
      variant: active,
      platform: generation.brief.platform,
      language: generation.brief.language,
      product_name: generation.brief.productName,
    });
    setBusy(null);
    if (!response.ok) {
      setOutputFeedback(`error.${response.code}`);
      return;
    }
    setStored((last) => ({ ...last, [active]: true }));
    setOutputFeedback('common.saved');
  }
  async function deliver(mode: 'copy' | 'share') {
    if (!ad) return;
    const message = await deliverText(mode, ad);
    if (message) setOutputFeedback(message);
  }
  const disabledNotice = !canGenerate ? (
    <Notice id="studio-status">
      <strong>{t('studio.unavailable')}</strong>
      <br />
      {t('studio.unavailableDesc')}
    </Notice>
  ) : null;
  return (
    <div className="page-stack">
      <PageHeading
        eyebrow={t('studio.label')}
        title={t('nav.create')}
        description={t('studio.lead')}
        action={
          <div className="assistant-studio-actions">
            <ActionLink href="/assistant" tone="secondary">
              <Sparkles size={17} aria-hidden="true" />
              {t('nav.assistant')}
            </ActionLink>
            <ActionLink href="/historique" tone="secondary">
              <History size={17} aria-hidden="true" />
              {t('nav.history')}
            </ActionLink>
          </div>
        }
      />
      {dataError && <Notice>{t('error.database')}</Notice>}
      {!canGenerate && (
        <div className="studio-compact-notice">
          <Notice>{t('studio.unavailableDesc')}</Notice>
        </div>
      )}
      <div className="studio-grid">
        <form
          ref={formRef}
          className="panel brief-card"
          onSubmit={generate}
          aria-busy={busy === 'generate' || busy === 'product'}
        >
          <div className="module-heading">
            <SectionIcon>
              <Package size={20} />
            </SectionIcon>
            <div>
              <h2>{t('studio.product')}</h2>
              <p>{t('studio.productDesc')}</p>
            </div>
          </div>
          <fieldset className="studio-fields" disabled={busy === 'generate' || busy === 'product'}>
            <legend className="sr-only">{t('studio.product')}</legend>
            {!!products.length && (
              <div className="field product-picker">
                <label htmlFor="catalog-product">{t('studio.pick')}</label>
                <SelectFrame>
                  <select
                    id="catalog-product"
                    value={catalogProduct}
                    onChange={(event) => void selectProduct(event.target.value)}
                    disabled={offline}
                  >
                    <option value="">{t('studio.pickNone')}</option>
                    {products.map((product) => (
                      <option value={product.id} key={product.id}>
                        {product.name}
                      </option>
                    ))}
                  </select>
                </SelectFrame>
              </div>
            )}
            <div className="field-grid">
              <div className="field product-name-field">
                <label htmlFor="ad-name">
                  {t('studio.name')} <span aria-hidden="true">*</span>
                </label>
                <input
                  id="ad-name"
                  dir="auto"
                  name="productName"
                  placeholder={t('studio.nameHint')}
                  value={brief.productName}
                  onChange={(event) => edit('productName', event.target.value)}
                  maxLength={120}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="ad-price">{t('studio.price')}</label>
                <input
                  id="ad-price"
                  dir="auto"
                  name="price"
                  placeholder={t('studio.priceHint')}
                  maxLength={48}
                  value={brief.price}
                  onChange={(event) => edit('price', event.target.value)}
                />
              </div>
              <div className="field field-wide">
                <label htmlFor="ad-desc">
                  {t('studio.description')} <span aria-hidden="true">*</span>
                </label>
                <textarea
                  id="ad-desc"
                  dir="auto"
                  name="description"
                  placeholder={t('studio.descHint')}
                  rows={3}
                  maxLength={1000}
                  value={brief.description}
                  onChange={(event) => edit('description', event.target.value)}
                  required
                  aria-describedby="ad-desc-count"
                />
                <small id="ad-desc-count" className="field-count">
                  {t('studio.count', { n: number(brief.description.length), max: number(1000) })}
                </small>
              </div>
              <div className="field field-wide">
                <label htmlFor="ad-features">{t('studio.features')}</label>
                <textarea
                  id="ad-features"
                  dir="auto"
                  name="features"
                  placeholder={t('studio.featureHint')}
                  maxLength={600}
                  rows={2}
                  value={brief.features}
                  onChange={(event) => edit('features', event.target.value)}
                />
              </div>
              <div className="field field-wide">
                <label htmlFor="ad-target">{t('studio.audience')}</label>
                <input
                  id="ad-target"
                  dir="auto"
                  name="audience"
                  placeholder={t('studio.audienceHint')}
                  maxLength={180}
                  value={brief.audience}
                  onChange={(event) => edit('audience', event.target.value)}
                />
              </div>
            </div>
            <div className="module-heading brief-settings">
              <SectionIcon color="blue">
                <SlidersHorizontal size={19} />
              </SectionIcon>
              <div>
                <h2>{t('studio.settings')}</h2>
                <p>{t('studio.settingsDesc')}</p>
              </div>
            </div>
            <div className="field-grid">
              <div className="field field-wide">
                <label htmlFor="ad-objective">{t('studio.objective')}</label>
                <SelectFrame>
                  <select
                    id="ad-objective"
                    name="objective"
                    value={brief.objective}
                    onChange={(event) => edit('objective', event.target.value as Brief['objective'])}
                  >
                    {objectiveIds.map((id) => (
                      <option key={id} value={id}>
                        {t(`obj.${id}`)}
                      </option>
                    ))}
                  </select>
                </SelectFrame>
              </div>
              <fieldset className="field field-wide">
                <legend>{t('studio.platform')}</legend>
                <div className="platform-options">
                  {platforms.map(({ id, label }) => {
                    const Icon = platformIcons[id];
                    return (
                      <label className="choice-chip" key={id}>
                        <input
                          className="sr-only"
                          name="platform"
                          value={id}
                          type="radio"
                          checked={brief.platform === id}
                          onChange={() => edit('platform', id as Platform)}
                        />
                        <Icon size={15} aria-hidden="true" />
                        <bdi>{label}</bdi>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              <div className="field">
                <label htmlFor="ad-language">{t('studio.language')}</label>
                <SelectFrame>
                  <select
                    id="ad-language"
                    name="language"
                    value={brief.language}
                    onChange={(event) => edit('language', event.target.value as Brief['language'])}
                  >
                    {locales.map(({ id, label }) => (
                      <option key={id} lang={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </SelectFrame>
              </div>
              <div className="field">
                <label htmlFor="ad-tone">{t('studio.tone')}</label>
                <SelectFrame>
                  <select
                    id="ad-tone"
                    name="tone"
                    value={brief.tone}
                    onChange={(event) => edit('tone', event.target.value as Brief['tone'])}
                  >
                    {toneIds.map((id) => (
                      <option key={id} value={id}>
                        {t(`tone.${id}`)}
                      </option>
                    ))}
                  </select>
                </SelectFrame>
              </div>
            </div>
          </fieldset>
          <div className="brief-footer">
            <p className="field-hint">
              <CircleHelp size={15} aria-hidden="true" />
              {t('studio.facts')}
            </p>
            <div className="brief-actions">
              <Action type="submit" disabled={disabledGenerate}>
                {busy === 'generate' ? (
                  <LoaderCircle size={17} className="spin" aria-hidden="true" />
                ) : canGenerate ? (
                  <Sparkles size={17} aria-hidden="true" />
                ) : (
                  <CircleCheck size={17} aria-hidden="true" />
                )}
                {t(
                  busy === 'generate'
                    ? 'studio.generating'
                    : canGenerate
                      ? 'studio.generate'
                      : 'studio.verify',
                )}
              </Action>
              {!canGenerate && (
                <Action disabled aria-describedby="studio-status">
                  <Sparkles size={16} aria-hidden="true" />
                  {t('studio.generate')}
                </Action>
              )}
            </div>
            <div role="status" aria-live="polite" className="feedback-slot">
              {feedback && (
                <p className={feedback.startsWith('error.') ? 'form-error' : 'form-success'}>{t(feedback)}</p>
              )}
              {!feedback && exhausted && <p className="form-error">{t('error.quota')}</p>}
            </div>
            <div className="draft-strip">
              <span>{t('studio.draft')}</span>
              <button type="button" className="text-link" disabled={!!busy} onClick={resetDraft}>
                {t('studio.draftClear')}
              </button>
            </div>
          </div>
        </form>
        <section
          className="panel output-card"
          aria-labelledby="output-title"
          ref={resultRef}
          tabIndex={-1}
          aria-busy={busy === 'generate'}
        >
          <div className="module-heading">
            <SectionIcon>
              <Sparkles size={20} />
            </SectionIcon>
            <div>
              <h2 id="output-title">{t('studio.title')}</h2>
              <p>{t('studio.outputLead')}</p>
            </div>
          </div>
          {disabledNotice}
          {canGenerate && usage && (
            <div className="credit-panel">
              <span id="credit-label">
                {t('studio.credits', { used: number(usage.used), limit: number(usage.limit) })}
              </span>
              <progress
                aria-labelledby="credit-label"
                value={Math.min(usage.used, usage.limit)}
                max={usage.limit}
              />
              <p>{t('studio.creditNote')}</p>
            </div>
          )}
          <fieldset className="variant-control" disabled={!!busy}>
            <legend className="sr-only">{t('studio.style')}</legend>
            {styleIds.map((id) => (
              <label key={id}>
                <input
                  className="sr-only"
                  type="radio"
                  name="preview-style"
                  value={id}
                  checked={id === active}
                  onChange={() => {
                    setActive(id);
                    setOutputFeedback(undefined);
                  }}
                />
                {t(`style.${id}`)}
              </label>
            ))}
          </fieldset>
          <div className={`output-preview${ad ? ' output-filled' : ''}`}>
            {busy === 'generate' ? (
              <div className="generation-loading" role="status">
                <LoaderCircle size={25} className="spin" aria-hidden="true" />
                {t('studio.generating')}
              </div>
            ) : ad && generation ? (
              <AdText ad={ad} language={generation.brief.language} />
            ) : (
              <>
                <EmptyState kind="results" title={t('studio.none')} description={t(`desc.${active}`)} />
                <div className="output-outline">
                  <p>
                    <Megaphone size={15} aria-hidden="true" />
                    {t('studio.structure', { style: t(`style.${active}`) })}
                  </p>
                  <ul>
                    {outputSections.map(({ key, icon: Icon }) => (
                      <li key={key}>
                        <Icon size={14} aria-hidden="true" />
                        {t(key)}
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
          </div>
          {ad && (
            <p className="helper-text review-note">{t(changed ? 'studio.draftChanged' : 'studio.review')}</p>
          )}
          <div className="output-actions" aria-label={t('studio.actions')} role="group">
            <Tool label={t('common.copy')} disabled={!ad || !!busy} run={() => void deliver('copy')}>
              <Copy size={17} />
            </Tool>
            <Tool
              label={t('studio.regenerate')}
              disabled={!ad || disabledGenerate}
              run={() => formRef.current?.requestSubmit()}
            >
              <RefreshCw size={17} />
            </Tool>
            <Tool label={t('common.edit')} disabled={!ad || !!busy} run={() => setEditing(true)}>
              <Pencil size={17} />
            </Tool>
            <Tool label={t('common.share')} disabled={!ad || !!busy} run={() => void deliver('share')}>
              <Share2 size={17} />
            </Tool>
            {ad ? (
              <Action
                className="output-save"
                onClick={() => void save()}
                disabled={!!busy || offline || stored[active]}
              >
                {stored[active] ? (
                  <CircleCheck size={17} aria-hidden="true" />
                ) : (
                  <Save size={17} aria-hidden="true" />
                )}
                {t(stored[active] ? 'common.saved' : busy === 'save' ? 'common.saving' : 'common.save')}
              </Action>
            ) : (
              <Tool label={t('common.save')} disabled run={() => {}}>
                <Save size={17} />
              </Tool>
            )}
          </div>
          <div className="feedback-slot" role="status">
            {outputFeedback && (
              <p
                className={
                  outputFeedback.startsWith('error.') || outputFeedback === 'common.copyFail'
                    ? 'form-error'
                    : 'form-success'
                }
              >
                {t(outputFeedback)}
              </p>
            )}
          </div>
        </section>
      </div>
      {editing && ad && generation && (
        <EditAd
          ad={ad}
          language={generation.brief.language}
          onClose={() => setEditing(false)}
          onApply={(value) => {
            setGeneration({ ...generation, variants: { ...generation.variants, [active]: value } });
            setStored((last) => ({ ...last, [active]: false }));
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}
function Tool({
  label,
  disabled,
  run,
  children,
}: {
  label: string;
  disabled: boolean;
  run: () => void;
  children: ReactNode;
}) {
  return (
    <button
      className="icon-button"
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={run}
    >
      <span aria-hidden="true">{children}</span>
    </button>
  );
}
function EditAd({
  ad,
  language,
  onClose,
  onApply,
}: {
  ad: AdContent;
  language: Brief['language'];
  onClose: () => void;
  onApply: (value: AdContent) => void;
}) {
  const { t } = useLocale();
  const [invalid, setInvalid] = useState(false);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = adContentSchema.safeParse({
      ...fields,
      hashtags: String(fields.hashtags ?? '')
        .split(/[\s,]+/)
        .filter(Boolean),
    });
    if (!parsed.success) {
      setInvalid(true);
      return;
    }
    onApply(parsed.data);
  }
  return (
    <Dialog open onClose={onClose} title={t('studio.editTitle')} description={t('studio.editNote')}>
      <form className="product-form" onSubmit={submit}>
        {(
          [
            { id: 'title', label: 'studio.titleField', max: 150 },
            { id: 'intro', label: 'studio.intro', max: 350 },
            { id: 'body', label: 'studio.body', max: 1200 },
            { id: 'cta', label: 'studio.cta', max: 250 },
          ] as const
        ).map(({ id, label, max }) => (
          <div className="field" key={id}>
            <label htmlFor={`edit-${id}`}>{t(label)}</label>
            <textarea
              rows={id === 'body' ? 4 : 2}
              id={`edit-${id}`}
              name={id}
              dir={direction(language)}
              defaultValue={ad[id]}
              maxLength={max}
              required
            />
          </div>
        ))}
        <div className="field">
          <label htmlFor="edit-tags">{t('studio.tags')}</label>
          <input
            id="edit-tags"
            dir="auto"
            name="hashtags"
            maxLength={351}
            defaultValue={ad.hashtags.map((tag) => `#${tag}`).join(' ')}
            aria-describedby="tag-hint"
          />
          <small id="tag-hint" className="helper-text">
            {t('studio.tagsHint')}
          </small>
        </div>
        {invalid && (
          <p className="form-error" role="alert">
            {t('error.invalid')}
          </p>
        )}
        <div className="dialog-actions">
          <Action tone="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Action>
          <Action type="submit">{t('studio.apply')}</Action>
        </div>
      </form>
    </Dialog>
  );
}
