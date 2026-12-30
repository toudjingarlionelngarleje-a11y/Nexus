'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Activity, ContactRound, EyeOff, LockKeyhole, PanelsTopLeft, ShieldCheck } from 'lucide-react';
import { mutate } from '@/lib/client';
import type { Message } from '@/lib/i18n';
import {
  contactStatuses,
  ownerInput,
  type AuditEntry,
  type Contact,
  type ContactPage,
  type DisplaySettings,
  type OwnerInput,
} from '@/lib/owner';
import { useLocale } from './locale';
import { Action, ActionLink, Notice, SectionIcon, SelectFrame } from './ui';

export function OwnerConsole({ expiresIn, vaultReady }: { expiresIn: number; vaultReady: boolean }) {
  const { t, locale } = useLocale();
  const [contacts, setContacts] = useState<ContactPage | null>(null);
  const [page, setPage] = useState(0);
  const [form, setForm] = useState<Contact | 'new' | null>(null);
  const [display, setDisplay] = useState<DisplaySettings | null>(null);
  const [audit, setAudit] = useState<AuditEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [feedback, setFeedback] = useState<Message>();
  const pending = useRef(false);
  const generation = useRef(0);
  function clear() {
    generation.current++;
    setContacts(null);
    setForm(null);
    setDisplay(null);
    setAudit(null);
    setFeedback(undefined);
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) clear();
    };
    // The server also checks expiry on every operation. End the view slightly early.
    const timeout = window.setTimeout(
      () => {
        clear();
        setLocked(true);
      },
      Math.max(0, expiresIn - 2) * 1000,
    );
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', clear);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', clear);
      generation.current++;
    };
  }, [expiresIn]);
  async function request<T>(input: unknown): Promise<T | null> {
    if (pending.current || locked) return null;
    const payload = ownerInput.safeParse(input);
    if (!payload.success) {
      setFeedback('error.invalid');
      return null;
    }
    pending.current = true;
    setBusy(true);
    setFeedback(undefined);
    const token = generation.current;
    const result = await mutate<T>('/api/proprietaire', 'POST', payload.data);
    pending.current = false;
    setBusy(false);
    if (token !== generation.current || document.hidden) return null;
    if (result.ok) return result.data;
    if (result.code === 'ownerMfa' || result.code === 'noAuth' || result.code === 'notFound') {
      clear();
      if (result.code !== 'notFound' || !['delete', 'update'].includes(payload.data.kind)) setLocked(true);
    }
    setFeedback(`error.${result.code}`);
    return null;
  }
  async function load(index: number) {
    const result = await request<ContactPage>({ kind: 'list', page: index });
    if (result) {
      setContacts(result);
      setPage(index);
      setForm(null);
    }
  }
  async function saveContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;
    const values = new FormData(event.currentTarget);
    const contact = Object.fromEntries(values.entries());
    const result = await request({
      kind: form === 'new' ? 'create' : 'update',
      ...(form === 'new' ? {} : { id: form.id }),
      contact,
    });
    if (result) {
      setContacts(null);
      setForm(null);
      setFeedback('common.saved');
    }
  }
  async function remove(id: string) {
    if (!window.confirm(t('owner.removeConfirm'))) return;
    if (await request({ kind: 'delete', id } satisfies OwnerInput)) {
      setContacts(null);
      setForm(null);
      setFeedback('owner.deleted');
    }
  }
  async function saveDisplay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const next = {
      title: values.get('title'),
      message: values.get('message'),
      published: values.has('published'),
      showGuide: values.has('showGuide'),
    };
    if (await request({ kind: 'publish', display: next })) setFeedback('common.saved');
  }
  const initial = form === 'new' ? null : form;
  return (
    <>
      <div className="panel owner-card owner-strip">
        <div className="module-heading">
          <SectionIcon color={locked ? 'violet' : 'green'}>
            {locked ? <LockKeyhole size={19} /> : <ShieldCheck size={20} />}
          </SectionIcon>
          <div>
            <h2>{t(locked ? 'owner.locked' : 'owner.verified')}</h2>
            <p>{t(locked ? 'owner.stepLead' : 'owner.expiry')}</p>
          </div>
        </div>
        {locked ? (
          <ActionLink href="/securite" prefetch={false}>
            {t('owner.step')}
          </ActionLink>
        ) : (
          <Action tone="secondary" onClick={clear}>
            <EyeOff size={16} aria-hidden="true" />
            {t('owner.hide')}
          </Action>
        )}
      </div>
      {!locked && (
        <>
          <section className="panel owner-card" aria-labelledby="vault-title">
            <div className="module-heading">
              <SectionIcon>
                <ContactRound size={20} />
              </SectionIcon>
              <div>
                <h2 id="vault-title">{t('owner.contacts')}</h2>
                <p>{t('owner.contactsLead')}</p>
              </div>
            </div>
            {!vaultReady && <Notice>{t('error.ownerKey')}</Notice>}
            <div className="row-actions">
              <Action
                tone="secondary"
                onClick={() => load(contacts ? page : 0)}
                disabled={busy || !vaultReady}
              >
                {t(contacts ? 'owner.reload' : 'owner.viewContacts')}
              </Action>
              <Action onClick={() => setForm('new')} disabled={busy || !vaultReady}>
                {t('owner.add')}
              </Action>
            </div>
            {form && (
              <form
                className="owner-form"
                key={initial?.id ?? 'new'}
                aria-busy={busy}
                onSubmit={saveContact}
                autoComplete="off"
              >
                <h3>{t(initial ? 'owner.edit' : 'owner.add')}</h3>
                <div className="field-grid">
                  <div className="field">
                    <label htmlFor="client-name">{t('owner.name')}</label>
                    <input
                      id="client-name"
                      name="name"
                      maxLength={120}
                      defaultValue={initial?.name}
                      required
                      dir="auto"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="client-email">{t('auth.email')}</label>
                    <input
                      id="client-email"
                      name="email"
                      type="email"
                      maxLength={254}
                      defaultValue={initial?.email}
                      required
                      dir="ltr"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="client-phone">{t('owner.phone')}</label>
                    <input
                      id="client-phone"
                      name="phone"
                      type="tel"
                      maxLength={25}
                      defaultValue={initial?.phone}
                      dir="ltr"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="client-status">{t('owner.status')}</label>
                    <SelectFrame>
                      <select id="client-status" name="status" defaultValue={initial?.status ?? 'new'}>
                        {contactStatuses.map((status) => (
                          <option key={status} value={status}>
                            {t(`owner.${status}`)}
                          </option>
                        ))}
                      </select>
                    </SelectFrame>
                  </div>
                </div>
                <div className="row-actions">
                  <Action type="submit" disabled={busy}>
                    {t('common.save')}
                  </Action>
                  <Action tone="quiet" onClick={() => setForm(null)} disabled={busy}>
                    {t('common.cancel')}
                  </Action>
                </div>
              </form>
            )}
            {contacts && (
              <>
                {!contacts.items.length && <Notice>{t('owner.empty')}</Notice>}
                <ul className="owner-records">
                  {contacts.items.map((contact) => (
                    <li key={contact.id}>
                      <div className="owner-record-copy">
                        <strong>
                          <bdi>{contact.name}</bdi>
                        </strong>
                        <span className="state-tag">{t(`owner.${contact.status}`)}</span>
                        <p dir="ltr">
                          {contact.email}
                          {contact.phone ? ` · ${contact.phone}` : ''}
                        </p>
                      </div>
                      <div className="row-actions">
                        <Action tone="secondary" disabled={busy} onClick={() => setForm(contact)}>
                          {t('owner.edit')}
                        </Action>
                        <Action tone="quiet" disabled={busy} onClick={() => remove(contact.id)}>
                          {t('owner.delete')}
                        </Action>
                      </div>
                    </li>
                  ))}
                </ul>
                {(page > 0 || contacts.hasNext) && (
                  <nav className="row-actions" aria-label={t('owner.pagination')}>
                    <Action tone="secondary" disabled={busy || !page} onClick={() => load(page - 1)}>
                      {t('owner.prev')}
                    </Action>
                    <span>{t('owner.page', { page: page + 1 })}</span>
                    <Action
                      tone="secondary"
                      disabled={busy || !contacts.hasNext || page === 499}
                      onClick={() => load(page + 1)}
                    >
                      {t('owner.next')}
                    </Action>
                  </nav>
                )}
              </>
            )}
          </section>
          <section className="panel owner-card" aria-labelledby="owner-display">
            <div className="module-heading">
              <SectionIcon color="blue">
                <PanelsTopLeft size={20} />
              </SectionIcon>
              <div>
                <h2 id="owner-display">{t('owner.display')}</h2>
                <p>{t('owner.displayLead')}</p>
              </div>
            </div>
            {!display ? (
              <Action
                tone="secondary"
                disabled={busy}
                onClick={async () => {
                  const next = await request<DisplaySettings>({ kind: 'display' });
                  if (next) setDisplay(next);
                }}
              >
                {t('owner.editDisplay')}
              </Action>
            ) : (
              <form className="owner-form" onSubmit={saveDisplay} aria-busy={busy}>
                <div className="field">
                  <label htmlFor="dashboard-title">{t('owner.announcementTitle')}</label>
                  <input
                    id="dashboard-title"
                    name="title"
                    defaultValue={display.title}
                    maxLength={80}
                    dir="auto"
                  />
                </div>
                <div className="field">
                  <label htmlFor="dashboard-message">{t('owner.announcementText')}</label>
                  <textarea
                    id="dashboard-message"
                    name="message"
                    defaultValue={display.message}
                    maxLength={480}
                    rows={3}
                    dir="auto"
                  />
                </div>
                <label className="owner-check">
                  <input type="checkbox" name="published" defaultChecked={display.published} />
                  {t('owner.published')}
                </label>
                <label className="owner-check">
                  <input type="checkbox" name="showGuide" defaultChecked={display.showGuide} />
                  {t('owner.showGuide')}
                </label>
                <Action type="submit" disabled={busy}>
                  {t('common.save')}
                </Action>
              </form>
            )}
          </section>
          <section className="panel owner-card" aria-labelledby="owner-audit">
            <div className="module-heading">
              <SectionIcon color="green">
                <Activity size={20} />
              </SectionIcon>
              <div>
                <h2 id="owner-audit">{t('owner.audit')}</h2>
                <p>{t('owner.auditLead')}</p>
              </div>
            </div>
            <Action
              tone="secondary"
              disabled={busy}
              onClick={async () => {
                const items = await request<AuditEntry[]>({ kind: 'audit' });
                if (items) setAudit(items);
              }}
            >
              {t(audit ? 'owner.reload' : 'owner.viewAudit')}
            </Action>
            {audit && (
              <ol className="owner-records">
                {audit.map((entry, index) => (
                  <li key={`${entry.occurred_at}:${index}`}>
                    <strong>{t(`owner.audit.${entry.action}`)}</strong>
                    <time dateTime={entry.occurred_at}>
                      {new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(
                        new Date(entry.occurred_at),
                      )}
                    </time>
                    {entry.record_id && <code dir="ltr">{entry.record_id.slice(0, 8)}</code>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
      <div role="status">{feedback && <Notice>{t(feedback)}</Notice>}</div>
    </>
  );
}
