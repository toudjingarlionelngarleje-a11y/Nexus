import 'server-only';
import { authFingerprint } from './auth-fingerprints';
import { supabaseConfig } from './env';
import { ApiFault, authPeer } from './http';
import { supabaseService, type UserDb } from './supabase';

type AuthKind = 'login' | 'register' | 'reset' | 'phone' | 'verify' | 'google';
function enforce(reply: { data: unknown; error: { code?: string } | null }) {
  if (reply.error?.code === '42501') throw new ApiFault('forbidden', 403);
  if (
    reply.error ||
    typeof reply.data !== 'number' ||
    !Number.isInteger(reply.data) ||
    reply.data < 0 ||
    reply.data > 300
  )
    throw new ApiFault('database', 503);
  if (reply.data) throw new ApiFault('authLimit', 429, undefined, reply.data);
}
export async function guardAuth(request: Request, kind: AuthKind, credential: string) {
  if (process.env.VERCEL_ENV !== 'production' && process.env.VENDIAI_AUTH_RATE_REQUIRED !== 'true') return;
  const cfg = supabaseConfig();
  const secret = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!cfg || !secret || secret === cfg.key) throw new ApiFault('notConfigured', 503);
  const db = supabaseService(cfg.url, secret);
  const peer = authPeer(request);
  // Used for this RPC only. No credentials, raw addresses, or privileged response bodies are logged.
  enforce(
    await db.rpc('vendiai_limit_auth', {
      p_kind: kind,
      p_peer: authFingerprint(secret, 'peer', peer),
      p_credential: kind === 'google' ? null : authFingerprint(secret, 'credential', credential),
    }),
  );
}
export async function guardAccount(db: UserDb, action: 'mfa' | 'password') {
  enforce(await db.rpc('vendiai_limit_account', { p_action: action }));
}
