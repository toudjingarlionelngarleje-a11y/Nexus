import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { supabaseConfig } from '@/lib/server/env';
import { hasSessionCookies, sessionOptions, supabaseFetch } from '@/lib/server/supabase';

export async function proxy(request: NextRequest) {
  const config = supabaseConfig();
  const signed = hasSessionCookies(request.cookies.getAll(), config?.secure ?? false);
  const sensitive = /^\/(proprietaire|securite)(\/|$)/.test(request.nextUrl.pathname);
  if (
    config &&
    !signed &&
    (sensitive ||
      ['/', '/creer', '/assistant', '/produits', '/historique', '/parametres', '/abonnement'].includes(
        request.nextUrl.pathname,
      ))
  ) {
    return NextResponse.redirect(new URL('/connexion', config.site), {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "font-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    ...(sensitive || (config && process.env.VENDIAI_ALLOW_EMBED !== 'true')
      ? ["frame-ancestors 'none'"]
      : []),
  ].join('; ');
  const production = process.env.NODE_ENV === 'production';
  const headers = new Headers(request.headers);
  // Never use an incoming nonce or an upstream policy as the site's policy.
  headers.delete('content-security-policy');
  if (production) headers.set('content-security-policy', csp);
  let response = NextResponse.next({ request: { headers } });
  if (config && signed) {
    const db = createServerClient(config.url, config.key, {
      cookieOptions: sessionOptions(config.secure),
      global: { fetch: supabaseFetch },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (entries) => {
          for (const { name, value } of entries) request.cookies.set(name, value);
          headers.set('cookie', request.cookies.toString());
          response = NextResponse.next({ request: { headers } });
          for (const { name, value, options } of entries) response.cookies.set(name, value, options);
        },
      },
    });
    try {
      await db.auth.getClaims();
    } catch {
      /* Layout will still verify with getUser. */
    }
  }
  if (production) response.headers.set('Content-Security-Policy', csp);
  if (sensitive || (config && process.env.VENDIAI_ALLOW_EMBED !== 'true'))
    response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export const config = {
  matcher: [
    '/((?!api/|auth/|_next/|assets/|icons/|manifest\\.webmanifest|hors-ligne\\.html|sw\\.js|icon\\.svg|favicon\\.ico|robots\\.txt).*)',
  ],
};
