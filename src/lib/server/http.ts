import 'server-only';
import { createHash } from 'node:crypto';
import type { ErrorCode, Usage } from '../domain';
import { trustedPeer } from './auth-fingerprints';
import { supabaseConfig } from './env';
import { verifiedAccount } from './supabase';

export class ApiFault extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly status: number,
    public readonly usage?: Usage,
    public readonly retryAfter?: number,
  ) {
    super(code);
  }
}
const responseHeaders = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
export function ok<T>(data: T, status = 200) {
  return Response.json({ ok: true, data }, { status, headers: responseHeaders });
}
export function apiError(error: ApiFault) {
  const headers = new Headers(responseHeaders);
  if (error.retryAfter) headers.set('Retry-After', String(error.retryAfter));
  return Response.json(
    { ok: false, code: error.code, ...(error.usage ? { usage: error.usage } : {}) },
    { status: error.status, headers },
  );
}
export async function handle(run: () => Promise<Response>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ApiFault) return apiError(error);
    console.error('[VendiAI] unhandled route failure');
    return apiError(new ApiFault('unknown', 500));
  }
}
export function requireOrigin(request: Request) {
  const config = supabaseConfig();
  if (!config) throw new ApiFault('notConfigured', 503);
  if (request.headers.get('origin') !== config.site || request.headers.get('sec-fetch-site') === 'cross-site')
    throw new ApiFault('forbidden', 403);
  return config;
}
export async function requireAccount() {
  const account = await verifiedAccount();
  if (!account) throw new ApiFault('noAuth', 401);
  return account;
}
export async function readBytes(request: Request, maxBytes: number) {
  const length = request.headers.get('content-length');
  if (length && (!/^\d+$/.test(length) || Number(length) > maxBytes)) throw new ApiFault('tooLarge', 413);
  if (!request.body) throw new ApiFault('invalid', 400);
  const reader = request.body.getReader();
  const buffers: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new ApiFault('tooLarge', 413);
      }
      buffers.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(size);
  let offset = 0;
  for (const value of buffers) {
    combined.set(value, offset);
    offset += value.byteLength;
  }
  return combined;
}
export async function readJson(request: Request, maxBytes = 20_000): Promise<unknown> {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
    throw new ApiFault('invalid', 415);
  const bytes = await readBytes(request, maxBytes);
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new ApiFault('invalid', 400);
  }
}

type Slot = { used: number; end: number };
const burstSlots = new Map<string, Slot>();
export function burst(key: string, max: number, code: ErrorCode = 'rate') {
  const now = Date.now();
  if (burstSlots.size >= 4000) {
    for (const [id, slot] of burstSlots) if (slot.end <= now) burstSlots.delete(id);
    if (burstSlots.size >= 4000 && !burstSlots.has(key)) throw new ApiFault(code, 429, undefined, 60);
  }
  const current = burstSlots.get(key);
  if (!current || current.end <= now) burstSlots.set(key, { used: 1, end: now + 60_000 });
  else if (current.used >= max)
    throw new ApiFault(code, 429, undefined, Math.ceil((current.end - now) / 1000));
  else current.used++;
}
export function authPeer(request: Request) {
  return trustedPeer(
    request.headers,
    process.env.VERCEL === '1' || process.env.VERCEL_ENV === 'production'
      ? 'vercel'
      : process.env.VENDIAI_TRUST_CADDY === 'true'
        ? 'caddy'
        : 'none',
  );
}
export function authBurst(request: Request, kind: string, credential: string) {
  burst(`auth:${authPeer(request)}`, 45, 'authLimit');
  if (credential)
    burst(
      `auth:${kind}:${createHash('sha256').update(credential.toLowerCase().slice(0, 254)).digest('base64url')}`,
      kind === 'verify' ? 7 : 6,
      'authLimit',
    );
}
export function dbFault(error: { code?: string; message?: string }) {
  if (error.code === 'P0001' && error.message === 'product_limit') return new ApiFault('productLimit', 409);
  if (error.code === 'P0001' && error.message === 'history_limit') return new ApiFault('historyLimit', 409);
  if (error.code === '42501') return new ApiFault('forbidden', 403);
  return new ApiFault('database', 503);
}
