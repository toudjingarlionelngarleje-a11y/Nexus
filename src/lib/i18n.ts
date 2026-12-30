import type { Locale } from './catalog';
import fr from './messages/fr.json';
import en from './messages/en.json';
import ar from './messages/ar.json';

const messages = { fr, en, ar } satisfies Record<Locale, typeof fr>;
export type Message = keyof typeof fr;
export type Variables = Record<string, string | number>;
export type Translate = (key: Message, vars?: Variables) => string;
export function translator(locale: Locale): Translate {
  return (key, vars) =>
    messages[locale][key].replace(/\{(\w+)\}/g, (match, name: string) => String(vars?.[name] ?? match));
}
