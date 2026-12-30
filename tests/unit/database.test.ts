import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { plans } from '../../src/lib/catalog';

const migration = new URL('../../supabase/migrations/20261118000100_vendiai.sql', import.meta.url);
const assistantMigration = new URL(
  '../../supabase/migrations/20261118000200_vendiai_assistant.sql',
  import.meta.url,
);
const a = '11111111-1111-4111-8111-11111111111a';
const b = '22222222-2222-4222-8222-22222222222b';
const objectId = 'd9965359-fc34-48a8-91d0-de69bff92701';
const fixture = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key, raw_user_meta_data jsonb,
    is_anonymous boolean not null default false, email_confirmed_at timestamptz default now(),
    phone_confirmed_at timestamptz, banned_until timestamptz, deleted_at timestamptz);
  create table auth.sessions(id uuid primary key, user_id uuid not null references auth.users, not_after timestamptz);
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  create schema storage;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects (bucket_id text,name text,owner uuid,owner_id text,primary key(bucket_id,name));
  alter table storage.objects enable row level security;
  grant usage on schema storage to authenticated;
  grant select,insert,delete on storage.objects to authenticated;
`;
async function withDatabase(work: (db: PGlite) => Promise<void>) {
  const db = new PGlite();
  try {
    await db.exec(fixture);
    for (const script of [migration, assistantMigration]) await db.exec(await readFile(script, 'utf8'));
    await db.query('insert into auth.users(id, raw_user_meta_data) values ($1,$2),($3,$4)', [
      a,
      { display_name: 'Alpha' },
      b,
      {},
    ]);
    await work(db);
  } finally {
    await db.close();
  }
}
async function user(db: PGlite, id: string) {
  await db.exec('reset role; set role authenticated');
  await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [id]);
}
async function admin(db: PGlite) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub','',false)`);
}
async function service(db: PGlite) {
  await admin(db);
  await db.exec('set role service_role');
}

test('recette Vercel : contrôle en lecture seule de la base et des droits IA', async () => {
  const db = new PGlite();
  try {
    const sql = await readFile(
      new URL('../../supabase/checks/vercel-readiness.sql', import.meta.url),
      'utf8',
    );
    await db.exec(fixture);
    const check = async () => (await db.query(sql)).rows[0];
    assert.deepEqual(await check(), {
      tables_vendiai: 0,
      rls_active: false,
      images_privees: false,
      migration_assistant: false,
      quotas_serveur_uniquement: false,
    });
    await db.exec(await readFile(migration, 'utf8'));
    const base = {
      tables_vendiai: 6,
      rls_active: true,
      images_privees: true,
      migration_assistant: false,
      quotas_serveur_uniquement: false,
    };
    assert.deepEqual(await check(), base);
    await db.exec(await readFile(assistantMigration, 'utf8'));
    const ready = { ...base, migration_assistant: true, quotas_serveur_uniquement: true };
    assert.deepEqual(await check(), ready);
    await db.exec('grant execute on function public.vendiai_reserve_ai(uuid,integer,integer,text) to anon');
    assert.deepEqual(await check(), { ...ready, quotas_serveur_uniquement: false });
  } finally {
    await db.close();
  }
});

