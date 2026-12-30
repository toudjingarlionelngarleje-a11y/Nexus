import { z } from 'zod';
import { uidSchema } from './domain';

export const contactStatuses = ['new', 'contacted', 'customer'] as const;
export const contactFields = z.strictObject({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().max(254).pipe(z.email()),
  phone: z
    .string()
    .trim()
    .max(25)
    .refine(
      (value) =>
        value === '' || (/^\+?[0-9 ()-]+$/.test(value) && /^\d{6,15}$/.test(value.replace(/[^0-9]/g, ''))),
    ),
  status: z.enum(contactStatuses),
});
export type ContactFields = z.infer<typeof contactFields>;
export type Contact = ContactFields & { id: string; createdAt: string; updatedAt: string };
export type ContactPage = { items: Contact[]; hasNext: boolean };
export const displaySettings = z
  .strictObject({
    title: z.string().trim().max(80),
    message: z.string().trim().max(480),
    published: z.boolean(),
    showGuide: z.boolean(),
  })
  .refine((value) => !value.published || Boolean(value.title && value.message));
export type DisplaySettings = z.infer<typeof displaySettings>;
export const ownerInput = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('list'), page: z.number().int().min(0).max(499) }),
  z.strictObject({ kind: z.literal('create'), contact: contactFields }),
  z.strictObject({ kind: z.literal('update'), id: uidSchema, contact: contactFields }),
  z.strictObject({ kind: z.literal('delete'), id: uidSchema }),
  z.strictObject({ kind: z.literal('display') }),
  z.strictObject({ kind: z.literal('publish'), display: displaySettings }),
  z.strictObject({ kind: z.literal('audit') }),
]);
export type OwnerInput = z.infer<typeof ownerInput>;
export const auditEntry = z.object({
  occurred_at: z.iso.datetime({ offset: true }),
  action: z.enum(['list', 'create', 'update', 'delete', 'display', 'publish', 'audit']),
  record_id: uidSchema.nullable(),
});
export type AuditEntry = z.infer<typeof auditEntry>;
export const ownerGateSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('none') }),
  z.strictObject({ state: z.literal('verify'), factorId: uidSchema }),
  z.strictObject({
    state: z.literal('active'),
    factorId: uidSchema,
    expiresIn: z.number().int().min(1).max(600),
  }),
]);
export type OwnerGate = z.infer<typeof ownerGateSchema>;
export const mfaInput = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('enroll') }),
  z.strictObject({ kind: z.literal('verify'), factorId: uidSchema, code: z.string().regex(/^\d{6}$/) }),
]);
export type MfaEnrollment = { factorId: string; secret: string; qr: string | null };
