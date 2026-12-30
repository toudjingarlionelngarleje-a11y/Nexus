import { AdStudio } from '@/components/ad-studio';
import type { ProductBrief } from '@/lib/domain';
import { translator } from '@/lib/i18n';
import { getLocale } from '@/lib/server/locale';
import { getWorkspace, productChoices, readMetrics, safeId } from '@/lib/server/workspace';
export async function generateMetadata() {
  return { title: translator(await getLocale())('nav.create') };
}
export default async function CreatePage({ searchParams }: { searchParams: Promise<{ produit?: string }> }) {
  const [space, params] = await Promise.all([getWorkspace(), searchParams]);
  const id = safeId(params.produit);
  const { db, user, ready, plan } = space;
  const [choices, metrics, chosen] =
    db && user && ready
      ? await Promise.all([
          productChoices(db, user.id),
          readMetrics(db),
          id
            ? db
                .from('products')
                .select('id,name,price,description,features')
                .eq('owner_id', user.id)
                .eq('id', id)
                .maybeSingle()
            : null,
        ])
      : [null, null, null];
  return (
    <AdStudio
      key={user?.id ?? 'preview'}
      scope={user?.id ?? 'preview'}
      canGenerate={space.ai}
      usage={user && metrics ? { used: metrics.used, limit: plan.monthly_generations } : null}
      products={choices?.items ?? []}
      chosen={(chosen?.data as ProductBrief | undefined) ?? undefined}
      dataError={!!user && (!ready || !metrics || !!choices?.error || !!chosen?.error)}
    />
  );
}
