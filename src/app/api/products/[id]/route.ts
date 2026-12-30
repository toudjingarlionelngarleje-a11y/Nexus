import { ApiFault, burst, dbFault, handle, ok, requireAccount, requireOrigin } from '@/lib/server/http';
import { parseProduct, removeImage, uploadProductImage } from '@/lib/server/products';
import { safeId } from '@/lib/server/workspace';
type Context = { params: Promise<{ id: string }> };

export function PATCH(request: Request, context: Context) {
  return handle(async () => {
    requireOrigin(request);
    const { db, user } = await requireAccount();
    burst(`mutate:${user.id}`, 60);
    burst(`product:${user.id}`, 15);
    const id = safeId((await context.params).id);
    if (!id) throw new ApiFault('notFound', 404);
    const input = await parseProduct(request);
    const { data: previous, error: lookup } = await db
      .from('products')
      .select('image_path,updated_at')
      .eq('owner_id', user.id)
      .eq('id', id)
      .maybeSingle();
    if (lookup) throw dbFault(lookup);
    if (!previous) throw new ApiFault('notFound', 404);
    const original = previous.image_path as string | null;
    const next = input.image
      ? await uploadProductImage(db, user.id, input.image)
      : input.remove
        ? null
        : original;
    const { data, error } = await db
      .from('products')
      .update({ ...input.fields, image_path: next })
      .eq('owner_id', user.id)
      .eq('id', id)
      .eq('updated_at', previous.updated_at)
      .select('id')
      .maybeSingle();
    if (error || !data) {
      if (next !== original) await removeImage(db, next);
      throw error ? dbFault(error) : new ApiFault('database', 409);
    }
    if (next !== original) await removeImage(db, original);
    return ok(data);
  });
}
export function DELETE(request: Request, context: Context) {
  return handle(async () => {
    requireOrigin(request);
    const { db, user } = await requireAccount();
    burst(`mutate:${user.id}`, 60);
    const id = safeId((await context.params).id);
    if (!id) throw new ApiFault('notFound', 404);
    const { data, error } = await db
      .from('products')
      .delete()
      .eq('owner_id', user.id)
      .eq('id', id)
      .select('image_path')
      .maybeSingle();
    if (error) throw dbFault(error);
    if (!data) throw new ApiFault('notFound', 404);
    await removeImage(db, data.image_path);
    return ok({ id });
  });
}

export function GET(_request: Request, context: Context) {
  return handle(async () => {
    const { db, user } = await requireAccount();
    const id = safeId((await context.params).id);
    if (!id) throw new ApiFault('notFound', 404);
    const { data, error } = await db
      .from('products')
      .select('id,name,price,description,features')
      .eq('owner_id', user.id)
      .eq('id', id)
      .maybeSingle();
    if (error) throw dbFault(error);
    if (!data) throw new ApiFault('notFound', 404);
    return ok(data);
  });
}
