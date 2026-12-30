import { redirect } from 'next/navigation';
import { AccountAccess } from '@/components/account-access';
import { translator } from '@/lib/i18n';
import { supabaseConfig } from '@/lib/server/env';
import { getLocale } from '@/lib/server/locale';
import { verifiedAccount } from '@/lib/server/supabase';
export async function generateMetadata() {
  return { title: translator(await getLocale())('auth.login') };
}
export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; notice?: string }>;
}) {
  const config = supabaseConfig();
  const [params, account] = await Promise.all([searchParams, config ? verifiedAccount() : null]);
  const recovery = !!account && params.mode === 'recovery';
  if (account && !recovery) redirect('/');
  return (
    <AccountAccess
      key={recovery ? 'recovery' : 'entry'}
      enabled={!!config}
      google={!!config?.google}
      phoneEnabled={!!config?.phone}
      recovery={recovery}
      callbackError={params.notice === 'callback' || (params.mode === 'recovery' && !account)}
    />
  );
}
