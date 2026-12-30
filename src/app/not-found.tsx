import { ArrowLeft } from 'lucide-react';
import { Brand } from '@/components/brand';
import { ActionLink } from '@/components/ui';
import { EmptyArt } from '@/components/empty-state';
import { getLocale } from '@/lib/server/locale';
import { translator } from '@/lib/i18n';
export default async function NotFound() {
  const t = translator(await getLocale());
  return (
    <main className="missing-page">
      <Brand />
      <div className="panel">
        <EmptyArt />
        <p className="eyebrow">404</p>
        <h1>{t('common.notFound')}</h1>
        <p>{t('common.notFoundDetail')}</p>
        <ActionLink href="/">
          <ArrowLeft size={17} className="directional" aria-hidden="true" />
          {t('common.backDash')}
        </ActionLink>
      </div>
    </main>
  );
}
