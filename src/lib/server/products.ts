import 'server-only';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { IMAGE_BYTES, imageTypes } from '../catalog';
import { productInput } from '../domain';
import { ApiFault, readBytes } from './http';
import { imageBucket } from './workspace';
import type { UserDb } from './supabase';

export async function parseProduct(request: Request) {
  const mime = request.headers.get('content-type') ?? '';
  if (!/^multipart\/form-data;\s*boundary=/i.test(mime)) throw new ApiFault('invalid', 415);
  const bytes = await readBytes(request, IMAGE_BYTES + 48 * 1024);
  let form: FormData;
  try {
    form = await new Response(bytes, { headers: { 'Content-Type': mime } }).formData();
  } catch {
    throw new ApiFault('invalid', 400);
  }
  const input = productInput.safeParse({
    name: form.get('name'),
    price: form.get('price') ?? '',
    description: form.get('description') ?? '',
    features: form.get('features') ?? '',
  });
  if (!input.success) throw new ApiFault('invalid', 400);
  const candidate = form.get('image');
  if (
    candidate &&
    (!(candidate instanceof Blob) ||
      !imageTypes.includes(candidate.type) ||
      candidate.size > IMAGE_BYTES ||
      !candidate.size)
  )
    throw new ApiFault('image', 400);
  return {
    fields: input.data,
    image: candidate instanceof Blob ? candidate : null,
    remove: form.get('remove_image') === 'true',
  };
}

export async function uploadProductImage(db: UserDb, owner: string, source: Blob) {
  let webp: Buffer;
  try {
    const image = sharp(Buffer.from(await source.arrayBuffer()), {
      limitInputPixels: 16_000_000,
      failOn: 'warning',
      pages: 1,
    });
    const { format, width, height } = await image.metadata();
    if (
      !format ||
      !['jpeg', 'png', 'webp'].includes(format) ||
      !width ||
      !height ||
      width * height > 16_000_000
    )
      throw new Error('invalid raster');
    webp = await image
      .rotate()
      .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 83 })
      .toBuffer();
  } catch {
    throw new ApiFault('image', 400);
  }
  const path = `${owner}/${randomUUID()}.webp`;
  const { error } = await db.storage
    .from(imageBucket)
    .upload(path, webp, { contentType: 'image/webp', cacheControl: '60', upsert: false });
  if (error) throw new ApiFault('database', 503);
  return path;
}
export async function removeImage(db: UserDb, path: string | null | undefined) {
  if (!path) return;
  try {
    const { error } = await db.storage.from(imageBucket).remove([path]);
    if (error) console.warn('[VendiAI] image cleanup pending');
  } catch {
    console.warn('[VendiAI] image cleanup pending');
  }
}
