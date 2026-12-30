export const platformIds = ['facebook', 'instagram', 'tiktok', 'whatsapp', 'linkedin'] as const;
export type Platform = (typeof platformIds)[number];
export const platforms = [
  { id: 'facebook', label: 'Facebook' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'linkedin', label: 'LinkedIn' },
] as const satisfies ReadonlyArray<{ id: Platform; label: string }>;
export function platformName(key: Platform) {
  return platforms.find(({ id }) => id === key)?.label ?? key;
}

export const localeIds = ['fr', 'en', 'ar'] as const;
export type Locale = (typeof localeIds)[number];
export const locales = [
  { id: 'fr', label: 'Français', direction: 'ltr' },
  { id: 'en', label: 'English', direction: 'ltr' },
  { id: 'ar', label: 'العربية', direction: 'rtl' },
] as const satisfies ReadonlyArray<{ id: Locale; label: string; direction: 'ltr' | 'rtl' }>;
export const localeCookie = 'vendiai_lang';
export function asLocale(input: unknown): Locale {
  return localeIds.find((id) => id === input) ?? 'fr';
}
export function direction(locale: Locale) {
  return locale === 'ar' ? 'rtl' : 'ltr';
}

export const objectiveIds = ['present', 'attract', 'offer', 'launch', 'discount', 'brand'] as const;
export const toneIds = ['professional', 'modern', 'elegant', 'persuasive', 'creative'] as const;
export const styleIds = ['professional', 'catchy', 'persuasive'] as const;
export type AdStyle = (typeof styleIds)[number];

export const planIds = ['free', 'premium', 'business'] as const;
export type Plan = (typeof planIds)[number];
export type PlanLimits = {
  id: Plan;
  monthly_generations: number;
  history_limit: number;
  product_limit: number;
};
export const plans: Record<Plan, PlanLimits & { price: number }> = {
  free: { id: 'free', price: 0, monthly_generations: 10, history_limit: 20, product_limit: 8 },
  premium: { id: 'premium', price: 2000, monthly_generations: 100, history_limit: 250, product_limit: 100 },
  business: {
    id: 'business',
    price: 5000,
    monthly_generations: 300,
    history_limit: 1500,
    product_limit: 350,
  },
};
export const PAGE_SIZE = 12;
export const IMAGE_BYTES = 5 * 1024 * 1024;
export const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
