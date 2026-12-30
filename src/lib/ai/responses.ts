import { z } from 'zod';
import { ProviderFault } from './provider';

const part = z.object({
  type: z.string(),
  text: z.string().optional(),
  annotations: z.array(z.unknown()).max(96).nullish(),
});
const envelope = z.object({
  status: z.literal('completed'),
  output: z
    .array(
      z.object({
        type: z.string(),
        status: z.string().nullish(),
        role: z.string().nullish(),
        phase: z.string().nullish(),
        content: z.array(part).max(32).nullish(),
        action: z.unknown().optional(),
      }),
    )
    .min(1)
    .max(64),
  usage: z.object({ input_tokens: z.unknown().optional(), output_tokens: z.unknown().optional() }).nullish(),
});
const maxWireBytes = 512 * 1024;
const tokenCount = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 2_000_000
    ? value
    : undefined;
export type OutputPart = { text: string; annotations: unknown[] };

async function boundedJson(response: Response) {
  const declared = Number(response.headers.get('content-length'));
  if (!response.body || declared > maxWireBytes) {
    void response.body?.cancel().catch(() => {});
    throw new ProviderFault('shape');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maxWireBytes) {
        void reader.cancel().catch(() => {});
        throw new ProviderFault('shape');
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch {
    throw new ProviderFault('shape');
  } finally {
    reader.releaseLock();
  }
}

export function structured(name: string, schema: object) {
  return { format: { type: 'json_schema', name, strict: true, schema } } as const;
}
export function strictObject(properties: Record<string, object>) {
  return {
    type: 'object',
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  } as const;
}
export const textField = { type: 'string' } as const;
export const languageNames = { fr: 'French', en: 'English', ar: 'Modern Standard Arabic' } as const;
export function reasoningFor(model: string, effort: 'low' | 'medium') {
  // Non-reasoning models (such as gpt-4.1-mini) must not receive this parameter.
  return /^(?:gpt-[56](?:[.-]|$)|o[134](?:[.-]|$))/.test(model) ? { reasoning: { effort } } : {};
}
export function parseStructured(parts: OutputPart[]) {
  const text = parts.map((item) => item.text).join('');
  if (!text || text.length > 16_000) throw new ProviderFault('shape');
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ProviderFault('shape');
  }
}

export class ResponsesClient {
  constructor(
    private readonly key: string,
    private readonly transport: typeof fetch = fetch,
  ) {}
  async complete(model: string, request: Record<string, unknown>, timeoutMs: number) {
    let response: Response;
    try {
      response = await this.transport('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.key}` },
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({ ...request, model, store: false }),
      });
    } catch {
      throw new ProviderFault('network');
    }
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw new ProviderFault('network');
    }
    const decoded = envelope.safeParse(await boundedJson(response));
    if (!decoded.success) throw new ProviderFault('shape');
    const messages = decoded.data.output.filter(
      (item) =>
        item.type === 'message' &&
        item.role === 'assistant' &&
        item.phase !== 'commentary' &&
        (item.status == null || item.status === 'completed'),
    );
    const final = messages.findLast((item) => item.phase === 'final_answer') ?? messages.at(-1);
    if (!final?.content) throw new ProviderFault('shape');
    if (final.content.some((item) => item.type === 'refusal')) throw new ProviderFault('refused');
    const parts = final.content.flatMap((item): OutputPart[] =>
      item.type === 'output_text' && item.text
        ? [{ text: item.text, annotations: item.annotations ?? [] }]
        : [],
    );
    if (!parts.length) throw new ProviderFault('shape');
    const didSearch = decoded.data.output.some(
      (item) =>
        item.type === 'web_search_call' &&
        item.status === 'completed' &&
        (item.action == null ||
          (typeof item.action === 'object' && 'type' in item.action && item.action.type === 'search')),
    );
    return {
      parts,
      didSearch,
      inputTokens: tokenCount(decoded.data.usage?.input_tokens),
      outputTokens: tokenCount(decoded.data.usage?.output_tokens),
    };
  }
}