test('migration PostgreSQL : isolation des produits, profils, abonnements et objets', async () =>
  withDatabase(async (db) => {
    const caps = (await db.query('select * from public.plan_limits order by id')).rows;
    assert.deepEqual(
      caps,
      Object.values(plans)
        .map(({ price: _price, ...row }) => row)
        .sort((x, y) => x.id.localeCompare(y.id)),
    );
    await user(db, a);
    assert.equal(
      (await db.query<{ display_name: string }>('select display_name from public.profiles')).rows[0]
        .display_name,
      'Alpha',
    );
    await db.query("update public.profiles set display_name='Atelier' where user_id=$1", [a]);
    await assert.rejects(db.query('update public.profiles set user_id=$1', [b]), /permission denied/);
    await assert.rejects(
      db.query("insert into public.subscriptions(user_id,plan) values($1,'business')", [a]),
      /permission denied/,
    );
    const [{ id }] = (
      await db.query<{ id: string }>(
        "insert into public.products(name,price) values ('Café','5000 FCFA') returning id",
      )
    ).rows;
    await db.query("insert into storage.objects(bucket_id,name) values('product-images',$1)", [
      `${a}/${objectId}.webp`,
    ]);
    await assert.rejects(
      db.query("insert into storage.objects(bucket_id,name) values('product-images',$1)", [
        `${b}/${objectId}.webp`,
      ]),
      /row-level security/,
    );
    await assert.rejects(
      db.query("insert into public.products(name,image_path) values('Fake',$1)", [`${b}/${objectId}.webp`]),
      /check constraint/,
    );
    for (let i = 1; i < plans.free.product_limit + 3; i++)
      await db.query("insert into storage.objects(bucket_id,name) values('product-images',$1)", [
        `${a}/d9965359-fc34-48a8-91d0-${String(i).padStart(12, '0')}.webp`,
      ]);
    await assert.rejects(
      db.query("insert into storage.objects(bucket_id,name) values('product-images',$1)", [
        `${a}/d9965359-fc34-48a8-91d0-100000000000.webp`,
      ]),
      /row-level security/,
    );
    await user(db, b);
    assert.equal((await db.query('select id from public.products where id=$1', [id])).rows.length, 0);
    assert.equal(
      (await db.query("update public.products set name='Inaccessible' where id=$1 returning id", [id])).rows
        .length,
      0,
    );
    assert.equal(
      (await db.query('delete from public.products where id=$1 returning id', [id])).rows.length,
      0,
    );
    assert.equal((await db.query('select name from storage.objects')).rows.length, 0);
    assert.equal((await db.query('delete from storage.objects returning name')).rows.length, 0);
    assert.equal(
      (await db.query('select display_name from public.profiles where user_id=$1', [a])).rows.length,
      0,
    );
    await user(db, a);
    await db.query("update public.products set description='Produit test' where id=$1", [id]);
    for (let i = 1; i < plans.free.product_limit; i++)
      await db.query('insert into public.products(name) values ($1)', [`Produit ${i}`]);
    await assert.rejects(db.query("insert into public.products(name) values ('Trop')"), /product_limit/);
    await db.query('delete from public.products where id=$1', [id]);
    await db.query("insert into public.products(name) values ('Nouvelle place')");
    await service(db);
    await db.query(
      "insert into public.subscriptions(user_id,plan,status,provider) values($1,'premium','active','test')",
      [a],
    );
    await user(db, a);
    await db.query("insert into public.products(name) values ('Place premium')");
    await service(db);
    await db.query(
      "update public.subscriptions set active_until=now()-interval '1 second' where user_id=$1",
      [a],
    );
    await user(db, a);
    await assert.rejects(
      db.query("insert into public.products(name) values ('Offre expirée')"),
      /product_limit/,
    );
    await admin(db);
    assert.equal(
      (await db.query<{ public: boolean }>("select public from storage.buckets where id='product-images'"))
        .rows[0].public,
      false,
    );
    await db.exec('set role anon');
    await assert.rejects(db.query('select id from public.products'), /permission denied/);
  }));

