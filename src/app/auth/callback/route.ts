import { NextResponse } from 'next/server';
import { supabaseConfig } from '@/lib/server/env';
import { supabaseServer } from '@/lib/server/supabase';

export async function GET(request: Request) {
  const config = supabaseConfig();
  const input = new URL(request.url);
  const code = input.searchParams.get('code');
  let destination = '/connexion?notice=callback';
  if (config && code && code.length <= 2048) {
    const db = await supabaseServer();
    try {
      const result = await db?.auth.exchangeCodeForSession(code);
      if (result?.data.session && !result.error)
        destination = input.searchParams.get('flow') === 'recovery' ? '/connexion?mode=recovery' : '/';
    } catch {
      /* Don't reflect provider messages or tokens. */
    }
  }
  const base = config?.site ?? input.origin;
  return NextResponse.redirect(new URL(destination, base), {
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}
