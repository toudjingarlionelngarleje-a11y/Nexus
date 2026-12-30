'use client';

import { asAdText, errorCodes, type AdContent, type ErrorCode, type Usage } from './domain';

export type Result<T> = { ok: true; data: T } | { ok: false; code: ErrorCode; usage?: Usage };
export async function mutate<T>(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  body?: unknown,
): Promise<Result<T>> {
  try {
    const isForm = body instanceof FormData;
    const request = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      ...(body === undefined
        ? {}
        : isForm
          ? { body }
          : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
    });
    const wire = (await request.json().catch(() => null)) as Result<T> | null;
    if (wire && request.ok && wire.ok === true) return wire;
    if (wire && wire.ok === false && errorCodes.includes(wire.code)) return wire;
    return { ok: false, code: request.status === 413 ? 'tooLarge' : 'unknown' };
  } catch {
    return { ok: false, code: 'network' };
  }
}
export function draftKey(scope: string) {
  return `vendiai:brief:v1:${scope}`;
}
export function discardDraft(scope: string) {
  try {
    sessionStorage.removeItem(draftKey(scope));
  } catch {
    /* browser preference */
  }
}

export async function deliverText(mode: 'copy' | 'share', ad: AdContent) {
  const text = asAdText(ad);
  if (mode === 'share' && navigator.share) {
    try {
      await navigator.share({ text });
      return 'common.shared' as const;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return null;
    }
  }
  const message = await copyText(text);
  return mode === 'share' && message === 'common.copied' ? ('common.shareCopy' as const) : message;
}

export async function copyText(text: string) {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else throw new Error('clipboard unavailable');
  } catch {
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const input = document.createElement('textarea');
    input.value = text;
    input.readOnly = true;
    input.className = 'clipboard-fallback';
    try {
      const target = active?.closest('dialog[open]') ?? document.body;
      target.append(input);
      input.select();
      if (!document.execCommand('copy')) return 'common.copyFail' as const;
    } catch {
      return 'common.copyFail' as const;
    } finally {
      input.remove();
      active?.focus();
    }
  }
  return 'common.copied' as const;
}
