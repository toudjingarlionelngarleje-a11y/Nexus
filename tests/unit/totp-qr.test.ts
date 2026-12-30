import assert from 'node:assert/strict';
import { test } from 'node:test';
import { enrollmentQr, totpIssuer } from '../../src/lib/server/totp-qr';

const testSeed = 'JBSWY3DPEHPK3PXP';
const uri = `otpauth://totp/VendiAI:qr-test%40example.test?algorithm=SHA1&digits=6&issuer=${totpIssuer}&period=30&secret=${testSeed}`;

test('enrollment renders a compact raster QR from the validated TOTP URI', () => {
  const image = enrollmentQr(uri, testSeed);
  assert.ok(image && image.length < 10_000);
  assert.match(image, /^data:image\/gif;base64,[A-Za-z0-9+/=]+$/);
  const bytes = Buffer.from(image.slice('data:image/gif;base64,'.length), 'base64');
  assert.equal(bytes.subarray(0, 3).toString('ascii'), 'GIF');
  assert.equal(bytes.readUInt16LE(6), bytes.readUInt16LE(8));
  assert.ok(bytes.readUInt16LE(6) >= 116);
});

test('enrollment offers manual setup if the provider URI is missing, oversized or inconsistent', () => {
  for (const value of [
    undefined,
    '',
    uri + 'A'.repeat(2048),
    uri.replace('otpauth://totp/', 'https://totp/'),
    uri.replace('otpauth://totp/', 'otpauth://hotp/'),
    uri.replace('issuer=VendiAI', 'issuer=Wrong'),
    uri.replace('digits=6', 'digits=8'),
    uri + '&period=30',
    uri + '&secret=' + testSeed,
  ])
    assert.equal(enrollmentQr(value, testSeed), null);
  assert.equal(enrollmentQr(uri, 'JBSWY3DPEHPK3PXQ'), null);
});
