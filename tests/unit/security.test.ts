import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authFingerprint, trustedPeer } from '../../src/lib/server/auth-fingerprints';

test('le budget réseau ignore les en-têtes non fiables et groupe IPv6 par /64', () => {
  const h = new Headers({
    'x-forwarded-for': '192.0.2.100, 192.0.2.200',
    'x-vercel-forwarded-for': '198.51.100.7',
  });
  assert.equal(trustedPeer(h, 'none'), 'shared');
  assert.equal(trustedPeer(h, 'caddy'), 'ipv4:192.0.2.200');
  assert.equal(trustedPeer(h, 'vercel'), 'ipv4:198.51.100.7');
  h.set('x-vercel-forwarded-for', '2001:db8:0:0:1:2:3:4');
  const first = trustedPeer(h, 'vercel');
  assert.equal(first, 'ipv6:2001:db8:0:0/64');
  h.set('x-vercel-forwarded-for', '2001:0DB8::42');
  assert.equal(trustedPeer(h, 'vercel'), first);
  h.set('x-vercel-forwarded-for', '2001:db8:1::42');
  assert.notEqual(trustedPeer(h, 'vercel'), first);
  h.set('x-vercel-forwarded-for', '::ffff:198.51.100.7');
  assert.equal(trustedPeer(h, 'vercel'), 'ipv4:198.51.100.7');
  for (const invalid of ['1.2.3.4, 8.8.8.8', 'not-an-address', 'fe80::1%eth0', '192.0.2.20:443']) {
    h.set('x-vercel-forwarded-for', invalid);
    assert.equal(trustedPeer(h, 'vercel'), 'shared');
  }
});

test('empreintes secrètes séparées par usage et sans identifiants en clair', () => {
  const key = 'local-test-secret';
  const a = authFingerprint(key, 'credential', ' TEST@example.test ');
  assert.match(a, /^[a-f0-9]{64}$/);
  assert.equal(a, authFingerprint(key, 'credential', 'test@example.test'));
  assert.notEqual(a, authFingerprint(key, 'peer', 'test@example.test'));
  assert.notEqual(a, authFingerprint('other-local-secret', 'credential', 'test@example.test'));
});
