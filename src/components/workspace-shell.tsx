'use client';

import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  CircleHelp,
  Menu,
  PanelTop,
  UserRound,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Brand } from './brand';
import { Dialog } from './dialog';
import { LocaleControl, useLocale } from './locale';
import { OfflineBanner } from './pwa';
import { ActionLink } from './ui';
import { navigation } from '@/lib/navigation';
import type { Plan } from '@/lib/catalog';

type ShellAccount = { name: string; plan?: Plan } | null;
function SidebarBody({
  currentPath,
  onGuide,
  onNavigate,
  account,
}: {
  currentPath: string;
  onGuide: () => void;
  onNavigate?: () => void;
  account: ShellAccount;
}) {
  const { t } = useLocale();
  return (
    <>
      <nav className="nav-groups" aria-label={t('nav.main')}>
        {navigation.map((group) => (
          <div className="nav-group" key={group.label}>
            <p className="eyebrow nav-label">{t(group.label)}</p>
            {group.links.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                onClick={onNavigate}
                className={`nav-link${href === currentPath ? ' nav-active' : ''}`}
                aria-current={href === currentPath ? 'page' : undefined}
              >
                <Icon size={19} aria-hidden="true" />
                <span>{t(label)}</span>
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-guide">
          <p className="sidebar-guide-title">
            <CircleHelp size={17} aria-hidden="true" /> {t('help.title')}
          </p>
          <p>{t('help.desc')}</p>
          <button type="button" className="text-link" onClick={onGuide}>
            {t('help.link')} <ArrowUpRight size={14} aria-hidden="true" />
          </button>
        </div>
        <Link className="sidebar-account" href={account ? '/parametres' : '/connexion'} onClick={onNavigate}>
          <span className="account-avatar">
            <UserRound size={18} aria-hidden="true" />
          </span>
          <span className="account-text">
            <strong dir="auto">{account ? account.name || t('nav.account') : t('nav.preview')}</strong>
            <span>
              {account ? (account.plan ? t(`plan.${account.plan}`) : t('nav.settings')) : t('auth.signIn')}
            </span>
          </span>
          <ChevronRight size={16} className="account-chevron directional" aria-hidden="true" />
        </Link>
      </div>
    </>
  );
}
export function GettingStarted() {
  const { t } = useLocale();
  return (
    <ol className="steps">
      {([1, 2, 3] as const).map((n) => (
        <li key={n}>
          <span className="step-number" aria-hidden="true">
            {n}
          </span>
          <div>
            <strong>{t(`help.s${n}`)}</strong>
            <p>{t(`help.d${n}`)}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
export function WorkspaceShell({
  children,
  account,
  ai,
}: {
  children: ReactNode;
  account: ShellAccount;
  ai: boolean;
}) {
  const { t } = useLocale();
  const path = usePathname();
  const [guideOpen, setGuideOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const current = navigation.flatMap((group) => [...group.links]).find(({ href }) => href === path);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1031px)');
    const onDesktop = (event: MediaQueryListEvent) => {
      if (event.matches) drawer.current?.close();
    };
    desktop.addEventListener('change', onDesktop);
    return () => desktop.removeEventListener('change', onDesktop);
  }, []);
  const privateSpace = Boolean(account);
  useEffect(() => {
    if (!privateSpace) return;
    const revalidate = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', revalidate);
    return () => window.removeEventListener('pageshow', revalidate);
  }, [privateSpace]);
  function closeDrawer() {
    drawer.current?.close();
  }
  function openDrawer() {
    drawer.current?.showModal();
    setDrawerOpen(true);
  }
  function showGuide() {
    closeDrawer();
    setGuideOpen(true);
  }
  return (
    <div className="workspace-shell">
      <a className="skip-link" href="#main-content">
        {t('nav.skip')}
      </a>
      <aside className="sidebar" aria-label={t('nav.sidebar')}>
        <div className="sidebar-brand">
          <Brand />
        </div>
        <SidebarBody currentPath={path} onGuide={showGuide} account={account} />
      </aside>
      <dialog
        className="mobile-drawer"
        aria-label={t('nav.menu')}
        ref={drawer}
        onClose={() => setDrawerOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeDrawer();
        }}
      >
        <div className="drawer-body">
          <div className="drawer-heading">
            <Brand onClick={closeDrawer} />
            <button type="button" className="icon-button" aria-label={t('nav.close')} onClick={closeDrawer}>
              <X size={21} />
            </button>
          </div>
          <SidebarBody currentPath={path} onGuide={showGuide} onNavigate={closeDrawer} account={account} />
        </div>
      </dialog>
      <div className="workarea">
        <header className="topbar">
          <div className="topbar-inner">
            <div className="topbar-mobile">
              <button
                type="button"
                className="icon-button"
                aria-label={t('nav.open')}
                aria-expanded={drawerOpen}
                onClick={openDrawer}
              >
                <Menu size={22} />
              </button>
              <Brand />
            </div>
            <nav className="breadcrumbs" aria-label={t('nav.crumb')}>
              <PanelTop size={17} aria-hidden="true" />
              {path === '/' ? <span>{t('nav.work')}</span> : <Link href="/">{t('nav.work')}</Link>}
              <ChevronRight size={14} aria-hidden="true" className="crumb-divider directional" />
              <span aria-current="page" className="current-crumb">
                {current ? t(current.label) : 'VendiAI'}
              </span>
            </nav>
            <div className="topbar-actions">
              {!account && (
                <span className="preview-pill">
                  <i aria-hidden="true" />
                  {t('nav.preview')}
                </span>
              )}
              <LocaleControl />
              <span className="topbar-divider" aria-hidden="true" />
              <button
                type="button"
                className="icon-button topbar-help"
                onClick={showGuide}
                aria-label={t('help.dialog')}
              >
                <CircleHelp size={20} />
              </button>
            </div>
          </div>
        </header>
        <OfflineBanner />
        <main id="main-content" className="workspace-content" tabIndex={-1}>
          {children}
        </main>
        <footer className="workspace-footer">
          <span>VendiAI</span>
          <span className="footer-dot" aria-hidden="true" />
          <span lang="en" dir="ltr">
            Your Business. Your Voice. Your Growth.
          </span>
        </footer>
      </div>
      <Dialog
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        title={t('help.dialog')}
        description={t('help.steps')}
      >
        <GettingStarted />
        {!ai && <p className="guide-note">{t('studio.unavailableDesc')}</p>}
        <div className="dialog-actions">
          <ActionLink href="/creer" onClick={() => setGuideOpen(false)}>
            {t('dash.open')} <ArrowRight size={17} className="directional" aria-hidden="true" />
          </ActionLink>
        </div>
      </Dialog>
    </div>
  );
}
