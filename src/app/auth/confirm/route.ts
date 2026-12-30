import { NextResponse } from 'next/server';
import { supabaseConfig } from '@/lib/server/env';
import { supabaseServer } from '@/lib/server/supabase';

// Optional Supabase email template endpoint. Only confirmation and recovery are accepted.
export async function GET(request: Request) {
  const config = supabaseConfig();
  const input = new URL(request.url);
  const token_hash = input.searchParams.get('token_hash');
  const type = input.searchParams.get('type');
  let destination = '/connexion?notice=callback';
  if (
    config &&
    token_hash &&
    /^[a-zA-Z0-9_-]{12,256}$/.test(token_hash) &&
    (type === 'email' || type === 'signup' || type === 'recovery')
  ) {
    const db = await supabaseServer();
    try {
      const result = await db?.auth.verifyOtp({ token_hash, type });
      if (result?.data.session && !result.error)
        destination = type === 'recovery' ? '/connexion?mode=recovery' : '/';
    } catch {
      /* Fail closed. */
    }
  }
  return NextResponse.redirect(new URL(destination, config?.site ?? input.origin), {
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}