test('réservations IA : permissions RPC, plafond journalier, concurrence et crédits', async () =>
  withDatabase(async (db) => {
    await user(db, a);
    await assert.rejects(
      db.query('select * from public.vendiai_reserve_generation($1,10,2)', [a]),
      /permission denied/,
    );
    await service(db);
    const reserve = async (id: string, daily = 100, parallel = 1) =>
      (
        await db.query<{ ticket: string | null; reason: string | null; used: number; monthly_limit: number }>(
          'select * from public.vendiai_reserve_generation($1,$2,$3)',
          [id, daily, parallel],
        )
      ).rows[0];
    const finish = async (ticket: string, id: string, status: string) =>
      (
        await db.query<{ done: boolean }>(
          "select public.vendiai_finish_generation($1,$2,$3,'test-provider',120,80) as done",
          [ticket, id, status],
        )
      ).rows[0].done;
    const first = await reserve(a);
    assert.ok(first.ticket);
    assert.equal(first.used, 1);
    assert.equal(first.monthly_limit, 10);
    assert.equal((await reserve(a)).reason, 'rate');
    assert.equal((await reserve(b)).reason, 'capacity');
    assert.equal((await reserve(b, 1)).reason, 'budget');
    assert.equal(await finish(first.ticket, b, 'succeeded'), false);
    assert.equal(await finish(first.ticket, a, 'succeeded'), true);
    assert.equal(await finish(first.ticket, a, 'succeeded'), false);
    const next = await reserve(b);
    assert.ok(next.ticket);
    assert.equal(await finish(next.ticket, b, 'failed'), true);
    for (let i = 1; i < plans.free.monthly_generations; i++) {
      await admin(db);
      await db.query(
        "update public.generation_runs set created_at = now() - interval '2 minutes' where owner_id=$1",
        [a],
      );
      // Freeze the monthly accounting case even if the test runs at a UTC month boundary.
      await db.query(
        "update public.generation_runs set created_at = greatest(created_at, date_trunc('month',now() at time zone 'UTC') at time zone 'UTC') where owner_id=$1",
        [a],
      );
      await service(db);
      const sinceMonthStart = Date.now() - Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1);
      if (sinceMonthStart < 120_000) break;
      const attempt = await reserve(a);
      assert.ok(attempt.ticket);
      assert.equal(await finish(attempt.ticket, a, 'rejected'), true);
    }
    await admin(db);
    const used = (
      await db.query<{ n: number }>(
        'select count(*)::int as n from public.generation_runs where owner_id=$1',
        [a],
      )
    ).rows[0].n;
    if (used === plans.free.monthly_generations) {
      await service(db);
      assert.equal((await reserve(a)).reason, 'quota');
    }
    await user(db, a);
    const metrics = (
      await db.query<{ stats: { generated: number; used: number } }>(
        'select public.vendiai_workspace_stats() as stats',
      )
    ).rows[0].stats;
    assert.equal(metrics.generated, 3);
    assert.equal(metrics.used, used);
    assert.equal(
      (await db.query('select id from public.generation_runs where owner_id=$1', [b])).rows.length,
      0,
    );
    await assert.rejects(db.query('select model from public.generation_runs'), /permission denied/);
  }));

test('historique : une version nécessite une génération réussie du même propriétaire', async () =>
  withDatabase(async (db) => {
    await admin(db);
    const [{ id: ok }, { id: no }] = (
      await db.query<{ id: string }>(
        "insert into public.generation_runs(owner_id,status) values($1,'succeeded'),($1,'rejected') returning id",
        [a],
      )
    ).rows;
    const add = (id: string) =>
      db.query<{ id: string }>(
        "insert into public.ads(generation_id,variant,platform,language,product_name,title,intro,body,cta,hashtags) values($1,'professional','instagram','fr','Café','Titre','Intro','Corps','CTA',array['café']) returning id",
        [id],
      );
    await user(db, b);
    await assert.rejects(add(ok), /generation_required/);
    await user(db, a);
    await assert.rejects(add(no), /generation_required/);
    const item = (await add(ok)).rows[0];
    await assert.rejects(add(ok), /duplicate key/);
    await db.query("update public.ads set title='Titre modifié' where id=$1", [item.id]);
    await user(db, b);
    assert.equal((await db.query('select title from public.ads')).rows.length, 0);
    assert.equal(
      (await db.query('delete from public.ads where id=$1 returning id', [item.id])).rows.length,
      0,
    );
    await user(db, a);
    assert.equal(
      (await db.query('delete from public.ads where id=$1 returning id', [item.id])).rows.length,
      1,
    );
  }));

