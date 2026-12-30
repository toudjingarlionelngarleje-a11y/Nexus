import 'server-only';
import type { AiKind } from '../assistant';
import { OpenAIProvider } from '../ai/openai';
import { OpenAIAssistant } from '../ai/openai-assistant';
import { ProviderFault, type AdProvider, type AssistantProvider, type Inference } from '../ai/provider';
import type { aiConfig } from './env';
import { ApiFault } from './http';
import { quotaDb } from './supabase';

type Config = NonNullable<ReturnType<typeof aiConfig>>;
type Reservation = {
  ticket: string | null;
  reason: 'quota' | 'rate' | 'budget' | 'capacity' | null;
  used: number;
  monthly_limit: number;
};
export function createAdProvider(config: Config): AdProvider {
  return new OpenAIProvider(config.apiKey, config.model);
}
export function createAssistant(config: Config): AssistantProvider {
  return new OpenAIAssistant(config.apiKey, config);
}

// The only entry point to paid work for all three modes. Reserve once, call once, finalize once.
// If a client closes its tab during inference, still attempt finalization. No prompts/results in these RPCs.
export async function runAi<T>(
  config: Config,
  kind: AiKind,
  accountId: string,
  model: string,
  invoke: () => Promise<Inference<T>>,
  approves?: (value: T) => boolean,
) {
  const db = quotaDb(config);
  const { data, error } = await db.rpc('vendiai_reserve_ai', {
    p_user: accountId,
    p_daily_limit: config.daily,
    p_parallel_limit: config.parallel,
    p_kind: kind,
  });
  const slot = (Array.isArray(data) ? data[0] : undefined) as Reservation | undefined;
  if (error || !slot) throw new ApiFault('database', 503);
  const usage = { used: slot.used, limit: slot.monthly_limit };
  if (!slot.ticket) {
    const reason = slot.reason ?? 'capacity';
    throw new ApiFault(reason, 429, usage, reason === 'rate' ? 75 : reason === 'capacity' ? 15 : undefined);
  }
  let completion: Inference<T> | undefined;
  let status: 'succeeded' | 'failed' | 'rejected' = 'failed';
  let fault: 'ai' | 'aiUnsafe' | 'aiSources' = 'ai';
  try {
    completion = await invoke();
    status = approves && !approves(completion.value) ? 'rejected' : 'succeeded';
    if (status === 'rejected') fault = 'aiUnsafe';
  } catch (error) {
    if (error instanceof ProviderFault && error.reason === 'sources') {
      status = 'rejected';
      fault = 'aiSources';
    }
    // Never log the provider message, brief, returned content, headers or credentials.
  }
  const finished = await db.rpc('vendiai_finish_generation', {
    p_ticket: slot.ticket,
    p_user: accountId,
    p_status: status,
    p_model: model,
    p_input: completion?.inputTokens ?? null,
    p_output: completion?.outputTokens ?? null,
  });
  if (finished.error || finished.data !== true) throw new ApiFault('database', 503, usage);
  if (status !== 'succeeded' || !completion) throw new ApiFault(fault, 502, usage);
  return { id: slot.ticket, value: completion.value, usage };
}
