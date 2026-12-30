import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { contactFields, displaySettings, ownerInput } from '../../src/lib/owner';
import { decryptContact, encryptContact, vaultKeys } from '../../src/lib/server/contact-crypto';

const contact = {
  name: 'Client fictif',
  email: 'contact@example.test',
  phone: '+235 60000000',
  status: 'new',
} as const;
const key = () => randomBytes(32).toString('base64');
const ring = (current: string, keys: Record<string, string>) => {
  const parsed = vaultKeys(JSON.stringify({ current, keys }));
  assert.ok(parsed);
  return parsed;
};
test('registre : validation stricte de données minimales, sans secrets ou HTML exécuté', () => {
  assert.deepEqual(contactFields.parse(contact), contact);
  assert.equal(contactFields.safeParse({ ...contact, password: 'not allowed' }).success, false);
  assert.equal(contactFields.safeParse({ ...contact, phone: 'words' }).success, false);
  assert.equal(contactFields.safeParse({ ...contact, email: 'a@' }).success, false);
  assert.equal(ownerInput.safeParse({ kind: 'list', page: 500 }).success, false);
  assert.equal(ownerInput.safeParse({ kind: 'unknown' }).success, false);
  assert.equal(
    displaySettings.safeParse({ title: ' ', message: 'test', published: true, showGuide: true }).success,
    false,
  );
});
test('AES-GCM : nonce neuf, clé distincte du compte, intégrité de l’identifiant et rotation', () => {
  const first = key();
  const original = ring('v1', { v1: first });
  const next = ring('v2', { v1: first, v2: key() });
  const id = randomUUID();
  const a = encryptContact(original, id, contact);
  const b = encryptContact(original, id, contact);
  assert.notEqual(a.ciphertext, b.ciphertext);
  assert.notEqual(a.ciphertext.slice(0, 16), b.ciphertext.slice(0, 16));
  assert.ok(!a.ciphertext.includes(contact.email));
  assert.deepEqual(decryptContact(next, id, a.keyId, a.ciphertext), contact);
  assert.throws(() => decryptContact(next, randomUUID(), a.keyId, a.ciphertext));
  assert.throws(() => decryptContact(next, id, 'v2', a.ciphertext));
  assert.throws(() => decryptContact(ring('v1', { v1: key() }), id, a.keyId, a.ciphertext));
  const tampered = Buffer.from(a.ciphertext, 'base64url');
  tampered[33] ^= 1;
  assert.throws(() => decryptContact(next, id, a.keyId, tampered.toString('base64url')));
  assert.throws(() => decryptContact(next, id, a.keyId, a.ciphertext + '='));
  assert.equal(encryptContact(next, id, contact).keyId, 'v2');
  assert.equal(vaultKeys(undefined), null);
  assert.equal(vaultKeys(JSON.stringify({ current: 'v1', keys: { v1: 'test' } })), null);
});

const fixture = `
  create role anon; create role authenticated; create role service_role bypassrls;
  alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
  create schema auth;
  create table auth.users(id uuid primary key,email_confirmed_at timestamptz,banned_until timestamptz,deleted_at timestamptz);
  create table auth.mfa_factors(id uuid primary key,user_id uuid,factor_type text,status text);
  create table auth.sessions(id uuid primary key,user_id uuid,factor_id uuid,aal text,not_after timestamptz);
  create table auth.mfa_amr_claims(session_id uuid,authentication_method text,updated_at timestamptz);
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
`;

