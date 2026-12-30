import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { PAGE_SIZE, plans, platformIds, type Plan, type PlanLimits, type Platform } from '../catalog';
import {
  escapeLike,
  sanitizeSearch,
  uidSchema,
  type AdRecord,
  type Product,
  type ProductBrief,
} from '../domain';
import { aiConfig, supabaseConfig } from './env';
import { verifiedAccount, type UserDb } from './supabase';

type Profile = { display_name: string };
export const getWorkspace = cache(async () => {
  const config = supabaseConfig();
  if (!config)
    return {
      user: null,
      db: null,
      profile: null,
      plan: plans.free as PlanLimits,
      caps: Object.values(plans) as PlanLimits[],
      ready: false,
      ai: false,
      research: false,
    };
  const account = await verifiedAccount();
  if (!account) redirect('/connexion');
  const { db, user } = account;
  const [profile, subscription, caps] = await Promise.all([
    db.from('profiles').select('display_name').eq('user_id', user.id).maybeSingle(),
    db.from('subscriptions').select('plan,status,active_until').eq('user_id', user.id).maybeSingle(),
    db.from('plan_limits').select('id,monthly_generations,history_limit,product_limit'),
  ]);
  const available = (caps.data ?? []) as PlanLimits[];
  const ready = Boolean(
    !profile.error && profile.data && !subscription.error && !caps.error && available.length,
  );
  const entitlement = subscription.data;
  const active =
    entitlement?.status === 'active' &&
    (!entitlement.active_until || Date.parse(entitlement.active_until) > Date.now());
  const plan =
    available.find(({ id }) => id === (active ? (entitlement.plan as Plan) : 'free')) ?? plans.free;
  const engine = ready ? aiConfig() : null;
  return {
    user,
    db,
    profile: profile.data as Profile | null,
    plan,
    caps: available.length ? available : Object.values(plans),
    ready,
    ai: engine !== null,
    research: engine?.webSearch === true,
  };
});

export const productFields = 'id,name,description,price,features,image_path,created_at,updated_at';
export const adFields =
  'id,variant,platform,language,product_name,title,intro,body,cta,hashtags,created_at,updated_at';
export const imageBucket = 'product-images';
export type ListFilter = { q: string; platform: Platform | ''; page: number };
export type Listing<T> = { items: T[]; total: number; error: boolean };
export type Search = Record<string, string | string[] | undefined>;
export function listFilter(params: Search): ListFilter {
  const candidate = Number(typeof params.page === 'string' ? params.page : 1);
  return {
    q: sanitizeSearch(params.q),
    page: Number.isInteger(candidate) && candidate > 0 ? Math.min(candidate, 150) : 1,
    platform: platformIds.find((platform) => platform === params.platform) ?? '',
  };
}

export async function readProducts(db: UserDb, owner: string, filter: ListFilter): Promise<Listing<Product>> {
  let query = db.from('products').select(productFields, { count: 'exact' }).eq('owner_id', owner);
  if (filter.q) query = query.ilike('name', `%${escapeLike(filter.q)}%`);
  const from = (filter.page - 1) * PAGE_SIZE;
  const result = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, from + PAGE_SIZE - 1);
  const products = (result.data ?? []) as (Product & { image_path: string | null })[];
  return {
    items: products.map(({ image_path, ...item }) => ({
      ...item,
      image_url: image_path
        ? `/api/products/${encodeURIComponent(item.id)}/image?rev=${encodeURIComponent(item.updated_at)}`
        : null,
    })),
    total: result.count ?? 0,
    error: !!result.error,
  };
}

export async function readAds(db: UserDb, owner: string, filter: ListFilter): Promise<Listing<AdRecord>> {
  let query = db.from('ads').select(adFields, { count: 'exact' }).eq('owner_id', owner);
  if (filter.platform) query = query.eq('platform', filter.platform);
  if (filter.q) {
    const pattern = `%${escapeLike(filter.q)}%`;
    query = query.or(`title.ilike.${pattern},product_name.ilike.${pattern}`);
  }
  const from = (filter.page - 1) * PAGE_SIZE;
  const result = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(from, from + PAGE_SIZE - 1);
  return { items: (result.data ?? []) as AdRecord[], total: result.count ?? 0, error: !!result.error };
}

export async function recentAds(db: UserDb, owner: string) {
  const { data, error } = await db
    .from('ads')
    .select('id,title,platform,language,created_at')
    .eq('owner_id', owner)
    .order('created_at', { ascending: false })
    .limit(3);
  return {
    items: (data ?? []) as Pick<AdRecord, 'id' | 'title' | 'platform' | 'language' | 'created_at'>[],
    error: !!error,
  };
}

export async function readMetrics(db: UserDb) {
  const { data, error } = await db.rpc('vendiai_workspace_stats');
  if (error || !data) return null;
  return data as { products: number; saved: number; generated: number; used: number };
}
export async function productChoices(db: UserDb, owner: string) {
  const { data, error } = await db
    .from('products')
    .select('id,name')
    .eq('owner_id', owner)
    .order('name')
    .limit(350);
  return { items: (data ?? []) as Pick<ProductBrief, 'id' | 'name'>[], error: !!error };
}
export function safeId(value: unknown) {
  const result = uidSchema.safeParse(value);
  return result.success ? result.data : undefined;
}
