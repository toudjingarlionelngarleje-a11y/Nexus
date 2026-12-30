import Image from 'next/image';
import Link from 'next/link';
import { Compass, ArrowRight, ArrowUpRight, Layers3, Package, Plus, Sparkles } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { ActionLink, Notice, PageHeading, SectionIcon } from '@/components/ui';
import { GettingStarted } from '@/components/workspace-shell';
import { direction, platformName } from '@/lib/catalog';
import { translator } from '@/lib/i18n';
import { dashboardDisplay } from '@/lib/server/owner';
import { getLocale } from '@/lib/server/locale';
import { getWorkspace, readMetrics, recentAds } from '@/lib/server/workspace';

export default async function Dashboard() {
  const [locale, workspace] = await Promise.all([getLocale(), getWorkspace()]);
  const { db, user, profile, plan, ready } = workspace;
  const t = translator(locale);
  const [metrics, recent, display] =
    db && user && ready
      ? await Promise.all([readMetrics(db), recentAds(db, user.id), dashboardDisplay(db)])
      : [null, null, null];
  const number = (n: number | undefined) =>
    n !== undefined ? new Intl.NumberFormat(locale).format(n) : user ? '—' : '0';
  const stats = [
    {
      label: t('dash.generated'),
      value: number(metrics?.generated),
      icon: Sparkles,
      color: 'violet',
      href: '/historique',
    },
    {
      label: t('dash.products'),
      value: number(metrics?.products),
      icon: Package,
      color: 'blue',
      href: '/produits',
    },
    {
      label: t(user ? 'nav.plans' : 'dash.startPlan'),
      value: user && !ready ? '—' : t(`plan.${plan.id}`),
      icon: Layers3,
      color: 'green',
      href: '/abonnement',
    },
  ] as const;
  return (
    <div className="dashboard page-stack">
      <PageHeading
        title={profile?.display_name ? t('dash.hello', { name: profile.display_name }) : t('dash.welcome')}
        description={t('dash.lead')}
        action={
          <ActionLink href="/creer">
            <Plus size={18} aria-hidden="true" />
            {t('nav.create')}
          </ActionLink>
        }
      />
      {display?.published && (
        <Notice>
          <div className="dashboard-announcement" dir="auto">
            <strong>{display.title}</strong>
            <p>{display.message}</p>
          </div>
        </Notice>
      )}
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-pattern" aria-hidden="true" />
        <div className="hero-visual" aria-hidden="true">
          <Image src="/assets/vendiai-hero.webp" alt="" width={1264} height={848} preload unoptimized />
        </div>
        <div className="hero-content">
          <p className="hero-badge">
            <Sparkles size={14} aria-hidden="true" />
            {t('studio.label')}
          </p>
          <h2 id="hero-title">
            {t('dash.hero1')}
            <br className="hero-line" /> <span>{t('dash.hero2')}</span>
          </h2>
          <p>{t('dash.heroDesc')}</p>
          <ActionLink href="/creer" tone="hero">
            {t('dash.open')} <ArrowRight size={17} className="directional" aria-hidden="true" />
          </ActionLink>
        </div>
      </section>
      {user && (!metrics || recent?.error) && <Notice>{t('error.database')}</Notice>}
      <section className="stats-grid" aria-label={t('dash.activity')}>
        {stats.map(({ label, value, icon: Icon, color, href }) => (
          <Link className="panel stat" href={href} key={href}>
            <SectionIcon color={color}>
              <Icon size={22} />
            </SectionIcon>
            <span className="stat-copy">
              <span className="stat-label">{label}</span>
              <strong>{value}</strong>
            </span>
            <ArrowUpRight size={16} className="stat-arrow directional" aria-hidden="true" />
          </Link>
        ))}
      </section>
      <div className="dashboard-bottom">
        <section className="panel dashboard-card recent-card" aria-labelledby="recent-title">
          <div className="card-heading recent-heading">
            <div>
              <h2 id="recent-title">{t('dash.recent')}</h2>
              <p>{t('dash.recentDesc')}</p>
            </div>
            <Link className="text-link recent-link" href="/historique">
              {t('dash.viewHistory')} <ArrowRight size={16} className="directional" aria-hidden="true" />
            </Link>
          </div>
          {recent?.items.length ? (
            <ul className="recent-list">
              {recent.items.map((item) => (
                <li key={item.id}>
                  <Link href={`/historique?ad=${item.id}`}>
                    <span className="state-tag state-neutral" dir="ltr">
                      {platformName(item.platform)}
                    </span>
                    <span lang={item.language} dir={direction(item.language)}>
                      {item.title}
                    </span>
                    <ArrowRight size={15} className="directional" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title={t('dash.empty')} description={t('dash.emptyDesc')} className="recent-empty">
              <Link className="text-link" href="/creer">
                {t('dash.first')} <ArrowRight size={15} className="directional" aria-hidden="true" />
              </Link>
            </EmptyState>
          )}
        </section>
        {display?.showGuide !== false && (
          <section className="panel dashboard-card quickstart-card" aria-labelledby="steps-title">
            <div className="card-heading">
              <div>
                <h2 id="steps-title">{t('dash.steps')}</h2>
                <p>{t('help.steps')}</p>
              </div>
              <SectionIcon>
                <Compass size={18} />
              </SectionIcon>
            </div>
            <GettingStarted />
          </section>
        )}
      </div>
    </div>
  );
}
