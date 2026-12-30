import { profileInput } from '@/lib/domain';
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

export function PATCH(request: Request) {
  return handle(async () => {
    requireOrigin(request);
    const { db, user } = await requireAccount();
    burst(`mutate:${user.id}`, 60);
    const result = profileInput.safeParse(await readJson(request, 4096));
    if (!result.success) throw new ApiFault('invalid', 400);
    const { data, error } = await db
      .from('profiles')
      .update(result.data)
      .eq('user_id', user.id)
      .select('display_name')
      .maybeSingle();
    if (error) throw dbFault(error);
    if (!data) throw new ApiFault('notFound', 404);
    return ok(data);
  });
}
