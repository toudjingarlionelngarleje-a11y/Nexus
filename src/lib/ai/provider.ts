import type { AssistantResult, ResearchInput, StrategyInput } from '../assistant';
import type { Brief, VariantSet } from '../domain';

export type Metered = { inputTokens?: number; outputTokens?: number };
export type Completion = Metered & { variants: VariantSet };
export type Inference<T> = Metered & { value: T };
export interface AdProvider {
  readonly model: string;
  generate(brief: Brief, avoidTitles: string[]): Promise<Completion>;
}
export interface AssistantProvider {
  strategy(input: StrategyInput): Promise<Inference<Extract<AssistantResult, { mode: 'strategy' }>>>;
  research(input: ResearchInput): Promise<Inference<Extract<AssistantResult, { mode: 'research' }>>>;
}
export class ProviderFault extends Error {
  constructor(public readonly reason: 'network' | 'shape' | 'refused' | 'sources') {
    super('AI provider did not produce a valid completion');
  }
}
