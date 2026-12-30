'use client';
import { Check, ChevronDown, Globe2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useMemo, useRef, useTransition, type ReactNode } from 'react';
import { localeCookie, locales, type Locale } from '@/lib/catalog';
import { translator, type Translate } from '@/lib/i18n';

type LocaleState = { locale: Locale; t: Translate; onSelectLocale?: (locale: Locale) => void };
const LocaleContext = createContext<LocaleState | null>(null);
export function LocaleProvider({
  locale,
  children,
  onSelectLocale,
}: {
  locale: Locale;
  children: ReactNode;
  onSelectLocale?: LocaleState['onSelectLocale'];
}) {
  const value = useMemo(() => ({ locale, t: translator(locale), onSelectLocale }), [locale, onSelectLocale]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}
export function useLocale(): LocaleState {
  return useContext(LocaleContext) ?? { locale: 'fr', t: translator('fr') };
}
export function LocaleControl() {
  const { locale, t, onSelectLocale } = useLocale();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const ref = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const current = locales.find(({ id }) => id === locale) ?? locales[0];
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(event.target as Node)) ref.current.open = false;
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && ref.current?.open) {
        if (ref.current.contains(document.activeElement)) summary.current?.focus();
        ref.current.open = false;
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeEscape);
    };
  }, []);
  function select(id: Locale) {
    if (ref.current) ref.current.open = false;
    summary.current?.focus();
    if (id === locale) return;
    if (onSelectLocale) {
      startTransition(() => onSelectLocale(id));
      return;
    }
    const secure = location.protocol === 'https:';
    const attributes =
      secure && window.top !== window.self
        ? 'SameSite=None;Secure;Partitioned'
        : `SameSite=Lax${secure ? ';Secure' : ''}`;
    document.cookie = `${localeCookie}=${id};Path=/;Max-Age=31536000;${attributes}`;
    startTransition(() => router.refresh());
  }
  return (
    <details className="locale-control" ref={ref}>
      <summary ref={summary} aria-label={`${t('lang.interface')} : ${current.label}`} aria-busy={pending}>
        <Globe2 size={17} aria-hidden="true" />
        <bdi>{locale.toUpperCase()}</bdi>
        <ChevronDown size={13} aria-hidden="true" />
      </summary>
      <div className="locale-popover">
        <p className="eyebrow">{t('lang.interface')}</p>
        <ul>
          {locales.map(({ id, direction, label }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => select(id)}
                className={id === locale ? 'locale-current' : ''}
                aria-pressed={id === locale}
                disabled={pending}
              >
                <bdi lang={id} dir={direction}>
                  {label}
                </bdi>
                {id === locale && <Check size={15} aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
