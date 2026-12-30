import { generationInput } from '@/lib/domain';
import { checkVariants } from '@/lib/ai/guard';
import { createAdProvider, runAi } from '@/lib/server/ai';
import { aiConfig } from '@/lib/server/env';
import { ApiFault, handle, ok, readJson, requireAccount, requireOrigin } from '@/lib/server/http';

export const maxDuration = 75;
export function POST(request: Request) {
  return handle(async () => {
    requireOrigin(request);
    const { user } = await requireAccount();
    const config = aiConfig();
    if (!config) throw new ApiFault('notConfigured', 503);
    const parsed = generationInput.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiFault('invalid', 400);
    const { brief, avoidTitles } = parsed.data;
    const provider = createAdProvider(config);
    const result = await runAi(
      config,
      'ads',
      user.id,
      provider.model,
      async () => {
        const { variants, inputTokens, outputTokens } = await provider.generate(brief, avoidTitles);
        return { value: variants, inputTokens, outputTokens };
      },
      (variants) => checkVariants(brief, variants, avoidTitles),
    );
    return ok({ id: result.id, variants: result.value, usage: result.usage });
  });
}
