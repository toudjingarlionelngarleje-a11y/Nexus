import { notFound } from 'next/navigation';
import { LockKeyhole, ShieldCheck } from 'lucide-react';
import { OwnerConsole } from '@/components/owner-console';
import { ActionLink, PageHeading, SectionIcon } from '@/components/ui';
import { translator } from '@/lib/i18n';
import { vaultKeys } from '@/lib/server/contact-crypto';
import { getLocale } from '@/lib/server/locale';
import { ownerGate } from '@/lib/server/owner';
import { getWorkspace } from '@/lib/server/workspace';

export async function generateMetadata() {
  return { title: translator(await getLocale())('owner.title'), robots: { index: false, follow: false } };
}
export default async function OwnerPage() {
  const { db } = await getWorkspace();
  if (!db) notFound();
  const [gate, locale] = await Promise.all([ownerGate(db), getLocale()]);
  if (gate.state === 'none') notFound();
  const t = translator(locale);
  return (
    <div className="page-stack">
      <PageHeading title={t('owner.title')} eyebrow={t('security.label')} description={t('owner.lead')} />
      {gate.state === 'active' ? (
        <OwnerConsole
          expiresIn={gate.expiresIn}
          vaultReady={vaultKeys(process.env.VENDIAI_CLIENT_VAULT_KEYS) !== null}
        />
      ) : (
        <section className="panel owner-card" aria-labelledby="owner-lock">
          <div className="module-heading">
            <SectionIcon>
              <LockKeyhole size={20} />
            </SectionIcon>
            <div>
              <h2 id="owner-lock">{t('owner.locked')}</h2>
              <p>{t('owner.stepLead')}</p>
            </div>
          </div>
          <div className="row-actions">
            <ActionLink href="/securite" prefetch={false}>
              <ShieldCheck size={16} aria-hidden="true" />
              {t('owner.step')}
            </ActionLink>
          </div>
        </section>
      )}
    </div>
  );
}
