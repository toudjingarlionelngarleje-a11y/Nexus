import qrcode from 'qrcode-generator';

export const totpIssuer = 'VendiAI';
export const totpSeedPattern = /^[A-Z2-7]{16,128}$/;

export function enrollmentQr(value: unknown, secret: string): string | null {
  if (typeof value !== 'string' || value.length > 2048 || !totpSeedPattern.test(secret)) return null;
  try {
    const uri = new URL(value);
    if (
      uri.protocol !== 'otpauth:' ||
      uri.host !== 'totp' ||
      uri.pathname.length < 2 ||
      uri.username ||
      uri.password ||
      uri.hash
    )
      return null;
    for (const [name, expected] of Object.entries({ secret, issuer: totpIssuer })) {
      const values = uri.searchParams.getAll(name);
      if (values.length !== 1 || values[0] !== expected) return null;
    }
    for (const [name, expected] of Object.entries({ algorithm: 'SHA1', digits: '6', period: '30' })) {
      const values = uri.searchParams.getAll(name);
      if (values.length && (values.length !== 1 || values[0] !== expected)) return null;
    }

    // GoTrue's SVG can exceed hundreds of KB. Encode its verified enrollment URI
    // into a compact GIF with a four-module quiet zone. No network or secret logs.
    const qr = qrcode(0, 'M');
    qr.addData(uri.href, 'Byte');
    qr.make();
    const image = qr.createDataURL(4, 16);
    return image.length <= 32_000 ? image : null;
  } catch {
    return null; // The same key remains available for manual setup.
  }
}
