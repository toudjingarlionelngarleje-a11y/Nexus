import { assistantInput, type AssistantResult } from '@/lib/assistant';
import { createAssistant, runAi } from '@/lib/server/ai';
import { aiConfig } from '@/lib/server/env';
import { ApiFault, handle, ok, readJson, requireAccount, requireOrigin } from '@/lib/server/http';

export const maxDuration = 75;
export function POST(request: Request) {
  return handle(async () => {
    requireOrigin(request);
    const { user } = await requireAccount();
    const config = aiConfig();
    if (!config) throw new ApiFault('notConfigured', 503);
    const parsed = assistantInput.safeParse(await readJson(request, 8_192));
    if (!parsed.success) throw new ApiFault('invalid', 400);
    const input = parsed.data;
    if (input.mode === 'research' && !config.webSearch) throw new ApiFault('feature', 403);
    const provider = createAssistant(config);
    const result = await runAi<AssistantResult>(config, input.mode, user.id, config[input.mode], () =>
      input.mode === 'strategy' ? provider.strategy(input) : provider.research(input),
    );
    // Advice is not an ad-generation ticket and cannot be saved in the advertising library.
    return ok({ ...result.value, usage: result.usage });
  });
}
