-- Read only. Run after the owner migration; never selects contact data, secrets or account identifiers.
with roles(role) as (values ('anon'), ('authenticated'), ('service_role')),
  protected_relations as (
    select c.oid,c.relrowsecurity,c.relforcerowsecurity
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='vendiai_owner' and c.relkind='r'
  ),
  rpc as (
    select to_regprocedure(signature)::oid as oid from (values
      ('public.vendiai_owner_gate()'), ('public.vendiai_owner_contacts(integer)'),
      ('public.vendiai_owner_contact(text,uuid,text,text)'), ('public.vendiai_owner_display()'),
      ('public.vendiai_owner_publish(text,text,boolean,boolean)'), ('public.vendiai_owner_audit()'),
      ('public.vendiai_dashboard_display()')) as f(signature)
  )
select
  (select count(*)::int from protected_relations) as tables_privees,
  (select count(*)=5 and coalesce(bool_and(relrowsecurity and relforcerowsecurity),false) from protected_relations) as rls_forcee,
  not exists(select from roles where has_schema_privilege(role,'vendiai_owner','USAGE,CREATE')) as schema_ferme,
  not exists(select from protected_relations cross join roles where has_table_privilege(role,oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) as tables_fermees,
  (select bool_and(oid is not null and has_function_privilege('authenticated',oid,'EXECUTE')
    and not has_function_privilege('anon',oid,'EXECUTE') and not has_function_privilege('service_role',oid,'EXECUTE')) from rpc) as rpc_authentifiees,
  (select count(*)::int from vendiai_owner.operator) as proprietaires,
  (select count(*)::int from vendiai_owner.contacts) as fiches;
