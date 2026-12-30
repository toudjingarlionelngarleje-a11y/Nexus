-- Vérification en lecture seule, à exécuter dans l’éditeur SQL Supabase.
-- Ne renvoie aucune ligne de compte, aucun secret et ne modifie pas la base.
with expected_tables(tablename) as (
  values ('plan_limits'), ('profiles'), ('subscriptions'), ('products'), ('generation_runs'), ('ads')
), vendiai_tables as (
  select c.relrowsecurity as rls
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  join expected_tables t on c.relname = t.tablename
  where n.nspname = 'public' and c.relkind in ('r', 'p')
), expected_functions(signature) as (
  values ('public.vendiai_reserve_ai(uuid,integer,integer,text)'),
         ('public.vendiai_finish_generation(uuid,uuid,text,text,integer,integer)')
), vendiai_functions as (
  select pg_catalog.to_regprocedure(signature)::oid as fn from expected_functions
)
select
  (select count(*)::int from vendiai_tables) as tables_vendiai,
  (select count(*) = 6 and coalesce(bool_and(rls), false) from vendiai_tables) as rls_active,
  exists (select 1 from storage.buckets where id = 'product-images' and public is false) as images_privees,
  exists (
    select 1 from pg_catalog.pg_attribute
    where attrelid = pg_catalog.to_regclass('public.generation_runs')
      and attname = 'kind' and not attisdropped and attnotnull
  ) as migration_assistant,
  (select bool_and(
    fn is not null
    and pg_catalog.has_function_privilege('service_role', fn, 'EXECUTE')
    and not pg_catalog.has_function_privilege('anon', fn, 'EXECUTE')
    and not pg_catalog.has_function_privilege('authenticated', fn, 'EXECUTE')
  ) from vendiai_functions) as quotas_serveur_uniquement;
