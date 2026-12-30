import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { aiConfig, supabaseConfig } from './env';

function sessionName(secure: boolean) {
  return secure ? '__Host-vendiai-sb' : 'vendiai-sb';
}
export function hasSessionCookies(values: { name: string }[], secure: boolean) {
  const base = sessionName(secure);
  return values.some(
    ({ name }) =>
      name === base || (name.startsWith(`${base}.`) && /^\d{1,3}$/.test(name.slice(base.length + 1))),
  );
}
export function sessionOptions(secure: boolean) {
  return { name: sessionName(secure), path: '/', sameSite: 'lax' as const, httpOnly: true, secure };
}
export const supabaseFetch: typeof fetch = (input, options) => {
  const timeout = AbortSignal.timeout(10_000);
  return fetch(input, {
    ...options,
    cache: 'no-store',
    signal: options?.signal ? AbortSignal.any([timeout, options.signal]) : timeout,
  });
};

export async function supabaseServer() {
  const config = supabaseConfig();
  if (!config) return null;
  const jar = await cookies();
  return createServerClient(config.url, config.key, {
    cookieOptions: sessionOptions(config.secure),
    global: { fetch: supabaseFetch },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (entries) => {
        try {
          entries.forEach(({ name, value, options }) => jar.set(name, value, options));
        } catch {
          /* Proxy refreshes sessions before Server Components */
        }
      },
    },
  });
}
export type UserDb = NonNullable<Awaited<ReturnType<typeof supabaseServer>>>;
export const verifiedAccount = cache(async () => {
  const jar = await cookies();
  const config = supabaseConfig();
  if (!config || !hasSessionCookies(jar.getAll(), config.secure)) return null;
  const db = await supabaseServer();
  if (!db) return null;
  try {
    const { data, error } = await db.auth.getUser();
    if (
      !error &&
      data.user &&
      !data.user.is_anonymous &&
      (data.user.email_confirmed_at || data.user.phone_confirmed_at)
    )
      return { db, user: data.user };
  } catch {
    /* Authentication fails closed */
  }
  return null;
});
export function supabaseService(url: string, secret: string) {
  return createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: supabaseFetch },
  });
}
export function quotaDb(config: NonNullable<ReturnType<typeof aiConfig>>) {
  return supabaseService(config.supabaseUrl, config.secret);
}
