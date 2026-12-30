import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { contactFields, type ContactFields } from '../owner';

const kidPattern = /^[A-Za-z0-9_-]{1,24}$/;
const ivSize = 12;
const tagSize = 16;
export type VaultKeys = { current: string; keys: ReadonlyMap<string, Buffer> };
export function vaultKeys(raw: string | undefined): VaultKeys | null {
  if (!raw || raw.length > 2048) return null;
  try {
    const { current, keys, ...rest } = JSON.parse(raw);
    if (
      Object.keys(rest).length ||
      typeof current !== 'string' ||
      !kidPattern.test(current) ||
      !keys ||
      typeof keys !== 'object' ||
      Array.isArray(keys)
    )
      return null;
    const entries = Object.entries(keys);
    if (!entries.length || entries.length > 8) return null;
    const ring = new Map<string, Buffer>();
    for (const [id, key] of entries) {
      if (!kidPattern.test(id) || typeof key !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(key)) return null;
      const decoded = Buffer.from(key, 'base64');
      if (decoded.length !== 32 || decoded.toString('base64') !== key) return null;
      ring.set(id, decoded);
    }
    return ring.has(current) ? { current, keys: ring } : null;
  } catch {
    return null;
  }
}
function aad(id: string, keyId: string) {
  return Buffer.from(`vendiai:owner:contact:v1:${id}:${keyId}`, 'utf8');
}
export function encryptContact(ring: VaultKeys, id: string, contact: ContactFields) {
  const keyId = ring.current;
  const key = ring.keys.get(keyId);
  if (!key) throw new Error('vault unavailable');
  const iv = randomBytes(ivSize);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: tagSize });
  cipher.setAAD(aad(id, keyId));
  const input = JSON.stringify(contactFields.parse(contact));
  const encrypted = Buffer.concat([cipher.update(input, 'utf8'), cipher.final()]);
  return { keyId, ciphertext: Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url') };
}
export function decryptContact(ring: VaultKeys, id: string, keyId: string, ciphertext: string) {
  const key = ring.keys.get(keyId);
  if (!key || !/^[A-Za-z0-9_-]{40,4096}$/.test(ciphertext)) throw new Error('vault record unreadable');
  const payload = Buffer.from(ciphertext, 'base64url');
  if (payload.toString('base64url') !== ciphertext) throw new Error('vault record unreadable');
  const decipher = createDecipheriv('aes-256-gcm', key, payload.subarray(0, ivSize), {
    authTagLength: tagSize,
  });
  decipher.setAAD(aad(id, keyId));
  decipher.setAuthTag(payload.subarray(ivSize, ivSize + tagSize));
  const text = Buffer.concat([decipher.update(payload.subarray(ivSize + tagSize)), decipher.final()]);
  return contactFields.parse(JSON.parse(text.toString('utf8')));
}
