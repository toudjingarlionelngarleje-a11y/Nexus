import { ApiFault, burst, handle, requireAccount } from '@/lib/server/http';
import { imageBucket, safeId } from '@/lib/server/workspace';

export const runtime = 'nodejs';
const MAX_WEBP_BYTES = 2 * 1024 * 1024;
const isObjectId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.webp$/;
export function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const site = request.headers.get('sec-fetch-site');
    if (site === 'cross-site' || site === 'same-site') throw new ApiFault('forbidden', 403);
    const { db, user } = await requireAccount();
    burst(`images:${user.id}`, 120);
    const id = safeId((await context.params).id);
    if (!id) throw new ApiFault('notFound', 404);
    const { data: row, error } = await db
      .from('products')
      .select('image_path')
      .eq('owner_id', user.id)
      .eq('id', id)
      .maybeSingle();
    if (error) throw new ApiFault('database', 503);
    const [folder, object, ...extra] = typeof row?.image_path === 'string' ? row.image_path.split('/') : [];
    if (folder !== user.id || !object || !isObjectId.test(object) || extra.length)
      throw new ApiFault('notFound', 404);
    const image = await db.storage.from(imageBucket).download(`${folder}/${object}`);
    if (image.error || !image.data || image.data.size > MAX_WEBP_BYTES || image.data.size < 12)
      throw new ApiFault('notFound', 404);
    const bytes = new Uint8Array(await image.data.arrayBuffer());
    if (
      !Buffer.from(bytes.subarray(0, 4)).equals(Buffer.from('RIFF')) ||
      !Buffer.from(bytes.subarray(8, 12)).equals(Buffer.from('WEBP'))
    )
      throw new ApiFault('notFound', 404);
    return new Response(bytes, {
      headers: {
        'Content-Type': 'image/webp',
        'Content-Disposition': 'inline; filename="image.webp"',
        'Cache-Control': 'private, no-store',
        'CDN-Cache-Control': 'no-store',
        'Vercel-CDN-Cache-Control': 'no-store',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
      },
    });
  });
}
