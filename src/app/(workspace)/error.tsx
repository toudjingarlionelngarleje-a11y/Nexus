'use client';
import { AlertCircle } from 'lucide-react';
import { useLocale } from '@/components/locale';
import { Action, ActionLink, SectionIcon } from '@/components/ui';
export default function ErrorScreen({ reset }: { reset: () => void }) {
  const { t } = useLocale();
  return (
    <section className="panel fallback-state">
      <SectionIcon>
        <AlertCircle size={20} />
      </SectionIcon>
      <h1>{t('common.problem')}</h1>
      <div className="brief-actions">
        <Action onClick={reset}>{t('common.retry')}</Action>
        <ActionLink tone="secondary" href="/">
          {t('common.backDash')}
        </ActionLink>
      </div>
    </section>
  );
}
