import { ApiFault, burst, dbFault, handle, ok, requireAccount, requireOrigin } from '@/lib/server/http';
import { parseProduct, removeImage, uploadProductImage } from '@/lib/server/products';

export function POST(request: Request) {
  return handle(async () => {
    requireOrigin(request);
    const { db, user } = await requireAccount();
    burst(`mutate:${user.id}`, 60);
    burst(`product:${user.id}`, 15);
    const input = await parseProduct(request);
    const path = input.image ? await uploadProductImage(db, user.id, input.image) : null;
    const { data, error } = await db
      .from('products')
      .insert({ ...input.fields, image_path: path })
      .select('id')
      .single();
    if (error || !data) {
      await removeImage(db, path);
      throw error ? dbFault(error) : new ApiFault('database', 503);
    }
    return ok(data, 201);
  });
}
