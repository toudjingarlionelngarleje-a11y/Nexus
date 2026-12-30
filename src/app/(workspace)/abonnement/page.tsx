import { ArrowRight, BriefcaseBusiness, Check, Leaf, Sparkles } from 'lucide-react';
import { Action, ActionLink, Notice, PageHeading, SectionIcon } from '@/components/ui';
import { planIds, plans } from '@/lib/catalog';
import { translator } from '@/lib/i18n';
import { getLocale } from '@/lib/server/locale';
import { getWorkspace } from '@/lib/server/workspace';
export async function generateMetadata() {
  return { title: translator(await getLocale())('nav.plans') };
}
const icons = { free: Leaf, premium: Sparkles, business: BriefcaseBusiness };
const colors = { free: 'green', premium: 'violet', business: 'blue' } as const;
export default async function PlansPage() {
  const [locale, space] = await Promise.all([getLocale(), getWorkspace()]);
  const t = translator(locale);
  const num = new Intl.NumberFormat(locale);
  return (
    <div className="page-stack">
      <PageHeading eyebrow={t('plan.label')} title={t('nav.plans')} description={t('plan.lead')} />
      <Notice id="billing-status">{t('plan.notice')}</Notice>
      <section className="pricing-grid" aria-label={t('plan.label')}>
        {planIds.map((id) => {
          const Icon = icons[id];
          const limits = space.caps.find((row) => row.id === id) ?? plans[id];
          const active = space.user && space.ready && space.plan.id === id;
          const features = [
            t('plan.generations', { n: num.format(limits.monthly_generations) }),
            t('plan.history', { n: num.format(limits.history_limit) }),
            t('plan.products', { n: num.format(limits.product_limit) }),
            t('plan.versions'),
          ];
          return (
            <article className={`panel pricing-card${id === 'premium' ? ' pricing-featured' : ''}`} key={id}>
              <div className="pricing-top">
                <SectionIcon color={colors[id]}>
                  <Icon size={22} />
                </SectionIcon>
                {active && <span className="state-tag">{t('plan.active')}</span>}
                {!space.user && id === 'free' && (
                  <span className="state-tag state-neutral">{t('dash.startPlan')}</span>
                )}
              </div>
              <h2>{t(`plan.${id}`)}</h2>
              <p className="pricing-description">{t(`plan.${id}Desc`)}</p>
              <p className="pricing-value">
                <strong>{num.format(plans[id].price)}</strong> <b>{t('plan.priceCurrency')}</b>
                <span> {t('plan.month')}</span>
              </p>
              <ul className="plan-features">
                {features.map((feature) => (
                  <li key={feature}>
                    <Check size={17} aria-hidden="true" />
                    {feature}
                  </li>
                ))}
              </ul>
              {id === 'free' || active ? (
                <ActionLink href="/creer" tone="secondary">
                  {t('dash.open')} <ArrowRight size={16} className="directional" aria-hidden="true" />
                </ActionLink>
              ) : (
                <Action disabled aria-describedby="billing-status">
                  {t('plan.unavailable')}
                </Action>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
