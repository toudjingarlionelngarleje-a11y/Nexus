-- Read-only: only policy and permission metadata, never users, sessions, hashes or keys.
with expected(schema_name,table_name,policy_name) as (values
  ('public','profiles','vendiai active session'), ('public','subscriptions','vendiai active session'),
  ('public','products','vendiai active session'), ('public','ads','vendiai active session'),
  ('public','generation_runs','vendiai active session'), ('storage','objects','vendiai active product image session'))
select
  (select count(*)::int from pg_catalog.pg_policies p join expected e
     on (p.schemaname,p.tablename,p.policyname)=(e.schema_name,e.table_name,e.policy_name)
     where p.permissive='RESTRICTIVE' and p.cmd='ALL' and 'authenticated'=any(p.roles)) as politiques_session,
  (select relrowsecurity and relforcerowsecurity
    and not has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE')
    and not has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE')
    and not has_table_privilege('service_role',oid,'SELECT,INSERT,UPDATE,DELETE')
   from pg_catalog.pg_class where oid=to_regclass('vendiai_private.auth_slots')) as budgets_fermes,
  (has_function_privilege('authenticated','public.vendiai_limit_account(text)','EXECUTE')
    and not has_function_privilege('anon','public.vendiai_limit_account(text)','EXECUTE')
    and not has_function_privilege('service_role','public.vendiai_limit_account(text)','EXECUTE')) as rpc_budget_clients,
  (has_function_privilege('service_role','public.vendiai_limit_auth(text,text,text)','EXECUTE')
    and not has_function_privilege('authenticated','public.vendiai_limit_auth(text,text,text)','EXECUTE')
    and not has_function_privilege('anon','public.vendiai_limit_auth(text,text,text)','EXECUTE')) as rpc_budget_serveur;