test('coffre PostgreSQL : propriétaire unique et MFA frais vérifiés sur chaque accès, sans accès direct ni rôle de service', async () => {
  const db = new PGlite();
  const [a, b, fa, fb, sa, sb, id] = Array.from({ length: 7 }, () => randomUUID());
  const asserted = Math.floor(Date.now() / 1000);
  const proof = [
    { method: 'password', timestamp: asserted },
    { method: 'totp', timestamp: asserted },
  ];
  const identity = async (account = a, factorLevel = 'aal2', sid = sa, amr: unknown = proof) => {
    await db.exec('reset role; set role authenticated');
    await db.query("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify({
        sub: account,
        role: 'authenticated',
        aal: factorLevel,
        session_id: sid,
        amr,
        user_metadata: { role: 'owner' },
      }),
    ]);
  };
  async function rpc<T>(sql: string, args: unknown[] = []) {
    return (await db.query<{ data: T }>(sql, args)).rows[0]?.data;
  }
  const gate = () => rpc<{ state: string; expiresIn?: number }>('select public.vendiai_owner_gate() as data');
  const list = () =>
    rpc<{ ciphertext: string; id: string }[]>('select public.vendiai_owner_contacts(0) as data');
  const publish = (visible: boolean) =>
    db.query("select public.vendiai_owner_publish('Annonce','Texte', $1, false)", [visible]);
  const box = encryptContact(ring('v1', { v1: key() }), id, contact);
  try {
    await db.exec(fixture);
    await db.exec(
      await readFile(
        new URL('../../supabase/migrations/20261118000300_vendiai_owner.sql', import.meta.url),
        'utf8',
      ),
    );
    const readiness = await readFile(
      new URL('../../supabase/checks/owner-readiness.sql', import.meta.url),
      'utf8',
    );
    assert.deepEqual((await db.query(readiness)).rows[0], {
      tables_privees: 5,
      rls_forcee: true,
      schema_ferme: true,
      tables_fermees: true,
      rpc_authentifiees: true,
      proprietaires: 0,
      fiches: 0,
    });
    await db.query('insert into auth.users(id,email_confirmed_at) values ($1,now()),($2,now())', [a, b]);
    await assert.rejects(db.query('select vendiai_owner.bind_owner($1)', [a]), /requires_confirmed_user/);
    await db.query(
      "insert into auth.mfa_factors values ($1,$2,'totp','verified'),($3,$4,'totp','verified')",
      [fa, a, fb, b],
    );
    await db.query("insert into auth.sessions values ($1,$2,$3,'aal2',null),($4,$5,$6,'aal2',null)", [
      sa,
      a,
      fa,
      sb,
      b,
      fb,
    ]);
    await db.query(
      "insert into auth.mfa_amr_claims values ($1,'password',now()),($1,'totp',now()),($2,'password',now()),($2,'totp',now())",
      [sa, sb],
    );
    await identity();
    assert.equal((await gate()).state, 'none');
    await assert.rejects(list(), /owner_step_up_required/);
    await assert.rejects(db.query('select vendiai_owner.bind_owner($1)', [a]), /permission denied/);
    await db.exec('reset role');
    await db.query('select vendiai_owner.bind_owner($1)', [a]);
    await assert.rejects(db.query('select vendiai_owner.bind_owner($1)', [b]), /duplicate key/);
    for (const role of ['anon', 'service_role']) {
      await db.exec(`reset role; set role ${role}`);
      await assert.rejects(list(), /permission denied/);
      await assert.rejects(db.query('select * from vendiai_owner.contacts'), /permission denied/);
    }
    await identity(b, 'aal2', sb);
    assert.equal((await gate()).state, 'none');
    await assert.rejects(list(), /owner_step_up_required/);
    await assert.rejects(publish(true), /owner_step_up_required/);
    for (const [aal, sid, amr] of [
      ['aal1', sa, proof],
      ['aal2', sb, proof],
      ['aal2', sa, [proof[1]]],
      ['aal2', sa, [proof[0], { method: 'totp', timestamp: asserted - 601 }]],
      ['aal2', sa, 'wrong'],
    ] as const) {
      await identity(a, aal, sid, amr);
      assert.equal((await gate()).state, 'verify');
      await assert.rejects(list(), /owner_step_up_required/);
    }
    await identity();
    assert.equal((await gate()).state, 'active');
    await assert.rejects(db.query('select * from vendiai_owner.contacts'), /permission denied/);
    assert.deepEqual(await list(), []);
    const save = (verb: string, kid: string | null, payload: string | null) =>
      db.query('select public.vendiai_owner_contact($1,$2,$3,$4)', [verb, id, kid, payload]);
    await assert.rejects(save('create', 'v1', 'unsealed text'), /check constraint/);
    await save('create', box.keyId, box.ciphertext);
    assert.equal((await list())[0].ciphertext, box.ciphertext);
    await save('update', box.keyId, box.ciphertext);
    await publish(false);
    const dashboard = () => rpc('select public.vendiai_dashboard_display() as data');
    await identity(b, 'aal2', sb);
    assert.deepEqual(await dashboard(), { title: '', message: '', published: false, showGuide: false });
    await identity();
    await publish(true);
    await identity(b, 'aal2', sb);
    assert.deepEqual(await dashboard(), {
      title: 'Annonce',
      message: 'Texte',
      published: true,
      showGuide: false,
    });
    await assert.rejects(save('delete', null, null), /owner_step_up_required/);
    await identity();
    await save('delete', null, null);
    assert.deepEqual(await list(), []);
    const audit = await rpc<{ action: string }[]>('select public.vendiai_owner_audit() as data');
    assert.ok(
      ['create', 'update', 'delete', 'list', 'audit', 'publish'].every((action) =>
        audit.some((entry) => entry.action === action),
      ),
    );
    assert.ok(!JSON.stringify(audit).includes(contact.email));
    await db.exec("reset role; update vendiai_owner.burst set used=40,slot=now()+interval '1 minute'");
    await identity();
    await assert.rejects(list(), /owner_rate/);
    await db.exec(
      "reset role; update auth.mfa_amr_claims set updated_at=now()-interval '11 minutes' where authentication_method='totp'",
    );
    await identity();
    assert.equal((await gate()).state, 'verify');
    await db.exec('reset role');
    await db.query('update auth.mfa_amr_claims set updated_at=now();', []);
    await db.query('update auth.sessions set factor_id=$1 where id=$2', [fb, sa]);
    await identity();
    assert.equal((await gate()).state, 'verify');
    await db.exec('reset role');
    await db.query('delete from auth.mfa_factors where id=$1', [fa]);
    await identity();
    assert.equal((await gate()).state, 'none');
  } finally {
    await db.close();
  }
});
