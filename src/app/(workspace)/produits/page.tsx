import { Library } from '@/components/library';
import { translator } from '@/lib/i18n';
import { getLocale } from '@/lib/server/locale';
import { getWorkspace, listFilter, readProducts, type Search } from '@/lib/server/workspace';
export async function generateMetadata() {
  return { title: translator(await getLocale())('nav.products') };
}
export default async function ProductsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const [space, params] = await Promise.all([getWorkspace(), searchParams]);
  const filter = { ...listFilter(params), platform: '' as const };
  const { db, user, ready } = space;
  const listing =
    db && user && ready ? await readProducts(db, user.id, filter) : { items: [], total: 0, error: !!user };
  return <Library mode="products" filter={filter} listing={listing} ready={ready} preview={!user} />;
}
