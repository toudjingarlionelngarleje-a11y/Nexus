import { uidSchema } from '@/lib/domain';
import { mfaInput, type MfaEnrollment } from '@/lib/owner';
import { guardAccount } from '@/lib/server/auth-guard';
import { ApiFault, burst, handle, ok, readJson, requireAccount, requireOrigin } from '@/lib/server/http';
import { ownerGate } from '@/lib/server/owner';
import { enrollmentQr, totpIssuer, totpSeedPattern } from '@/lib/server/totp-qr';

function mfaError(error: { status?: number }) {
  return error.status === 429 ? new ApiFault('authLimit', 429, undefined, 60) : new ApiFault('auth', 400);
}
export function POST(request: Request) {
  return handle(async () => {
    requireOrigin(request);
    const { db, user } = await requireAccount();
    if (user.is_anonymous || !user.email_confirmed_at) throw new ApiFault('forbidden', 403);
    burst(`mfa:${user.id}`, 8, 'authLimit');
    const input = mfaInput.safeParse(await readJson(request, 1024));
    if (!input.success) throw new ApiFault('invalid', 400);
    await guardAccount(db, 'mfa');
    const { data, error } = await db.auth.mfa.listFactors();
    if (error) throw mfaError(error);
    const gate = await ownerGate(db);
    if (input.data.kind === 'enroll') {
      // No in-app reset or replacement of a verified factor. Enroll before binding the owner.
      if (gate.state !== 'none' || data.all.some((factor) => factor.status === 'verified'))
        throw new ApiFault('forbidden', 403);
      const result = await db.auth.mfa.enroll({ factorType: 'totp', issuer: totpIssuer });
      if (result.error) throw mfaError(result.error);
      const { id, totp } = result.data;
      if (!uidSchema.safeParse(id).success || !totpSeedPattern.test(totp.secret))
        throw new ApiFault('auth', 400);
      const qr = enrollmentQr(totp.uri, totp.secret);
      return ok<MfaEnrollment>({ factorId: id, secret: totp.secret, qr });
    }
    const { factorId, code } = input.data;
    const factor = data.all.find((item) => item.id === factorId && item.factor_type === 'totp');
    if (
      !factor ||
      (gate.state !== 'none' && gate.factorId !== factorId) ||
      (factor.status !== 'verified' && data.all.some((item) => item.status === 'verified'))
    )
      throw new ApiFault('forbidden', 403);
    const result = await db.auth.mfa.challengeAndVerify({ factorId, code });
    if (result.error) throw mfaError(result.error);
    // The SDK updates HttpOnly cookies. The JWTs and OTP never go back to the page.
    const fresh = await ownerGate(db);
    return ok({ verified: true, ownerActive: fresh.state === 'active' });
  });
}
