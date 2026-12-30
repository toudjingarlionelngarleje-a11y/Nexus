'use client';

import { Download, WifiOff } from 'lucide-react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useLocale } from './locale';
import { Action } from './ui';

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};
const PwaContext = createContext<{
  offline: boolean;
  installed: boolean;
  canPrompt: boolean;
  install: () => Promise<void>;
}>({ offline: false, installed: false, canPrompt: false, install: async () => {} });
export function PwaProvider({ children }: { children: ReactNode }) {
  const [event, setEvent] = useState<InstallEvent>();
  const [offline, setOffline] = useState(false);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    function deferred(input: Event) {
      input.preventDefault();
      setEvent(input as InstallEvent);
    }
    function online() {
      setOffline(!navigator.onLine);
    }
    function installedNow() {
      setInstalled(true);
      setEvent(undefined);
    }
    setInstalled(
      window.matchMedia('(display-mode: standalone)').matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true,
    );
    online();
    window.addEventListener('beforeinstallprompt', deferred);
    window.addEventListener('appinstalled', installedNow);
    window.addEventListener('online', online);
    window.addEventListener('offline', online);
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator && window.isSecureContext) {
      navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {});
    }
    return () => {
      window.removeEventListener('beforeinstallprompt', deferred);
      window.removeEventListener('appinstalled', installedNow);
      window.removeEventListener('online', online);
      window.removeEventListener('offline', online);
    };
  }, []);
  async function install() {
    if (!event) return;
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice.outcome === 'accepted') setInstalled(true);
    } catch {
      /* optional browser capability */
    } finally {
      setEvent(undefined);
    }
  }
  return (
    <PwaContext.Provider value={{ offline, installed, canPrompt: !!event, install }}>
      {children}
    </PwaContext.Provider>
  );
}
export function useOffline() {
  return useContext(PwaContext).offline;
}
export function OfflineBanner() {
  const { t } = useLocale();
  return useOffline() ? (
    <div className="offline-banner" role="status">
      <WifiOff size={16} aria-hidden="true" />
      {t('common.offline')}
    </div>
  ) : null;
}
export function InstallControl() {
  const pwa = useContext(PwaContext);
  const { t } = useLocale();
  if (pwa.installed)
    return (
      <p className="helper-text" role="status">
        {t('settings.installed')}
      </p>
    );
  return pwa.canPrompt ? (
    <Action tone="secondary" onClick={pwa.install}>
      <Download size={17} aria-hidden="true" />
      {t('settings.install')}
    </Action>
  ) : (
    <p className="helper-text">{t('settings.installHint')}</p>
  );
}
