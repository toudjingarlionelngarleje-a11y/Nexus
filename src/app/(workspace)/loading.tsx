import { LoaderCircle } from 'lucide-react';
import { getLocale } from '@/lib/server/locale';
import { translator } from '@/lib/i18n';
export default async function Loading() {
  const t = translator(await getLocale());
  return (
    <div className="panel fallback-state" role="status" aria-live="polite">
      <LoaderCircle className="spin" size={23} aria-hidden="true" />
      {t('common.loading')}
    </div>
  );
}
