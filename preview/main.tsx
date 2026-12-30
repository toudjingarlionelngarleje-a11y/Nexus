import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import Dashboard from '@/app/(workspace)/page';
import Studio from '@/app/(workspace)/creer/page';
import Assistant from '@/app/(workspace)/assistant/page';
import Products from '@/app/(workspace)/produits/page';
import History from '@/app/(workspace)/historique/page';
import Plans from '@/app/(workspace)/abonnement/page';
import Settings from '@/app/(workspace)/parametres/page';
import Account from '@/app/connexion/page';
import NotFound from '@/app/not-found';
import { LocaleProvider } from '@/components/locale';
import { WorkspaceShell } from '@/components/workspace-shell';
import { direction } from '@/lib/catalog';
import { translator } from '@/lib/i18n';
import { selectLocale, usePreviewState } from './runtime';

const pages = new Map<
  string,
  (props: { searchParams: Promise<Record<string, string>> }) => Promise<ReactNode>
>([
  ['/', Dashboard],
  ['/creer', Studio],
  ['/assistant', Assistant],
  ['/produits', Products],
  ['/historique', History],
  ['/abonnement', Plans],
  ['/parametres', Settings],
  ['/connexion', Account],
]);
const ribbon = {
  fr: {
    title: 'Aperçu interactif',
    note: 'Tu peux vérifier ton brief et tester les écrans. Rien n’est envoyé ni enregistré en ligne.',
  },
  en: {
    title: 'Interactive preview',
    note: 'Check your brief and try the screens. Nothing is sent or saved online.',
  },
  ar: { title: 'معاينة تفاعلية', note: 'تحقّق من موجزك وجرّب الواجهات. لا يُرسَل أو يُحفَظ أي شيء عبر الإنترنت.' },
};

function App() {
  const { pathname, params, locale, revision } = usePreviewState();
  const [screen, setScreen] = useState<{ pathname: string; node: ReactNode }>();
  const [failed, setFailed] = useState(false);
  const focusedPath = useRef(pathname);
  const t = translator(locale);
  const Page = pages.get(pathname) ?? NotFound;

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = direction(locale);
  }, [locale]);

  useEffect(() => {
    let active = true;
    setFailed(false);
    Page({ searchParams: Promise.resolve(params) }).then(
      (node) => {
        if (active) setScreen({ pathname, node });
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [Page, params, pathname, revision]);

  useEffect(() => {
    if (screen?.pathname !== pathname || focusedPath.current === pathname) return;
    focusedPath.current = pathname;
    document.getElementById('main-content')?.focus({ preventScroll: true });
  }, [pathname, screen]);

  const body =
    screen?.pathname === pathname && !failed ? (
      screen.node
    ) : (
      <p className="standalone-loading" role={failed ? 'alert' : 'status'}>
        {t(failed ? 'error.unknown' : 'common.loading')}
      </p>
    );
  return (
    <LocaleProvider locale={locale} onSelectLocale={selectLocale}>
      <div className="standalone-ribbon">
        <span className="standalone-dot" aria-hidden="true" />
        <strong>{ribbon[locale].title}</strong>
        <span className="standalone-note">{ribbon[locale].note}</span>
      </div>
      {pathname === '/connexion' || !pages.has(pathname) ? (
        body
      ) : (
        <WorkspaceShell account={null} ai={false}>
          <div key={pathname}>{body}</div>
        </WorkspaceShell>
      )}
    </LocaleProvider>
  );
}
const root = document.getElementById('vendiai-root');
if (root) createRoot(root).render(<App />);
