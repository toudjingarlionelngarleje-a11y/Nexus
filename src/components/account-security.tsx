'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { KeyRound, ShieldCheck, Smartphone } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { mutate } from '@/lib/client';
import type { Message } from '@/lib/i18n';
import type { MfaEnrollment } from '@/lib/owner';
import { useLocale } from './locale';
import { Action, ActionLink, Notice, PageHeading, SectionIcon } from './ui';

export function AccountSecurity({
  accountId,
  canSetup,
  factorId,
  owner,
  ownerActive,
}: {
  accountId: string;
  canSetup: boolean;
  factorId: string | null;
  owner: boolean;
  ownerActive: boolean;
}) {
  const { t } = useLocale();
  const router = useRouter();
  const [enrollment, setEnrollment] = useState<MfaEnrollment | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [message, setMessage] = useState<Message>();
  const activeFactor = enrollment?.factorId ?? factorId;
  useEffect(() => {
    if (!enrollment) return;
    // The TOTP seed and code are transient; never put them in storage or the URL.
    const clear = () => {
      setEnrollment(null);
      setCode('');
    };
    const timer = window.setTimeout(clear, 180_000);
    window.addEventListener('pagehide', clear);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', clear);
    };
  }, [enrollment]);
  async function enroll() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setMessage(undefined);
    const result = await mutate<MfaEnrollment>('/api/securite', 'POST', { kind: 'enroll' });
    submitting.current = false;
    setBusy(false);
    if (!result.ok) setMessage(`error.${result.code}`);
    else setEnrollment(result.data);
  }
  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeFactor || submitting.current || !/^\d{6}$/.test(code)) return;
    submitting.current = true;
    setBusy(true);
    setMessage(undefined);
    const result = await mutate<{ verified: true; ownerActive: boolean }>('/api/securite', 'POST', {
      kind: 'verify',
      factorId: activeFactor,
      code,
    });
    setCode('');
    submitting.current = false;
    setBusy(false);
    if (!result.ok) {
      setMessage(`error.${result.code}`);
      return;
    }
    setEnrollment(null);
    if (result.data.ownerActive) window.location.assign('/proprietaire');
    else {
      setMessage(owner ? 'security.passwordSession' : 'security.verified');
      router.refresh();
    }
  }
  return (
    <div className="page-stack">
      <PageHeading
        eyebrow={t('security.label')}
        title={t('security.title')}
        description={t('security.lead')}
      />
      <section className="panel owner-card" aria-labelledby="totp-title">
        <div className="module-heading">
          <SectionIcon>
            <Smartphone size={20} />
          </SectionIcon>
          <div>
            <h2 id="totp-title">{t('security.totp')}</h2>
            <p>{t(factorId ? 'security.enrolled' : 'security.totpLead')}</p>
          </div>
        </div>
        {owner && <Notice>{t('owner.stepLead')}</Notice>}
        {canSetup && !enrollment && (
          <Action disabled={busy} onClick={enroll}>
            {t('security.enroll')}
          </Action>
        )}
        {!canSetup && !activeFactor && <Notice>{t('security.unavailable')}</Notice>}
        {enrollment && (
          <div className="security-enrollment">
            <p>{t(enrollment.qr ? 'security.scan' : 'security.noQr')}</p>
            {enrollment.qr /* eslint-disable-next-line @next/next/no-img-element */ && (
              <img src={enrollment.qr} width="224" height="224" alt={t('security.qr')} draggable="false" />
            )}
            <details>
              <summary>{t('security.manual')}</summary>
              <p>{t('security.manualLead')}</p>
              <code dir="ltr">{enrollment.secret}</code>
            </details>
          </div>
        )}
        {activeFactor && (
          <form className="owner-form" onSubmit={verify} aria-busy={busy}>
            <div className="field">
              <label htmlFor="totp-code">{t('security.code')}</label>
              <input
                id="totp-code"
                dir="ltr"
                autoComplete="one-time-code"
                inputMode="numeric"
                required
                pattern="[0-9]{6}"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
              />
            </div>
            <div className="row-actions">
              <Action type="submit" disabled={busy || code.length !== 6}>
                {t('security.verify')}
              </Action>
              {enrollment && (
                <Action
                  tone="quiet"
                  disabled={busy}
                  onClick={() => {
                    setEnrollment(null);
                    setCode('');
                  }}
                >
                  {t('common.cancel')}
                </Action>
              )}
            </div>
          </form>
        )}
        {ownerActive && (
          <ActionLink href="/proprietaire" prefetch={false} tone="secondary">
            <ShieldCheck size={16} aria-hidden="true" />
            {t('owner.title')}
          </ActionLink>
        )}
        <div role="status">
          {message && (
            <p className={message.startsWith('error.') ? 'form-error' : 'form-success'}>{t(message)}</p>
          )}
        </div>
      </section>
      <section className="panel owner-card" aria-labelledby="account-id-heading">
        <div className="module-heading">
          <SectionIcon color="blue">
            <KeyRound size={19} />
          </SectionIcon>
          <div>
            <h2 id="account-id-heading">{t('security.account')}</h2>
            <p>{t('security.accountLead')}</p>
          </div>
        </div>
        <details>
          <summary>{t('security.showId')}</summary>
          <code dir="ltr">{accountId}</code>
        </details>
      </section>
    </div>
  );
}
