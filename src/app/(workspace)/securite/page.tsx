import { notFound } from 'next/navigation';
import { AccountSecurity } from '@/components/account-security';
import { translator } from '@/lib/i18n';
import { getLocale } from '@/lib/server/locale';
import { ownerGate } from '@/lib/server/owner';
import { getWorkspace } from '@/lib/server/workspace';

export async function generateMetadata() {
  return { title: translator(await getLocale())('security.title'), robots: { index: false, follow: false } };
}
export default async function SecurityPage() {
  const { user, db } = await getWorkspace();
  if (!user || !db) notFound();
  const [gate, factors] = await Promise.all([ownerGate(db), db.auth.mfa.listFactors()]);
  const verified = factors.data?.totp.find((factor) => factor.status === 'verified');
  return (
    <AccountSecurity
      accountId={user.id}
      canSetup={Boolean(
        user.email_confirmed_at &&
        !user.is_anonymous &&
        !factors.error &&
        !factors.data?.all.some((factor) => factor.status === 'verified'),
      )}
      factorId={gate.state !== 'none' ? gate.factorId : (verified?.id ?? null)}
      owner={gate.state !== 'none'}
      ownerActive={gate.state === 'active'}
    />
  );
}
