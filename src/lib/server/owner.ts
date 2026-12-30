import 'server-only';
import { displaySettings, ownerGateSchema } from '../owner';
import { ApiFault } from './http';
import type { UserDb } from './supabase';

export async function ownerGate(db: UserDb) {
  const { data, error } = await db.rpc('vendiai_owner_gate');
  const gate = ownerGateSchema.safeParse(data);
  if (!error && gate.success) return gate.data;
  return { state: 'none' } as const;
}
export async function dashboardDisplay(db: UserDb) {
  const { data } = await db.rpc('vendiai_dashboard_display');
  const display = displaySettings.safeParse(data);
  return display.success ? display.data : null;
}
export function ownerFault(error: { code?: string; message?: string }) {
  switch (error.code) {
    case '42501':
      return new ApiFault('ownerMfa', 403);
    case '54000':
      return error.message === 'owner_contact_limit'
        ? new ApiFault('contactLimit', 409)
        : new ApiFault('rate', 429, undefined, 60);
    case 'P0002':
      return new ApiFault('notFound', 404);
    case '22023':
    case '23514':
    case '23502':
      return new ApiFault('invalid', 400);
    default:
      return new ApiFault('database', 503);
  }
}
