import { z } from 'zod';
import { localeIds } from './catalog';

export const assistantModes = ['strategy', 'research'] as const;
export type AssistantMode = (typeof assistantModes)[number];
export type AiKind = 'ads' | AssistantMode;
export const assistantLimits = { question: 600, context: 1_200, query: 400, market: 100 } as const;

const unsafe = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/u;
const field = (max: number, min = 0) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !unsafe.test(value));
export const strategyInput = z.strictObject({
  mode: z.literal('strategy'),
  language: z.enum(localeIds),
  question: field(assistantLimits.question, 8),
  context: field(assistantLimits.context),
});
// A conservative check for common accidental disclosures, not a guarantee of anonymization.
const publicTopic = (max: number, min = 0) =>
  field(max, min).refine(
    (text) =>
      !/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}|\+(?:\d[ ().-]*){8,}|\b(?:sk-|sb_secret_|github_pat_|Bearer\s+)[a-z0-9_-]{10,}/iu.test(
        text,
      ),
  );
export const researchInput = z.strictObject({
  mode: z.literal('research'),
  language: z.enum(localeIds),
  query: publicTopic(assistantLimits.query, 8),
  market: publicTopic(assistantLimits.market),
  publicOnly: z.literal(true),
});
export const assistantInput = z.discriminatedUnion('mode', [strategyInput, researchInput]);
export type StrategyInput = z.infer<typeof strategyInput>;
export type ResearchInput = z.infer<typeof researchInput>;

export const strategyPlan = z.strictObject({
  diagnosis: field(580, 1),
  steps: z
    .array(
      z.strictObject({
        title: field(96, 1),
        action: field(420, 1),
        rationale: field(280, 1),
        signal: field(180, 1),
      }),
    )
    .min(1)
    .max(3),
  checks: z.array(field(220, 1)).min(1).max(3),
});
export type StrategyPlan = z.infer<typeof strategyPlan>;

// Only source URLs from provider metadata, never from generated prose. No URL is fetched by VendiAI.
export function publicSource(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 1_800 || /[\u0000-\u0020\u007F\\]/u.test(value))
    return null;
  try {
    const url = new URL(value);
    const host = url.hostname;
    if (
      !value.startsWith('https://') ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host) ||
      /(?:^|\.)(?:localhost|local|internal|lan|home|onion|test|invalid)$/i.test(host)
    )
      return null;
    for (const key of Array.from(url.searchParams.keys())) {
      if (/^(?:utm_.*|gclid|fbclid)$/i.test(key)) url.searchParams.delete(key);
    }
    return url.href;
  } catch {
    return null;
  }
}

export const researchReport = z
  .strictObject({
    blocks: z
      .array(
        z.strictObject({
          text: field(1_800, 1),
          citations: z.array(z.number().int().min(0).max(11)).max(12),
        }),
      )
      .min(1)
      .max(10),
    sources: z
      .array(
        z.strictObject({ url: z.string().refine((url) => publicSource(url) === url), title: field(220, 1) }),
      )
      .min(1)
      .max(12),
    checkedAt: z.iso.datetime(),
  })
  .refine(
    ({ blocks, sources }) =>
      blocks.some((block) => block.citations.length > 0) &&
      blocks.every((block) => block.citations.every((index) => index < sources.length)),
  );
export type ResearchReport = z.infer<typeof researchReport>;

export const assistantResult = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('strategy'), plan: strategyPlan }),
  z.strictObject({ mode: z.literal('research'), report: researchReport }),
]);
export type AssistantResult = z.infer<typeof assistantResult>;
