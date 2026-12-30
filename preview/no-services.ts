// State of the actual pages without configured services. No mock user, database or generated ads.
import { plans, platformIds } from '@/lib/catalog';
import { sanitizeSearch, uidSchema } from '@/lib/domain';

export async function getWorkspace() {
  return {
    user: null,
    db: null,
    profile: null,
    plan: plans.free,
    caps: Object.values(plans),
    ready: false,
    ai: false,
    research: false,
  };
}
export function supabaseConfig() {
  return null;
}
// Aucune base dans l’aperçu : les pages n’appellent ces fonctions que si `db` existe.
export async function ownerGate() {
  return { state: 'none' as const };
}
export async function dashboardDisplay() {
  return null;
}
export async function verifiedAccount() {
  return null;
}
export function listFilter(params: Record<string, string | undefined>) {
  const candidate = Number(params.page);
  return {
    q: sanitizeSearch(params.q),
    platform: platformIds.find((id) => id === params.platform) ?? '',
    page: Number.isInteger(candidate) && candidate > 0 ? Math.min(candidate, 150) : 1,
  };
}
export function safeId(input: unknown) {
  const result = uidSchema.safeParse(input);
  return result.success ? result.data : null;
}
const unavailable = (): never => {
  throw new Error('Services hébergés indisponibles dans le fichier local');
};
export {
  unavailable as readMetrics,
  unavailable as recentAds,
  unavailable as productChoices,
  unavailable as readProducts,
  unavailable as readAds,
};
export const adFields = '';