test('assistant : un quota partagé entre les modes, sans convertir une analyse ou une recherche en annonce', async () =>
  withDatabase(async (db) => {
    await user(db, a);
    await assert.rejects(
      db.query("select * from public.vendiai_reserve_ai($1,12,1,'research')", [a]),
      /permission denied/,
    );
    await service(db);
    const reserve = async (account: string, kind: string) =>
      (
        await db.query<{ ticket: string; reason: string; used: number }>(
          'select * from public.vendiai_reserve_ai($1,12,1,$2)',
          [account, kind],
        )
      ).rows[0];
    const finish = (ticket: string) =>
      db.query("select public.vendiai_finish_generation($1,$2,'succeeded','fixture',10,20)", [ticket, a]);
    await assert.rejects(reserve(a, 'unsupported'), /invalid_reservation/);
    const plan = await reserve(a, 'strategy');
    assert.ok(plan.ticket);
    assert.equal((await reserve(a, 'research')).reason, 'rate');
    assert.equal((await reserve(b, 'ads')).reason, 'capacity');
    await finish(plan.ticket);
    const research = await reserve(a, 'research');
    assert.ok(research.ticket);
    assert.equal(research.used, 2);
    await finish(research.ticket);
    // The pre-assistant release's reservation RPC remains usable during upgrades.
    const ad = (
      await db.query<{ ticket: string }>('select * from public.vendiai_reserve_generation($1,12,1)', [a])
    ).rows[0];
    assert.ok(ad.ticket);
    await finish(ad.ticket);
    assert.equal((await reserve(a, 'research')).reason, 'rate');
    await user(db, a);
    const insert = (id: string) =>
      db.query(
        `insert into public.ads(generation_id,variant,platform,language,product_name,title,intro,body,cta) values ($1,'professional','facebook','fr','Sac','Titre','Intro','Corps','CTA')`,
        [id],
      );
    await assert.rejects(insert(plan.ticket), /generation_required/);
    await assert.rejects(insert(research.ticket), /generation_required/);
    await insert(ad.ticket);
    const stats = (
      await db.query<{ payload: { generated: number; used: number; saved: number } }>(
        'select public.vendiai_workspace_stats() as payload',
      )
    ).rows[0].payload;
    assert.equal(stats.generated, 3);
    assert.equal(stats.used, 3);
    assert.equal(stats.saved, 1);
    assert.equal(
      (await db.query("select id,kind from public.generation_runs where kind='research'")).rows.length,
      1,
    );
    await user(db, b);
    assert.equal(
      (await db.query("select id,kind from public.generation_runs where kind='research'")).rows.length,
      0,
    );
  }));

