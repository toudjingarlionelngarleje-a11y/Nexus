import { Settings } from '@/components/settings';
import { translator } from '@/lib/i18n';
import { getLocale } from '@/lib/server/locale';
import { ownerGate } from '@/lib/server/owner';
import { getWorkspace } from '@/lib/server/workspace';
export async function generateMetadata() {
  return { title: translator(await getLocale())('nav.settings') };
}
export default async function SettingsPage() {
  const { user, profile, ready, db } = await getWorkspace();
  const owner = db ? (await ownerGate(db)).state !== 'none' : false;
  return (
    <Settings
      key={user?.id ?? 'preview'}
      ready={ready}
      owner={owner}
      profile={
        user
          ? {
              id: user.id,
              name: profile?.display_name ?? '',
              email: user.email ?? '',
              phone: user.phone ?? '',
            }
          : null
      }
    />
  );
}
