import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { uidSchema } from '@/lib/domain';
import { auditEntry, displaySettings, ownerInput } from '@/lib/owner';
import { decryptContact, encryptContact, vaultKeys } from '@/lib/server/contact-crypto';
import { ApiFault, handle, ok, readJson, requireAccount, requireOrigin } from '@/lib/server/http';
import { ownerFault, ownerGate } from '@/lib/server/owner';

export const runtime = 'nodejs';
const sealedRows = z
  .array(
    z.object({
      id: uidSchema,
      key_id: z.string().max(24),
      ciphertext: z.string().max(4096),
      created_at: z.iso.datetime({ offset: true }),
      updated_at: z.iso.datetime({ offset: true }),
    }),
  )
  .max(21);

export function POST(request: Request) {
  return handle(async () => {
    requireOrigin(request);
    const { db } = await requireAccount();
    const gate = await ownerGate(db);
    if (gate.state === 'none') throw new ApiFault('notFound', 404);
    if (gate.state !== 'active') throw new ApiFault('ownerMfa', 403);
    const input = ownerInput.safeParse(await readJson(request, 6144));
    if (!input.success) throw new ApiFault('invalid', 400);
    const body = input.data;
    // This client always carries the user's session. It never uses a Supabase secret key.
    if (body.kind === 'display') {
      const { data, error } = await db.rpc('vendiai_owner_display');
      if (error) throw ownerFault(error);
      const display = displaySettings.safeParse(data);
      if (!display.success) throw new ApiFault('database', 503);
      return ok(display.data);
    }
    if (body.kind === 'publish') {
      const { title, message, published, showGuide } = body.display;
      const { data, error } = await db.rpc('vendiai_owner_publish', {
        p_title: title,
        p_message: message,
        p_published: published,
        p_show_guide: showGuide,
      });
      if (error) throw ownerFault(error);
      if (data !== true) throw new ApiFault('database', 503);
      return ok({ saved: true });
    }
    if (body.kind === 'audit') {
      const { data, error } = await db.rpc('vendiai_owner_audit');
      if (error) throw ownerFault(error);
      const entries = z.array(auditEntry).max(30).safeParse(data);
      if (!entries.success) throw new ApiFault('database', 503);
      return ok(entries.data);
    }
    const keys = vaultKeys(process.env.VENDIAI_CLIENT_VAULT_KEYS);
    if (!keys) throw new ApiFault('ownerKey', 503);
    if (body.kind === 'list') {
      const { data, error } = await db.rpc('vendiai_owner_contacts', { p_page: body.page });
      if (error) throw ownerFault(error);
      const rows = sealedRows.safeParse(data);
      if (!rows.success) throw new ApiFault('database', 503);
      try {
        return ok({
          hasNext: rows.data.length > 20,
          items: rows.data.slice(0, 20).map((row) => ({
            ...decryptContact(keys, row.id, row.key_id, row.ciphertext),
            id: row.id,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          })),
        });
      } catch {
        // Do not log encryption inputs or expose partly decrypted records.
        throw new ApiFault('ownerKey', 503);
      }
    }
    const id = body.kind === 'create' ? randomUUID() : body.id;
    const box = body.kind === 'delete' ? null : encryptContact(keys, id, body.contact);
    const { data, error } = await db.rpc('vendiai_owner_contact', {
      p_action: body.kind,
      p_id: id,
      p_key_id: box?.keyId ?? null,
      p_ciphertext: box?.ciphertext ?? null,
    });
    if (error) throw ownerFault(error);
    if (data !== true) throw new ApiFault('database', 503);
    return ok({ id }, body.kind === 'create' ? 201 : 200);
  });
}
