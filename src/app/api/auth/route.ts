import { authInput } from '@/lib/domain';
import { guardAccount, guardAuth } from '@/lib/server/auth-guard';
import { ApiFault, authBurst, handle, ok, readJson, requireOrigin } from '@/lib/server/http';
import { supabaseServer } from '@/lib/server/supabase';

function authFault(error: { status?: number }) {
  if (error.status === 429) return new ApiFault('authLimit', 429, undefined, 60);
  return new ApiFault('auth', 400);
}
export function POST(request: Request) {
  return handle(async () => {
    const config = requireOrigin(request);
    const input = authInput.safeParse(await readJson(request, 4096));
    if (!input.success) throw new ApiFault('invalid', 400);
    const fields = input.data;
    if (
      (fields.kind === 'google' && !config.google) ||
      ((fields.kind === 'phone' || fields.kind === 'verify') && !config.phone)
    )
      throw new ApiFault('feature', 403);
    if (fields.kind !== 'logout' && fields.kind !== 'logoutAll' && fields.kind !== 'updatePassword') {
      const identity = 'email' in fields ? fields.email : 'phone' in fields ? fields.phone : '';
      authBurst(request, fields.kind, identity);
      await guardAuth(request, fields.kind, identity);
    }
    const db = await supabaseServer();
    if (!db) throw new ApiFault('notConfigured', 503);
    const auth = db.auth;
    const callback = `${config.site}/auth/callback`;
    switch (fields.kind) {
      case 'login': {
        const { error } = await auth.signInWithPassword({ email: fields.email, password: fields.password });
        if (error) throw authFault(error);
        return ok({ result: 'signedIn' });
      }
      case 'register': {
        const { data, error } = await auth.signUp({
          email: fields.email,
          password: fields.password,
          options: { emailRedirectTo: callback, data: { display_name: fields.display_name } },
        });
        if (error && (error.status === 429 || (error.status ?? 0) >= 500)) throw authFault(error);
        // Never reveal whether an address is already registered.
        return ok({ result: data.session ? 'signedIn' : 'mail' });
      }
      case 'reset': {
        const { error } = await auth.resetPasswordForEmail(fields.email, {
          redirectTo: `${callback}?flow=recovery`,
        });
        if (error && (error.status === 429 || (error.status ?? 0) >= 500)) throw authFault(error);
        return ok({ result: 'mail' });
      }
      case 'google': {
        const { data, error } = await auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: callback, skipBrowserRedirect: true },
        });
        if (error || !data.url || new URL(data.url).origin !== config.url) throw new ApiFault('auth', 400);
        return ok({ result: 'redirect', url: data.url });
      }
      case 'phone': {
        const { error } = await auth.signInWithOtp({ phone: fields.phone });
        if (error) throw authFault(error);
        return ok({ result: 'verify' });
      }
      case 'verify': {
        const { error } = await auth.verifyOtp({ phone: fields.phone, token: fields.code, type: 'sms' });
        if (error) throw authFault(error);
        return ok({ result: 'signedIn' });
      }
      case 'updatePassword': {
        const { data, error } = await auth.getUser();
        if (error || !data.user) throw new ApiFault('noAuth', 401);
        authBurst(request, fields.kind, data.user.id);
        await guardAccount(db, 'password');
        const { error: changeError } = await auth.updateUser({ password: fields.password });
        if (changeError) throw authFault(changeError);
        return ok({ result: 'changed' });
      }
      case 'logout':
      case 'logoutAll': {
        if (fields.kind === 'logoutAll') {
          const { data, error } = await auth.getUser();
          if (error || !data.user) throw new ApiFault('noAuth', 401);
        }
        const { error } = await auth.signOut({ scope: fields.kind === 'logoutAll' ? 'global' : 'local' });
        if (error) throw authFault(error);
        return ok({ result: 'signedOut' });
      }
    }
  });
}
