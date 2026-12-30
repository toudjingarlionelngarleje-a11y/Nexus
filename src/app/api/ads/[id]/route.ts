import { ApiFault, burst, dbFault, handle, ok, requireAccount, requireOrigin } from '@/lib/server/http';
import { safeId } from '@/lib/server/workspace';
export function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    requireOrigin(request);
    const { db, user } = await requireAccount();
    burst(`mutate:${user.id}`, 60);
    const id = safeId((await context.params).id);
    if (!id) throw new ApiFault('notFound', 404);
    const { data, error } = await db
      .from('ads')
      .delete()
      .eq('owner_id', user.id)
      .eq('id', id)
      .select('id')
      .maybeSingle();
    if (error) throw dbFault(error);
    if (!data) throw new ApiFault('notFound', 404);
    return ok(data);
  });
}
