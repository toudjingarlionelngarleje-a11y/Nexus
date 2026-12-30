import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

export type TrustedProxy = 'vercel' | 'caddy' | 'none';
export function trustedPeer(headers: Headers, proxy: TrustedProxy) {
  // These headers are only trusted when the deployment terminates traffic at the named proxy.
  const address =
    proxy === 'vercel'
      ? headers.get('x-vercel-forwarded-for')?.trim()
      : proxy === 'caddy'
        ? headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
        : null;
  if (!address || address.length > 45) return 'shared';
  if (isIP(address) === 4) return `ipv4:${address}`;
  if (isIP(address) !== 6 || address.includes('%')) return 'shared';
  const canonical = new URL(`http://[${address}]/`).hostname.slice(1, -1);
  const [left, right] = canonical.split('::');
  const before = left ? left.split(':') : [];
  const after = right ? right.split(':') : [];
  const words =
    right !== undefined
      ? [...before, ...Array<string>(8 - before.length - after.length).fill('0'), ...after]
      : before;
  if (words.slice(0, 5).every((word) => word === '0') && words[5] === 'ffff') {
    const hi = Number.parseInt(words[6], 16);
    const lo = Number.parseInt(words[7], 16);
    return `ipv4:${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  // Reduce the ability to change the bucket by rotating only the host part of an IPv6 address.
  return `ipv6:${words.slice(0, 4).join(':')}/64`;
}
export function authFingerprint(secret: string, purpose: 'peer' | 'credential', value: string) {
  return createHmac('sha256', secret)
    .update('vendiai:auth-limit:v1\0')
    .update(purpose)
    .update('\0')
    .update(value.trim().toLowerCase())
    .digest('hex');
}
