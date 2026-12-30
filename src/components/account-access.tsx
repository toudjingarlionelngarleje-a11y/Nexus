'use client';

import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { mutate } from '@/lib/client';
import { authInput, PASSWORD_MIN } from '@/lib/domain';
import type { Message } from '@/lib/i18n';
import { Brand } from './brand';
import { LocaleControl, useLocale } from './locale';
import { useOffline } from './pwa';
import { Action, ActionLink, Notice } from './ui';

type Mode = 'login' | 'register' | 'reset' | 'phone' | 'verify' | 'recovery';
const copy = {
  login: ['auth.login', 'auth.loginLead', 'auth.signIn'],
  register: ['auth.new', 'auth.newLead', 'auth.new'],
  reset: ['auth.reset', 'auth.resetLead', 'auth.sendLink'],
  phone: ['auth.phoneTitle', 'auth.phoneLead', 'auth.sendCode'],
  verify: ['auth.verify', 'auth.verifyLead', 'auth.verifyButton'],
  recovery: ['auth.recovery', 'auth.recoveryLead', 'common.save'],
} as const;
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.1v5h6.7c3.9-3.6 6-8.7 6-14.8Z"
      />
      <path
        fill="#34A853"
        d="M24 44c5.5 0 10.2-1.8 13.6-4.8l-6.7-5A12.4 12.4 0 0 1 12.6 28H5.7v5.2A20.4 20.4 0 0 0 24 44Z"
      />
      <path fill="#FBBC05" d="M12.6 28a12.1 12.1 0 0 1 0-8v-5.2H5.7a20.5 20.5 0 0 0 0 18.4l6.9-5.2Z" />
      <path
        fill="#EA4335"
        d="M24 12c3 0 5.7 1 7.8 3l5.8-5.7A20 20 0 0 0 5.7 14.8l6.9 5.2A12 12 0 0 1 24 12Z"
      />
    </svg>
  );
}
export function AccountAccess({
  enabled,
  google,
  phoneEnabled,
  recovery,
  callbackError,
}: {
  enabled: boolean;
  google: boolean;
  phoneEnabled: boolean;
  recovery: boolean;
  callbackError: boolean;
}) {
  const { t } = useLocale();
  const offline = useOffline();
  const [mode, setMode] = useState<Mode>(recovery ? 'recovery' : 'login');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | undefined>(
    callbackError ? 'auth.callbackError' : undefined,
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const [title, desc, cta] = copy[mode];
  const isEmailAuth = mode === 'login' || mode === 'register';
  const completed = message === 'auth.recoverySuccess';
  function view(next: Mode) {
    if (next === mode || busy) return;
    setMode(next);
    setMessage(undefined);
    requestAnimationFrame(() => heading.current?.focus());
  }
  async function send(raw: unknown) {
    if (!enabled || busy || offline) return;
    const data = authInput.safeParse(raw);
    if (!data.success) {
      setMessage('error.invalid');
      return;
    }
    setBusy(true);
    setMessage(undefined);
    const response = await mutate<{ result: string; url?: string }>('/api/auth', 'POST', data.data);
    if (!response.ok) {
      setMessage(`error.${response.code}`);
      setBusy(false);
      return;
    }
    switch (response.data.result) {
      case 'signedIn':
        window.location.replace('/');
        return;
      case 'redirect':
        if (response.data.url) {
          window.location.assign(response.data.url);
          return;
        }
        break;
      case 'mail':
        setMessage('auth.mailSent');
        break;
      case 'verify':
        setMode('verify');
        requestAnimationFrame(() => heading.current?.focus());
        break;
      case 'changed':
        setMessage('auth.recoverySuccess');
        break;
    }
    setBusy(false);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload = Object.fromEntries(new FormData(event.currentTarget));
    if (mode === 'verify') payload.phone = phone;
    void send({ kind: mode === 'recovery' ? 'updatePassword' : mode, ...payload });
  }
  return (
    <main className="auth-layout" aria-labelledby="auth-title">
      <aside className="auth-aside" aria-label="VendiAI">
        <Brand inverse />
        <div className="auth-art">
          <Image src="/assets/vendiai-hero.webp" alt="" width={1264} height={848} unoptimized />
        </div>
        <div className="auth-aside-copy">
          <span className="hero-badge auth-badge">
            <Sparkles size={14} aria-hidden="true" />
            {t('studio.label')}
          </span>
          <p className="auth-slogan" lang="en" dir="ltr">
            Your Business.
            <br />
            Your Voice.
            <br />
            <span>Your Growth.</span>
          </p>
          <p>{t('auth.sloganLead')}</p>
        </div>
      </aside>
      <div className="auth-main">
        <header className="auth-topbar">
          {!enabled || recovery ? (
            <Link className="text-link" href="/">
              <ArrowLeft size={17} className="directional" aria-hidden="true" />
              {t('auth.workBack')}
            </Link>
          ) : (
            <div className="auth-mobile-brand">
              <Brand />
            </div>
          )}
          <div className="row-actions">
            {!enabled && <span className="state-tag">{t('nav.preview')}</span>}
            <LocaleControl />
          </div>
        </header>
        <div className="auth-content">
          {isEmailAuth ? (
            <div className="auth-switch" role="group" aria-label={t('auth.mode')}>
              <button
                type="button"
                aria-pressed={mode === 'login'}
                disabled={busy}
                onClick={() => view('login')}
              >
                {t('auth.login')}
              </button>
              <button
                type="button"
                aria-pressed={mode === 'register'}
                disabled={busy}
                onClick={() => view('register')}
              >
                {t('auth.register')}
              </button>
            </div>
          ) : (
            mode !== 'recovery' && (
              <button
                type="button"
                className="text-link auth-back"
                disabled={busy}
                onClick={() => view(mode === 'verify' ? 'phone' : 'login')}
              >
                <ArrowLeft size={15} className="directional" aria-hidden="true" />
                {t(mode === 'verify' ? 'auth.phoneBack' : 'auth.signInBack')}
              </button>
            )
          )}
          <h1 id="auth-title" tabIndex={-1} ref={heading}>
            {t(title)}
          </h1>
          <p className="auth-description">{t(desc)}</p>
          {!enabled && (
            <Notice id="auth-status">
              <strong>{t('auth.unavailable')}</strong> {t('auth.unavailableDesc')}
            </Notice>
          )}
          {offline && <Notice>{t('common.offline')}</Notice>}
          <div className="feedback-slot" role="status">
            {message && (
              <p
                className={
                  message.startsWith('error.') || message === 'auth.callbackError'
                    ? 'form-error'
                    : 'form-success'
                }
              >
                {t(message)}
              </p>
            )}
          </div>
          {!completed && (
            <form className="auth-form" key={mode} onSubmit={submit} aria-busy={busy}>
              <fieldset
                disabled={!enabled || busy || offline}
                aria-describedby={enabled ? undefined : 'auth-status'}
              >
                <legend className="sr-only">{t(title)}</legend>
                {mode === 'register' && (
                  <div className="field">
                    <label htmlFor="access-name">{t('auth.fullName')}</label>
                    <input
                      id="access-name"
                      name="display_name"
                      dir="auto"
                      autoComplete="name"
                      required
                      maxLength={80}
                      placeholder={t('settings.displayHint')}
                    />
                  </div>
                )}
                {(isEmailAuth || mode === 'reset') && (
                  <div className="field">
                    <label htmlFor="access-email">{t('auth.email')}</label>
                    <input
                      id="access-email"
                      name="email"
                      type="email"
                      dir="ltr"
                      autoComplete="email"
                      maxLength={254}
                      required
                      placeholder="name@example.com"
                    />
                  </div>
                )}
                {(isEmailAuth || mode === 'recovery') && (
                  <div className="field">
                    <label htmlFor="access-password">{t('auth.password')}</label>
                    <input
                      id="access-password"
                      name="password"
                      type="password"
                      dir="ltr"
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      required
                      maxLength={mode === 'login' ? 128 : 72}
                      minLength={mode === 'login' ? 1 : PASSWORD_MIN}
                      aria-describedby={mode === 'login' ? undefined : 'password-hint'}
                    />
                    {mode !== 'login' && (
                      <small id="password-hint" className="helper-text">
                        {t('auth.policy')}
                      </small>
                    )}
                  </div>
                )}
                {mode === 'phone' && (
                  <div className="field">
                    <label htmlFor="access-phone">{t('auth.phone')}</label>
                    <input
                      id="access-phone"
                      name="phone"
                      type="tel"
                      dir="ltr"
                      autoComplete="tel"
                      required
                      maxLength={16}
                      value={phone}
                      onChange={(event) => setPhone(event.target.value)}
                      placeholder="+235"
                    />
                  </div>
                )}
                {mode === 'verify' && (
                  <div className="field">
                    <label htmlFor="access-code">{t('auth.code')}</label>
                    <input
                      id="access-code"
                      name="code"
                      dir="ltr"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      minLength={6}
                      maxLength={6}
                      required
                    />
                  </div>
                )}
                <Action type="submit" disabled={!enabled || busy || offline}>
                  {busy ? (
                    <LoaderCircle size={16} className="spin" aria-hidden="true" />
                  ) : (
                    <LockKeyhole size={16} aria-hidden="true" />
                  )}
                  {t(busy ? 'common.loading' : cta)}
                </Action>
              </fieldset>
            </form>
          )}
          {completed && (
            <ActionLink href="/">
              {t('auth.workBack')} <ArrowRight size={17} className="directional" aria-hidden="true" />
            </ActionLink>
          )}
          {isEmailAuth && (!enabled || google || phoneEnabled) && (
            <div className="auth-alternatives">
              <p className="auth-divider">{t('auth.alternatives')}</p>
              {(!enabled || google) && (
                <Action
                  tone="secondary"
                  disabled={!enabled || busy || offline}
                  onClick={() => void send({ kind: 'google' })}
                >
                  <GoogleMark />
                  {t('auth.google')}
                </Action>
              )}
              {(!enabled || phoneEnabled) && (
                <Action tone="secondary" disabled={busy} onClick={() => view('phone')}>
                  <Smartphone size={17} aria-hidden="true" />
                  {t(enabled ? 'auth.phoneTitle' : 'auth.phoneView')}
                </Action>
              )}
            </div>
          )}
          {mode === 'login' && (
            <button
              type="button"
              className="text-link auth-extra"
              disabled={busy}
              onClick={() => view('reset')}
            >
              <KeyRound size={15} aria-hidden="true" />
              {t('auth.resetLink')}
            </button>
          )}
          {mode === 'phone' && !enabled && (
            <button type="button" className="text-link auth-extra" onClick={() => view('verify')}>
              {t('auth.verifyView')} <ArrowRight size={15} className="directional" aria-hidden="true" />
            </button>
          )}
        </div>
        <footer className="auth-footer">
          VendiAI <span aria-hidden="true">·</span>{' '}
          <span lang="en" dir="ltr">
            Your Business. Your Voice. Your Growth.
          </span>
        </footer>
      </div>
    </main>
  );
}
