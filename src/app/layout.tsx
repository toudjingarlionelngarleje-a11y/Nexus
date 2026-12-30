import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/noto-sans-arabic';
import { LocaleProvider } from '@/components/locale';
import { PwaProvider } from '@/components/pwa';
import { direction } from '@/lib/catalog';
import { translator } from '@/lib/i18n';
import { getLocale } from '@/lib/server/locale';
import './globals.css';
import './assistant.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = translator(await getLocale());
  return {
    title: { default: `VendiAI — ${t('studio.label')}`, template: '%s · VendiAI' },
    description: t('meta.desc'),
    robots: { index: false, follow: false },
    appleWebApp: { capable: true, title: 'VendiAI', statusBarStyle: 'default' },
    icons: { icon: '/icon.svg', apple: '/icons/apple-touch-icon.png' },
  };
}
export const viewport: Viewport = { themeColor: '#F4F6FA', colorScheme: 'light' };
export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} dir={direction(locale)}>
      <body>
        <LocaleProvider locale={locale}>
          <PwaProvider>{children}</PwaProvider>
        </LocaleProvider>
      </body>
    </html>
  );
}
