import { saveAdSchema } from '@/lib/domain';
import {
  ApiFault,
  burst,
  dbFault,
  handle,
  ok,
  readJson,
  requireAccount,
  requireOrigin,
} from '@/lib/server/http';

export function POST(request: Request) {
  return handle(async () => {
    requireOrigin(request);
    const { db, user } = await requireAccount();
    burst(`mutate:${user.id}`, 60);
    const parsed = saveAdSchema.safeParse(await readJson(request));
    if (!parsed.success) throw new ApiFault('invalid', 400);
    const { generation_id, variant, title, intro, body, cta, hashtags } = parsed.data;
    const update = () =>
      db
        .from('ads')
        .update({ title, intro, body, cta, hashtags })
        .eq('owner_id', user.id)
        .eq('generation_id', generation_id)
        .eq('variant', variant)
        .select('id')
        .maybeSingle();
    const existing = await update();
    if (existing.error) throw dbFault(existing.error);
    if (existing.data) return ok(existing.data);
    const insert = await db.from('ads').insert(parsed.data).select('id').single();
    if (
      insert.error?.code === '23505' ||
      (insert.error?.code === 'P0001' && insert.error.message === 'history_limit')
    ) {
      const retry = await update();
      if (retry.data) return ok(retry.data);
    }
    if (insert.error) throw dbFault(insert.error);
    if (!insert.data) throw new ApiFault('database', 503);
    return ok(insert.data, 201);
  });
}
