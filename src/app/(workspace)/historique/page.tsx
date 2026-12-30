import { Library } from '@/components/library';
import type { AdRecord } from '@/lib/domain';
import { translator } from '@/lib/i18n';
import { getLocale } from '@/lib/server/locale';
import { adFields, getWorkspace, listFilter, readAds, safeId, type Search } from '@/lib/server/workspace';
export async function generateMetadata() {
  return { title: translator(await getLocale())('nav.history') };
}
export default async function HistoryPage({ searchParams }: { searchParams: Promise<Search> }) {
  const [space, params] = await Promise.all([getWorkspace(), searchParams]);
  const filter = listFilter(params);
  const id = safeId(params.ad);
  const { db, user, ready } = space;
  const [listing, selected] =
    db && user && ready
      ? await Promise.all([
          readAds(db, user.id, filter),
          id ? db.from('ads').select(adFields).eq('owner_id', user.id).eq('id', id).maybeSingle() : null,
        ])
      : [{ items: [], total: 0, error: !!user }, null];
  return (
    <Library
      key={id ?? 'browse'}
      mode="history"
      filter={filter}
      listing={listing}
      selected={selected?.data as AdRecord | undefined}
      ready={ready}
      preview={!user}
    />
  );
}
