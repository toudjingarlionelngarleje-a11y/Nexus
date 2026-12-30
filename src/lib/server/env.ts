import 'server-only';

function origin(value: string | undefined) {
  try {
    const url = new URL(value ?? '');
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (
      (url.protocol === 'https:' || (loopback && url.protocol === 'http:')) &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash
    )
      return url.origin;
  } catch {
    /* missing or invalid */
  }
  return null;
}
function limit(value: string | undefined, fallback: number, max: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= max ? parsed : fallback;
}
export function supabaseConfig() {
  const url = origin(process.env.SUPABASE_URL);
  const site = origin(process.env.VENDIAI_SITE_URL);
  const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  let elevated = key?.startsWith('sb_secret_') ?? false;
  if (key?.split('.').length === 3) {
    try {
      elevated ||=
        JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')).role === 'service_role';
    } catch {
      /* new publishable keys are opaque */
    }
  }
  return url && key && site && !elevated
    ? {
        url,
        key,
        site,
        secure: site.startsWith('https:'),
        google: process.env.VENDIAI_AUTH_GOOGLE === 'true',
        phone: process.env.VENDIAI_AUTH_PHONE === 'true',
      }
    : null;
}
export function aiConfig() {
  // The existing Vercel project may have the replacement key saved under its original sensitive name.
  // Vercel does not rename sensitive variables. Keep the standard name preferred and the alias server-only.
  const apiKey =
    process.env.OPENAI_API_KEY?.trim() ||
    (process.env.VERCEL_ENV === 'production' ? process.env.Open_Key?.trim() : undefined);
  const secret = process.env.SUPABASE_SECRET_KEY?.trim();
  const supabase = supabaseConfig();
  const model = process.env.OPENAI_MODEL?.trim() || 'gpt-6-luna';
  const strategy = process.env.OPENAI_REASONING_MODEL?.trim() || 'gpt-6.2-sol';
  const research = process.env.OPENAI_SEARCH_MODEL?.trim() || 'gpt-6-luna';
  const webSearch = process.env.VENDIAI_AI_WEB_SEARCH === 'true';
  const provider = process.env.VENDIAI_AI_PROVIDER?.trim() || 'openai';
  if (
    !apiKey ||
    !secret ||
    !supabase ||
    provider !== 'openai' ||
    [model, strategy, research].some((name) => !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/.test(name))
  )
    return null;
  return {
    apiKey,
    secret,
    supabaseUrl: supabase.url,
    model,
    strategy,
    research,
    webSearch,
    provider,
    daily: limit(process.env.VENDIAI_AI_DAILY_LIMIT, 100, 2000),
    parallel: limit(process.env.VENDIAI_AI_MAX_PARALLEL, 4, 20),
  };
}
