'use client';

import {
  ArrowLeft,
  ArrowRight,
  Copy,
  ImagePlus,
  Package,
  Pencil,
  Plus,
  Search,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type ChangeEvent, type FormEvent } from 'react';
import { IMAGE_BYTES, imageTypes, PAGE_SIZE, platformName, platforms, type Platform } from '@/lib/catalog';
import { deliverText, mutate } from '@/lib/client';
import { productInput, type AdRecord, type Product } from '@/lib/domain';
import type { Message } from '@/lib/i18n';
import type { ListFilter, Listing } from '@/lib/server/workspace';
import { AdText } from './ad-text';
import { Dialog } from './dialog';
import { EmptyState } from './empty-state';
import { useLocale } from './locale';
import { useOffline } from './pwa';
import { Action, ActionLink, Notice, PageHeading, SectionIcon, SelectFrame } from './ui';

type Props = (
  | { mode: 'products'; listing: Listing<Product> }
  | { mode: 'history'; listing: Listing<AdRecord>; selected?: AdRecord }
) & { filter: ListFilter; ready: boolean; preview: boolean };
const isProduct = (row: Product | AdRecord): row is Product => 'name' in row;
export function Library(props: Props) {
  const { t, locale } = useLocale();
  const router = useRouter();
  const offline = useOffline();
  const [pending, startTransition] = useTransition();
  const { filter, ready, preview, listing } = props;
  const isCatalog = props.mode === 'products';
  const path = isCatalog ? '/produits' : '/historique';
  const [form, setForm] = useState<{ product?: Product } | null>(null);
  const [opened, setOpened] = useState<AdRecord | null>(
    props.mode === 'history' ? (props.selected ?? null) : null,
  );
  const [remove, setRemove] = useState<Product | AdRecord | null>(null);
  const [working, setWorking] = useState(false);
  const [feedback, setFeedback] = useState<Message>();
  const [dialogFeedback, setDialogFeedback] = useState<Message>();
  const n = new Intl.NumberFormat(locale);
  const pages = Math.max(1, Math.ceil(listing.total / PAGE_SIZE));
  const filtered = Boolean(filter.q || filter.platform);
  const maxed = (!ready && !preview) || offline;
  const searchLabel = t(isCatalog ? 'prod.search' : 'hist.search');
  const fullDate = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  function currentLink(p: number, q = filter.q, platform = filter.platform) {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (platform) params.set('platform', platform);
    if (p > 1) params.set('page', String(p));
    return `${path}${params.size ? '?' + params : ''}`;
  }
  function filters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setFeedback(undefined);
    startTransition(() =>
      router.push(
        currentLink(
          1,
          String(data.get('q') ?? '').trim(),
          String(data.get('platform') ?? '') as Platform | '',
        ),
      ),
    );
  }
  function refresh(afterDelete = false) {
    startTransition(() => {
      if (afterDelete && listing.items.length <= 1 && filter.page > 1)
        router.replace(currentLink(filter.page - 1));
      else router.refresh();
    });
  }
  function selectRemove(row: Product | AdRecord) {
    setDialogFeedback(undefined);
    setOpened(null);
    setRemove(row);
  }
  async function deleteRecord() {
    if (!remove || working || offline) return;
    setWorking(true);
    setDialogFeedback(undefined);
    const result = await mutate(`${isProduct(remove) ? '/api/products' : '/api/ads'}/${remove.id}`, 'DELETE');
    setWorking(false);
    if (!result.ok) {
      setDialogFeedback(`error.${result.code}`);
      return;
    }
    setRemove(null);
    setFeedback('list.removed');
    refresh(true);
  }
  async function deliver(mode: 'copy' | 'share', ad: AdRecord) {
    const message = await deliverText(mode, ad);
    if (message) setDialogFeedback(message);
  }
  return (
    <div className="page-stack">
      <PageHeading
        eyebrow={t(isCatalog ? 'prod.label' : 'hist.label')}
        title={t(isCatalog ? 'nav.products' : 'nav.history')}
        description={t(isCatalog ? 'prod.lead' : 'hist.lead')}
        action={
          isCatalog ? (
            <Action disabled={maxed} onClick={() => setForm({})}>
              <Plus size={18} aria-hidden="true" />
              {t('prod.add')}
            </Action>
          ) : (
            <ActionLink href="/creer">
              <Plus size={18} aria-hidden="true" />
              {t('nav.create')}
            </ActionLink>
          )
        }
      />
      <div className="feedback-slot" role="status">
        {feedback && <p className="form-success">{t(feedback)}</p>}
      </div>
      <section
        className="panel library-panel"
        aria-label={t(isCatalog ? 'prod.label' : 'hist.label')}
        aria-busy={pending}
      >
        <form className="library-toolbar" key={`${filter.q}:${filter.platform}`} onSubmit={filters}>
          <div className="search-field">
            <Search size={17} aria-hidden="true" />
            <input
              name="q"
              type="search"
              dir="auto"
              aria-label={searchLabel}
              placeholder={`${searchLabel}…`}
              defaultValue={filter.q}
              maxLength={100}
            />
          </div>
          {!isCatalog && (
            <div className="filter-select">
              <SelectFrame>
                <select name="platform" aria-label={t('hist.filter')} defaultValue={filter.platform}>
                  <option value="">{t('hist.all')}</option>
                  {platforms.map(({ id, label }) => (
                    <option value={id} key={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </SelectFrame>
            </div>
          )}
          <Action tone="secondary" type="submit" disabled={pending || offline}>
            <Search size={15} aria-hidden="true" />
            {t('common.search')}
          </Action>
          <span className="records-count" role="status">
            {pending ? t('common.loading') : t('list.count', { n: n.format(listing.total) })}
          </span>
        </form>
        {listing.error ? (
          <div className="library-notice">
            <Notice>{t('error.database')}</Notice>
            <Action tone="secondary" onClick={() => refresh()}>
              {t('common.retry')}
            </Action>
          </div>
        ) : listing.items.length ? (
          <div className={isCatalog ? 'catalog-grid' : 'history-list'}>
            {listing.items.map((row) =>
              isProduct(row) ? (
                <article key={row.id} className="record-product">
                  <div className="record-product-head">
                    {row.image_url ? (
                      <img src={row.image_url} alt="" width={60} height={60} loading="lazy" />
                    ) : (
                      <SectionIcon color="blue">
                        <Package size={24} />
                      </SectionIcon>
                    )}
                    <div>
                      <h2 dir="auto">{row.name}</h2>
                      {row.price && (
                        <p className="record-price" dir="auto">
                          {row.price}
                        </p>
                      )}
                    </div>
                  </div>
                  {(row.description || row.features) && (
                    <p className="record-description" dir="auto">
                      {row.description || row.features}
                    </p>
                  )}
                  <div className="record-actions">
                    <Link href={`/creer?produit=${row.id}`} className="text-link">
                      {t('prod.use')} <ArrowRight size={15} className="directional" aria-hidden="true" />
                    </Link>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => setForm({ product: row })}
                      aria-label={`${t('common.edit')} · ${row.name}`}
                      title={t('common.edit')}
                      disabled={maxed}
                    >
                      <Pencil size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="icon-button danger-icon"
                      onClick={() => selectRemove(row)}
                      aria-label={`${t('common.remove')} · ${row.name}`}
                      title={t('common.remove')}
                      disabled={maxed}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </div>
                </article>
              ) : (
                <article key={row.id} className="history-row">
                  <SectionIcon>
                    <Sparkles size={18} />
                  </SectionIcon>
                  <div className="history-copy">
                    <div className="row-actions">
                      <span className="state-tag state-neutral">
                        <bdi>{platformName(row.platform)}</bdi>
                      </span>
                      <span className="helper-text">
                        {t(`style.${row.variant}`)} · {fullDate.format(new Date(row.created_at))}
                      </span>
                    </div>
                    <h2 lang={row.language} dir="auto">
                      {row.title}
                    </h2>
                    <p dir="auto">{row.product_name}</p>
                  </div>
                  <div className="record-actions">
                    <Action
                      tone="secondary"
                      onClick={() => {
                        setDialogFeedback(undefined);
                        setOpened(row);
                      }}
                    >
                      {t('hist.open')} <ArrowRight size={15} className="directional" aria-hidden="true" />
                    </Action>
                    <button
                      type="button"
                      className="icon-button danger-icon"
                      onClick={() => selectRemove(row)}
                      aria-label={`${t('common.remove')} · ${row.title}`}
                      title={t('common.remove')}
                      disabled={maxed}
                    >
                      <Trash2 size={17} aria-hidden="true" />
                    </button>
                  </div>
                </article>
              ),
            )}
          </div>
        ) : filtered || filter.page > 1 ? (
          <EmptyState
            kind={isCatalog ? 'product' : 'ads'}
            title={t('list.empty')}
            description={t('list.emptyDesc')}
          >
            <ActionLink tone="secondary" href={path}>
              {t('list.reset')}
            </ActionLink>
          </EmptyState>
        ) : (
          <EmptyState
            kind={isCatalog ? 'product' : 'ads'}
            title={t(isCatalog ? 'prod.empty' : 'hist.empty')}
            description={t(
              isCatalog
                ? preview
                  ? 'prod.previewDesc'
                  : 'prod.emptyDesc'
                : preview
                  ? 'hist.preview'
                  : 'hist.emptyDesc',
            )}
          >
            {isCatalog ? (
              <Action tone="quiet" disabled={maxed} onClick={() => setForm({})}>
                <Plus size={17} aria-hidden="true" />
                {t('prod.add')}
              </Action>
            ) : (
              <ActionLink tone="quiet" href="/creer">
                <Sparkles size={17} aria-hidden="true" />
                {t('dash.open')}
              </ActionLink>
            )}
          </EmptyState>
        )}
        {pages > 1 && (
          <div className="library-pagination">
            {filter.page > 1 ? (
              <ActionLink tone="secondary" href={currentLink(filter.page - 1)}>
                <ArrowLeft className="directional" size={15} aria-hidden="true" />
                {t('common.previous')}
              </ActionLink>
            ) : (
              <Action disabled tone="secondary">
                {t('common.previous')}
              </Action>
            )}
            <span>{t('common.page', { page: n.format(filter.page), total: n.format(pages) })}</span>
            {filter.page < pages ? (
              <ActionLink tone="secondary" href={currentLink(filter.page + 1)}>
                {t('common.next')} <ArrowRight className="directional" size={15} aria-hidden="true" />
              </ActionLink>
            ) : (
              <Action disabled tone="secondary">
                {t('common.next')}
              </Action>
            )}
          </div>
        )}
      </section>
      {form && (
        <ProductDialog
          product={form.product}
          ready={ready}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            setFeedback('common.saved');
            refresh();
          }}
        />
      )}
      {opened && (
        <Dialog
          open
          onClose={() => setOpened(null)}
          title={t('hist.open')}
          description={`${platformName(opened.platform)} · ${t(`style.${opened.variant}`)}`}
        >
          <div className="output-preview output-filled">
            <AdText ad={opened} language={opened.language} />
          </div>
          <div className="dialog-actions">
            <Action tone="secondary" onClick={() => void deliver('copy', opened)}>
              <Copy size={16} aria-hidden="true" />
              {t('common.copy')}
            </Action>
            <Action tone="secondary" onClick={() => void deliver('share', opened)}>
              <Share2 size={16} aria-hidden="true" />
              {t('common.share')}
            </Action>
            <Action tone="secondary" disabled={maxed} onClick={() => selectRemove(opened)}>
              <Trash2 size={16} aria-hidden="true" />
              {t('common.remove')}
            </Action>
          </div>
          <div className="feedback-slot" role="status">
            {dialogFeedback && (
              <p className={dialogFeedback === 'common.copyFail' ? 'form-error' : 'form-success'}>
                {t(dialogFeedback)}
              </p>
            )}
          </div>
        </Dialog>
      )}
      {remove && (
        <Dialog
          open
          onClose={() => setRemove(null)}
          preventClose={working}
          title={t(isProduct(remove) ? 'prod.removeTitle' : 'hist.removeTitle')}
          description={t(isProduct(remove) ? 'prod.removeDesc' : 'hist.removeDesc')}
        >
          <p className="deletion-item" dir="auto">
            {isProduct(remove) ? remove.name : remove.title}
          </p>
          <div className="feedback-slot" role="status">
            {dialogFeedback && <p className="form-error">{t(dialogFeedback)}</p>}
          </div>
          <div className="dialog-actions">
            <Action tone="secondary" disabled={working} onClick={() => setRemove(null)}>
              {t('common.cancel')}
            </Action>
            <Action
              tone="secondary"
              className="action-danger"
              onClick={() => void deleteRecord()}
              disabled={working || offline}
            >
              <Trash2 size={16} aria-hidden="true" />
              {t(working ? 'common.removing' : 'common.remove')}
            </Action>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function ProductDialog({
  product,
  ready,
  onClose,
  onSaved,
}: {
  product?: Product;
  ready: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useLocale();
  const offline = useOffline();
  const [file, setFile] = useState<File | null>(null);
  const [image, setImage] = useState<string>();
  const [removed, setRemoved] = useState(false);
  const [message, setMessage] = useState<Message>();
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!file) {
      setImage(undefined);
      return;
    }
    const url = URL.createObjectURL(file);
    setImage(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  function choose(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0];
    setMessage(undefined);
    if (!next) return;
    if (!imageTypes.includes(next.type) || next.size > IMAGE_BYTES || !next.size) {
      setMessage('error.image');
      event.target.value = '';
      setFile(null);
      return;
    }
    setFile(next);
    setRemoved(false);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy || offline) return;
    const raw = new FormData(event.currentTarget);
    const fields = productInput.safeParse({
      name: raw.get('name'),
      price: raw.get('price'),
      description: raw.get('description'),
      features: raw.get('features'),
    });
    if (!fields.success) {
      setMessage('error.invalid');
      return;
    }
    const payload = new FormData();
    for (const [key, value] of Object.entries(fields.data)) payload.set(key, value);
    if (file) payload.set('image', file);
    if (removed) payload.set('remove_image', 'true');
    setBusy(true);
    setMessage(undefined);
    const result = await mutate(
      product ? `/api/products/${product.id}` : '/api/products',
      product ? 'PATCH' : 'POST',
      payload,
    );
    setBusy(false);
    if (!result.ok) {
      setMessage(`error.${result.code}`);
      return;
    }
    onSaved();
  }
  const picture = removed ? undefined : (image ?? product?.image_url);
  return (
    <Dialog
      open
      onClose={onClose}
      preventClose={busy}
      title={t(product ? 'prod.edit' : 'prod.add')}
      description={t('prod.formLead')}
    >
      <form className="product-form" onSubmit={submit} aria-busy={busy}>
        <div className="field">
          <label htmlFor="product-name">
            {t('prod.name')} <span aria-hidden="true">*</span>
          </label>
          <input
            id="product-name"
            name="name"
            dir="auto"
            placeholder={t('studio.nameHint')}
            maxLength={120}
            required
            defaultValue={product?.name}
            disabled={busy}
          />
        </div>
        <div className="field">
          <label htmlFor="product-price">{t('studio.price')}</label>
          <input
            id="product-price"
            name="price"
            dir="auto"
            placeholder={t('studio.priceHint')}
            maxLength={48}
            defaultValue={product?.price}
            disabled={busy}
          />
        </div>
        <div className="field">
          <label htmlFor="product-description">{t('studio.description')}</label>
          <textarea
            id="product-description"
            name="description"
            dir="auto"
            placeholder={t('studio.descHint')}
            maxLength={1000}
            rows={3}
            defaultValue={product?.description}
            disabled={busy}
          />
        </div>
        <div className="field">
          <label htmlFor="product-features">{t('studio.features')}</label>
          <textarea
            id="product-features"
            name="features"
            dir="auto"
            placeholder={t('studio.featureHint')}
            maxLength={600}
            rows={2}
            defaultValue={product?.features}
            disabled={busy}
          />
        </div>
        <div className="field">
          <p className="field-label">{t('prod.image')}</p>
          <div className="image-field">
            {picture ? (
              <img src={picture} alt={t('prod.imagePreview')} width={42} height={42} />
            ) : (
              <SectionIcon>
                <ImagePlus size={19} />
              </SectionIcon>
            )}
            <div className="image-field-details">
              <label htmlFor="product-image" className="file-trigger">
                {t('prod.pickImage')}
                <input
                  ref={fileInput}
                  id="product-image"
                  className="sr-only"
                  type="file"
                  accept={imageTypes.join(',')}
                  onChange={choose}
                  aria-describedby="product-image-hint"
                  disabled={busy}
                />
              </label>
              <small id="product-image-hint">{file?.name || t('prod.imageHint')}</small>
            </div>
            {(picture || file) && (
              <button
                type="button"
                className="icon-button image-remove"
                aria-label={t('prod.removeImage')}
                disabled={busy}
                onClick={() => {
                  setFile(null);
                  setRemoved(true);
                  setMessage(undefined);
                  if (fileInput.current) fileInput.current.value = '';
                }}
              >
                <X size={17} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        {!ready && <Notice id="catalog-status">{t('prod.previewNote')}</Notice>}
        {message && (
          <p className="form-error" role="alert">
            {t(message)}
          </p>
        )}
        <div className="dialog-actions">
          <Action tone="secondary" onClick={onClose} disabled={busy}>
            {t('common.close')}
          </Action>
          <Action
            type="submit"
            disabled={!ready || busy || offline}
            aria-describedby={ready ? undefined : 'catalog-status'}
          >
            {t(busy ? 'common.saving' : 'common.save')}
          </Action>
        </div>
      </form>
    </Dialog>
  );
}
