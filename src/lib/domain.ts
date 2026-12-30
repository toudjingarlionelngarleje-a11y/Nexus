import { z } from 'zod';
import {
  localeIds,
  objectiveIds,
  platformIds,
  styleIds,
  toneIds,
  type AdStyle,
  type Locale,
  type Platform,
} from './catalog';

const unsafeControls = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/u;
function text(max: number, min = 0) {
  return z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !unsafeControls.test(value));
}
export const uidSchema = z.uuid();
const draftFields = {
  productName: text(120),
  price: text(48),
  description: text(1000),
  features: text(600),
  audience: text(180),
  objective: z.enum(objectiveIds),
  platform: z.enum(platformIds),
  language: z.enum(localeIds),
  tone: z.enum(toneIds),
};
export const draftSchema = z.strictObject(draftFields);
export const briefSchema = z.strictObject({
  ...draftFields,
  productName: text(120, 1),
  description: text(1000, 1),
});
export type Brief = z.infer<typeof briefSchema>;
export const newBrief = (language: Locale): Brief => ({
  productName: '',
  price: '',
  description: '',
  features: '',
  audience: '',
  objective: 'present',
  platform: 'facebook',
  language,
  tone: 'professional',
});
export const generationInput = z.strictObject({
  brief: briefSchema,
  avoidTitles: z.array(text(150, 1)).max(3).default([]),
});

const tag = text(43, 1)
  .transform((value) => value.replace(/^#/, ''))
  .pipe(
    z
      .string()
      .min(1)
      .max(42)
      .regex(/^[\p{L}\p{N}\p{M}_]+$/u),
  );
export const adContentSchema = z.strictObject({
  title: text(150, 1),
  intro: text(350, 1),
  body: text(1200, 1),
  cta: text(250, 1),
  hashtags: z.array(tag).max(8),
});
export const variantSetSchema = z.strictObject({
  professional: adContentSchema,
  catchy: adContentSchema,
  persuasive: adContentSchema,
});
export type AdContent = z.infer<typeof adContentSchema>;
export type VariantSet = z.infer<typeof variantSetSchema>;
export type Usage = { used: number; limit: number };
export type GenerateResult = { id: string; variants: VariantSet; usage: Usage };
export const saveAdSchema = z.strictObject({
  generation_id: uidSchema,
  variant: z.enum(styleIds),
  platform: z.enum(platformIds),
  language: z.enum(localeIds),
  product_name: text(120, 1),
  ...adContentSchema.shape,
});
export const productInput = z.strictObject({
  name: text(120, 1),
  price: text(48),
  description: text(1000),
  features: text(600),
});
export const profileInput = z.strictObject({ display_name: text(80, 1) });
export type ProductFormFields = z.infer<typeof productInput>;
export type ProductBrief = ProductFormFields & { id: string };
export type Product = ProductBrief & {
  image_url?: string | null;
  created_at: string;
  updated_at: string;
};
export type AdRecord = AdContent & {
  id: string;
  variant: AdStyle;
  platform: Platform;
  language: Locale;
  product_name: string;
  created_at: string;
  updated_at: string;
};

const email = z.email().trim().max(254);
export const PASSWORD_MIN = 12;
const newPassword = z
  .string()
  .min(PASSWORD_MIN)
  .max(72)
  .refine((value) => new TextEncoder().encode(value).byteLength <= 72);
const phone = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/);
export const authInput = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('login'), email, password: z.string().min(1).max(128) }),
  z.strictObject({ kind: z.literal('register'), display_name: text(80, 1), email, password: newPassword }),
  z.strictObject({ kind: z.literal('reset'), email }),
  z.strictObject({ kind: z.literal('phone'), phone }),
  z.strictObject({
    kind: z.literal('verify'),
    phone,
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/),
  }),
  z.strictObject({ kind: z.literal('google') }),
  z.strictObject({ kind: z.literal('updatePassword'), password: newPassword }),
  z.strictObject({ kind: z.literal('logout') }),
  z.strictObject({ kind: z.literal('logoutAll') }),
]);
export const errorCodes = [
  'invalid',
  'tooLarge',
  'noAuth',
  'notConfigured',
  'forbidden',
  'notFound',
  'auth',
  'authLimit',
  'feature',
  'database',
  'quota',
  'rate',
  'budget',
  'capacity',
  'ai',
  'aiUnsafe',
  'aiSources',
  'productLimit',
  'historyLimit',
  'ownerMfa',
  'ownerKey',
  'contactLimit',
  'image',
  'network',
  'unknown',
] as const;
export type ErrorCode = (typeof errorCodes)[number];

export function asAdText(ad: AdContent) {
  return [ad.title, ad.intro, ad.body, ad.cta, ad.hashtags.map((tag) => `#${tag}`).join(' ')]
    .filter(Boolean)
    .join('\n\n');
}
export function escapeLike(query: string) {
  return query.replace(/[\\%_]/g, '\\$&');
}
export function sanitizeSearch(query: string | string[] | undefined) {
  // Avoid PostgREST filter grammar metacharacters without dropping Arabic or accents.
  return typeof query === 'string'
    ? query
        .replace(/[(),"'\\\u0000-\u001F\u007F]/g, ' ')
        .trim()
        .slice(0, 100)
    : '';
}