test('migration de défense : refuse les sessions révoquées et isole les budgets partagés', async () =>
  withDatabase(async (db) => {
    // The upgrade also protects pre-existing 1.1 rows. No schema or stored image is reset.
    await user(db, a);
    await db.query("insert into public.products(name) values ('Valeur existante')");
    await db.query("insert into storage.objects(bucket_id,name) values ('product-images',$1)", [
      `${a}/${objectId}.webp`,
    ]);
    await admin(db);
    await db.exec(
      await readFile(
        new URL('../../supabase/migrations/20261118000400_vendiai_defense.sql', import.meta.url),
        'utf8',
      ),
    );
    const check = await readFile(
      new URL('../../supabase/checks/defense-readiness.sql', import.meta.url),
      'utf8',
    );
    assert.deepEqual((await db.query(check)).rows[0], {
      politiques_session: 6,
      budgets_fermes: true,
      rpc_budget_clients: true,
      rpc_budget_serveur: true,
    });
    const sa = '516b8566-1762-4bec-a34f-19dcc20c46d2';
    const sb = 'cfd75343-7126-4a56-97dd-642eb69c953b';
    await db.query('insert into auth.sessions(id,user_id) values ($1,$2),($3,$4)', [sa, a, sb, b]);
    await db.exec(
      `create policy "other bucket sample" on storage.objects for select to authenticated using (bucket_id='other')`,
    );
    await db.query("insert into storage.objects(bucket_id,name) values ('other','public-example')");
    async function session(id: string, sid: unknown, role = 'authenticated') {
      await user(db, id);
      await db.query("select set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({ sub: id, session_id: sid, role }),
      ]);
    }
    const products = () => db.query('select id,name from public.products');
    const images = () => db.query("select name from storage.objects where bucket_id='product-images'");
    await session(a, sa);
    assert.equal((await products()).rows.length, 1);
    assert.equal((await images()).rows.length, 1);
    await session(b, sb);
    assert.equal((await products()).rows.length, 0);
    for (const sid of [null, 'not-a-uuid', sb]) {
      await session(a, sid);
      assert.equal((await products()).rows.length, 0);
      assert.equal((await images()).rows.length, 0);
      await assert.rejects(
        db.query("insert into public.products(name) values ('Refus')"),
        /row-level security/,
      );
    }
    await session(a, sa);
    await assert.rejects(db.query('select * from vendiai_private.auth_slots'), /permission denied/);
    await assert.rejects(
      db.query("select public.vendiai_limit_auth('login',$1,$2)", ['a'.repeat(64), 'b'.repeat(64)]),
      /permission denied/,
    );
    const budget = async () =>
      (await db.query<{ wait: number }>("select public.vendiai_limit_account('mfa') as wait")).rows[0].wait;
    for (let i = 0; i < 12; i++) assert.equal(await budget(), 0);
    assert.ok((await budget()) > 0);
    await session(b, sb);
    assert.equal(await budget(), 0, 'un compte ne consomme pas la réserve d’un autre');
    await admin(db);
    await db.query("update auth.users set banned_until=now()+interval '1 hour' where id=$1", [a]);
    await session(a, sa);
    assert.equal((await images()).rows.length, 0, 'bannissement actif');
    await assert.rejects(budget(), /session_required/);
    await admin(db);
    await db.query('update auth.users set banned_until=null where id=$1', [a]);
    await db.query("update auth.sessions set not_after=now()-interval '1 second' where id=$1", [sa]);
    await session(a, sa);
    assert.equal((await products()).rows.length, 0, 'session expirée');
    await admin(db);
    await db.query('delete from auth.sessions where id=$1', [sa]);
    await session(a, sa);
    assert.equal((await products()).rows.length, 0, 'session révoquée, jeton inchangé');
    assert.equal((await images()).rows.length, 0);
    assert.equal((await db.query("select name from storage.objects where bucket_id='other'")).rows.length, 1);
    await service(db);
    const auth = async (kind: string, peer: string, login: string) =>
      (
        await db.query<{ wait: number }>('select public.vendiai_limit_auth($1,$2,$3) as wait', [
          kind,
          peer,
          login,
        ])
      ).rows[0].wait;
    await assert.rejects(auth('login', '192.0.2.11', 'test@example.test'), /invalid_auth_budget/);
    const peer = 'd'.repeat(64),
      digest = 'c'.repeat(64);
    for (let i = 0; i < 14; i++) assert.equal(await auth('login', peer, digest), 0);
    assert.ok((await auth('login', 'b'.repeat(64), digest)) > 0, 'plafond commun aux différentes origines');
    assert.equal(
      await auth('login', peer, 'e'.repeat(64)),
      0,
      'pas de verrouillage global pour un seul identifiant',
    );
    for (let i = 0; i < 4; i++) assert.equal(await auth(i % 2 ? 'register' : 'reset', peer, digest), 0);
    assert.ok(
      (await auth('reset', peer, digest)) > 0,
      'inscription et récupération partagent le quota e-mail',
    );
    await admin(db);
    await db.query(
      "update vendiai_private.auth_slots set resets_at=now()-interval '16 minutes' where fingerprint=$1",
      [digest],
    );
    await service(db);
    assert.equal(await auth('login', peer, digest), 0, 'nouvelle fenêtre après expiration');
    await admin(db);
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int as n from vendiai_private.auth_slots where scope='mail'",
        )
      ).rows[0].n,
      0,
    );
  }));
