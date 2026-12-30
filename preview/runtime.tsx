import { useSyncExternalStore, type AnchorHTMLAttributes } from 'react';
import type { Locale } from '@/lib/catalog';

const origin = 'https://vendiai-preview.invalid';
function route(href: string) {
  const url = new URL(href, origin);
  if (url.origin !== origin) throw new Error('Lien indisponible hors ligne');
  return {
    pathname: url.pathname,
    href: url.pathname + url.search,
    params: Object.fromEntries(url.searchParams),
  };
}
function hashRoute() {
  try {
    const hash = window.location.hash;
    return route(hash.startsWith('#/') ? hash.slice(1) : '/');
  } catch {
    return route('/');
  }
}
let state = { ...hashRoute(), locale: 'fr' as Locale, revision: 0 };
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function update(patch: Partial<typeof state>) {
  state = { ...state, ...patch, revision: state.revision + 1 };
  for (const listener of listeners) listener();
}
export function usePreviewState() {
  return useSyncExternalStore(subscribe, () => state);
}
export function getLocale() {
  return Promise.resolve(state.locale);
}
export function selectLocale(locale: Locale) {
  if (state.locale !== locale) update({ locale });
}
function restore() {
  const next = hashRoute();
  if (next.href !== state.href) update(next);
}
window.addEventListener('popstate', restore);
window.addEventListener('hashchange', restore);

function navigate(href: string, replace = false) {
  const next = route(href);
  if (next.href === state.href) return;
  try {
    history[replace ? 'replaceState' : 'pushState'](null, '', '#' + next.href);
  } catch {
    /* The viewer may prohibit browser history for srcdoc; the app's own navigation still works. */
  }
  window.scrollTo(0, 0);
  update(next);
}
const router = {
  push: (href: string) => navigate(href),
  replace: (href: string) => navigate(href, true),
  refresh: () => update({}),
};
export function useRouter() {
  return router;
}
export function usePathname() {
  return usePreviewState().pathname;
}
export function redirect(): never {
  throw new Error('Redirection serveur indisponible dans le fichier local');
}

export default function PreviewLink({
  href,
  onClick,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      {...props}
      href={'#' + href}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) {
          event.preventDefault();
          navigate(href);
        }
      }}
    />
  );
}

document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element) || !event.target.closest('a[href="#main-content"]')) return;
  event.preventDefault();
  document.getElementById('main-content')?.focus();
});

// The file viewer forbids native form submission. Run only the existing local React brief/filter
// handlers, without invoking a browser submission, making requests or enabling network actions.
function localForm(form: HTMLFormElement | null): form is HTMLFormElement {
  return !!form?.matches('form.brief-card, form.library-toolbar');
}
function checkForm(form: HTMLFormElement) {
  if (form.reportValidity()) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}
document.addEventListener(
  'click',
  (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest('button[type="submit"]');
    if (!(button instanceof HTMLButtonElement) || button.disabled || !localForm(button.form)) return;
    event.preventDefault();
    checkForm(button.form);
  },
  { capture: true },
);
document.addEventListener(
  'keydown',
  (event) => {
    const input = event.target;
    if (
      event.key !== 'Enter' ||
      event.isComposing ||
      !(input instanceof HTMLInputElement) ||
      !['text', 'search'].includes(input.type) ||
      !localForm(input.form)
    )
      return;
    const submit = input.form.querySelector<HTMLButtonElement>('button[type="submit"]:not(:disabled)');
    if (!submit) return;
    event.preventDefault();
    checkForm(input.form);
  },
  { capture: true },
);
