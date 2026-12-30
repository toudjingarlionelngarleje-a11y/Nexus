import { MarketingAssistant } from '@/components/marketing-assistant';
import { translator } from '@/lib/i18n';
import { getLocale } from '@/lib/server/locale';
import { getWorkspace, readMetrics } from '@/lib/server/workspace';

export async function generateMetadata() {
  return { title: translator(await getLocale())('nav.assistant') };
}
export default async function AssistantPage() {
  const space = await getWorkspace();
  const metrics = space.db && space.user && space.ready ? await readMetrics(space.db) : null;
  return (
    <MarketingAssistant
      key={space.user?.id ?? 'preview'}
      scope={space.user?.id ?? 'preview'}
      onlineAI={space.ai}
      webSearch={space.research}
      usage={metrics ? { used: metrics.used, limit: space.plan.monthly_generations } : null}
      dataError={!!space.user && (!space.ready || !metrics)}
    />
  );
}
