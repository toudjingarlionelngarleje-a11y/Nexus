'use client';
import { Download, Globe2, KeyRound, LockKeyhole, LogIn, LogOut, ShieldCheck, UserRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { locales } from '@/lib/catalog';
import { mutate, discardDraft } from '@/lib/client';
import { profileInput } from '@/lib/domain';
import type { Message } from '@/lib/i18n';
import { LocaleControl, useLocale } from './locale';
import { InstallControl, useOffline } from './pwa';
import { Action, ActionLink, Notice, PageHeading, SectionIcon } from './ui';

type ProfileForm = { id: string; name: string; email: string; phone: string } | null;
export function Settings({
  profile,
  ready,
  owner = false,
}: {
  profile: ProfileForm;
  ready: boolean;
  owner?: boolean;
}) {
  const { t, locale } = useLocale();
  const router = useRouter();
  const offline = useOffline();
  const [name, setName] = useState(profile?.name ?? '');
  const [busy, setBusy] = useState<'save' | 'logout' | 'logoutAll' | null>(null);
  const [message, setMessage] = useState<Message>();
  const [sessionError, setSessionError] = useState<Message>();
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || !ready || busy || offline) return;
    const payload = profileInput.safeParse({ display_name: name });
    if (!payload.success) {
      setMessage('error.invalid');
      return;
    }
    setBusy('save');
    setMessage(undefined);
    const response = await mutate<{ display_name: string }>('/api/profile', 'PATCH', payload.data);
    setBusy(null);
    if (!response.ok) {
      setMessage(`error.${response.code}`);
      return;
    }
    setName(response.data.display_name);
    setMessage('common.saved');
    router.refresh();
  }
  async function logout(all = false) {
    if (!profile || busy || offline || (all && !window.confirm(t('settings.logoutAllConfirm')))) return;
    const operation = all ? 'logoutAll' : 'logout';
    setBusy(operation);
    setSessionError(undefined);
    const response = await mutate('/api/auth', 'POST', { kind: operation });
    if (!response.ok) {
      setSessionError(`error.${response.code}`);
      setBusy(null);
      return;
    }
    discardDraft(profile.id);
    // Discard the router's in-memory private pages after a successful sign-out.
    window.location.replace('/connexion');
  }
  return (
    <div className="page-stack">
      <PageHeading eyebrow={t('settings.label')} title={t('nav.settings')} description={t('settings.lead')} />
      <div className="settings-grid">
        <section className="panel settings-card" aria-labelledby="profile-title">
          <div className="module-heading">
            <SectionIcon>
              <UserRound size={20} />
            </SectionIcon>
            <div>
              <h2 id="profile-title">{t('settings.profile')}</h2>
              <p>{t('settings.profileDesc')}</p>
            </div>
          </div>
          <form onSubmit={save} aria-busy={busy === 'save'}>
            <div className="field-grid">
              <div className="field field-wide">
                <label htmlFor="profile-name">{t('settings.display')}</label>
                <input
                  id="profile-name"
                  dir="auto"
                  maxLength={80}
                  required
                  disabled={!profile || !ready}
                  placeholder={t('settings.displayHint')}
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setMessage(undefined);
                  }}
                />
              </div>
              <div className="field field-wide">
                <label htmlFor="profile-email">{t('auth.email')}</label>
                <input
                  id="profile-email"
                  dir="ltr"
                  type="email"
                  readOnly
                  value={profile?.email ?? ''}
                  placeholder={t('settings.missing')}
                />
              </div>
              <div className="field field-wide">
                <label htmlFor="profile-phone">{t('auth.phone')}</label>
                <input
                  id="profile-phone"
                  dir="ltr"
                  type="tel"
                  readOnly
                  value={profile?.phone ?? ''}
                  placeholder={t('settings.missing')}
                />
              </div>
            </div>
            {!profile && <Notice>{t('settings.preview')}</Notice>}
            {profile && !ready && <Notice>{t('error.database')}</Notice>}
            <div className="settings-actions">
              {profile ? (
                <Action type="submit" disabled={!!busy || !ready || offline}>
                  {t(busy === 'save' ? 'common.saving' : 'common.save')}
                </Action>
              ) : (
                <ActionLink href="/connexion" tone="secondary">
                  <LogIn size={17} aria-hidden="true" />
                  {t('auth.login')}
                </ActionLink>
              )}
            </div>
            <div className="feedback-slot" role="status">
              {message && (
                <p className={message.startsWith('error.') ? 'form-error' : 'form-success'}>{t(message)}</p>
              )}
            </div>
          </form>
        </section>
        <div className="settings-column">
          <section className="panel settings-card" aria-labelledby="language-title">
            <div className="module-heading">
              <SectionIcon color="blue">
                <Globe2 size={20} />
              </SectionIcon>
              <div>
                <h2 id="language-title">{t('lang.interface')}</h2>
                <p>{t('settings.langDesc')}</p>
              </div>
              <div className="module-end">
                <LocaleControl />
              </div>
            </div>
            <ul className="language-list">
              {locales.map(({ id, direction, label }) => (
                <li key={id}>
                  <bdi lang={id} dir={direction}>
                    {label}
                  </bdi>
                  {id === locale && <span className="state-tag">{t('lang.current')}</span>}
                </li>
              ))}
            </ul>
          </section>
          <section className="panel settings-card" aria-labelledby="session-title">
            <div className="module-heading">
              <SectionIcon>
                <LockKeyhole size={19} />
              </SectionIcon>
              <div>
                <h2 id="session-title">{t('settings.session')}</h2>
                <p>{t('settings.sessionDesc')}</p>
              </div>
            </div>
            <div className="row-actions">
              {profile && (
                <ActionLink tone="secondary" href="/connexion?mode=recovery">
                  <KeyRound size={16} aria-hidden="true" />
                  {t('settings.changePassword')}
                </ActionLink>
              )}
              <Action tone="secondary" disabled={!profile || !!busy || offline} onClick={() => logout()}>
                <LogOut size={17} aria-hidden="true" />
                {t(busy === 'logout' ? 'common.loading' : 'settings.logout')}
              </Action>
              {profile && (
                <Action tone="secondary" disabled={!!busy || offline} onClick={() => logout(true)}>
                  {t(busy === 'logoutAll' ? 'common.loading' : 'settings.logoutAll')}
                </Action>
              )}
            </div>
            {profile && (
              <div className="row-actions">
                <ActionLink href="/securite" prefetch={false} tone="secondary">
                  <ShieldCheck size={16} aria-hidden="true" />
                  {t('security.title')}
                </ActionLink>
                {owner && (
                  <ActionLink href="/proprietaire" prefetch={false} tone="secondary">
                    {t('owner.title')}
                  </ActionLink>
                )}
              </div>
            )}
            <div className="feedback-slot" role="status">
              {sessionError && <p className="form-error">{t(sessionError)}</p>}
            </div>
          </section>
          <section className="panel settings-card" aria-labelledby="install-title">
            <div className="module-heading">
              <SectionIcon color="green">
                <Download size={20} />
              </SectionIcon>
              <div>
                <h2 id="install-title">{t('settings.install')}</h2>
                <p>{t('settings.installDesc')}</p>
              </div>
            </div>
            <InstallControl />
          </section>
        </div>
      </div>
    </div>
  );
}
