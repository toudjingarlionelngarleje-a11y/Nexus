-- Additive migration. Leave owner empty. Never expose this schema through PostgREST.
begin;
create schema vendiai_owner;
revoke all on schema vendiai_owner from public, anon, authenticated, service_role;

create table vendiai_owner.operator (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null references auth.users(id) on delete cascade,
  factor_id uuid not null,
  assigned_at timestamptz not null default now()
);
create table vendiai_owner.contacts (
  id uuid primary key,
  key_id text not null check (key_id ~ '^[a-zA-Z0-9_-]{1,24}$'),
  ciphertext text not null check (octet_length(ciphertext) between 40 and 4096 and ciphertext ~ '^[A-Za-z0-9_-]+$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index owner_contacts_recent on vendiai_owner.contacts(created_at desc, id desc);
create table vendiai_owner.display_settings (
  singleton boolean primary key default true check (singleton),
  title text not null default '' check (char_length(title) <= 80),
  message text not null default '' check (char_length(message) <= 480),
  published boolean not null default false,
  show_guide boolean not null default true,
  check (not published or (length(btrim(title)) > 0 and length(btrim(message)) > 0))
);
insert into vendiai_owner.display_settings default values;
create table vendiai_owner.burst (
  singleton boolean primary key default true check (singleton),
  slot timestamptz not null,
  used integer not null check (used between 1 and 40)
);
create table vendiai_owner.audit (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default clock_timestamp(),
  actor_id uuid not null,
  action text not null check (action in ('list','create','update','delete','display','publish','audit')),
  record_id uuid
);
create index owner_audit_recent on vendiai_owner.audit(occurred_at desc);

alter table vendiai_owner.operator enable row level security;
alter table vendiai_owner.operator force row level security;
alter table vendiai_owner.contacts enable row level security;
alter table vendiai_owner.contacts force row level security;
alter table vendiai_owner.display_settings enable row level security;
alter table vendiai_owner.display_settings force row level security;
alter table vendiai_owner.burst enable row level security;
alter table vendiai_owner.burst force row level security;
alter table vendiai_owner.audit enable row level security;
alter table vendiai_owner.audit force row level security;
revoke all on all tables in schema vendiai_owner from public, anon, authenticated, service_role;

-- Only a trusted SQL administrator can provision the owner's confirmed account and pin its TOTP factor.
create function vendiai_owner.bind_owner(p_user uuid) returns void
language plpgsql set search_path = '' as $$
declare factors uuid[];
begin
  select array_agg(f.id) into factors
  from auth.mfa_factors f join auth.users u on u.id=f.user_id
  where u.id=p_user and u.email_confirmed_at is not null
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
    and f.factor_type='totp' and f.status='verified';
  if coalesce(cardinality(factors),0) <> 1 then
    raise exception 'requires_confirmed_user_and_one_verified_totp' using errcode='22023';
  end if;
  insert into vendiai_owner.operator(user_id,factor_id) values (p_user,factors[1]);
end; $$;

create function public.vendiai_owner_gate() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  claims jsonb := auth.jwt(); actor uuid := auth.uid();
  factor uuid; sid text := claims->>'session_id'; otp_at timestamptz; deadline timestamptz;
  expires_in integer; now_at timestamptz := statement_timestamp();
begin
  if actor is null or claims->>'role' is distinct from 'authenticated' then
    return jsonb_build_object('state','none');
  end if;
  select f.id into factor
  from vendiai_owner.operator o
  join auth.users u on u.id=o.user_id and u.id=actor
  join auth.mfa_factors f on f.id=o.factor_id and f.user_id=u.id
  where u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=now_at)
    and f.factor_type='totp' and f.status='verified';
  if factor is null then return jsonb_build_object('state','none'); end if;
  -- The JWT and the live Auth session must both attest to this exact factor. No user metadata is trusted.
  if claims->>'aal' = 'aal2' and sid ~ '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$'
    and jsonb_typeof(claims->'amr') = 'array' then
    select max(case when v->>'method'='totp' and v->>'timestamp' ~ '^[0-9]{1,11}$'
      then to_timestamp((v->>'timestamp')::double precision) end) into otp_at
    from jsonb_array_elements(claims->'amr') as v;
    if otp_at between now_at - interval '10 minutes' and now_at + interval '5 seconds'
      and claims->'amr' @> '[{"method":"password"}]'::jsonb then
      select least(a.updated_at + interval '10 minutes', otp_at + interval '10 minutes', s.not_after)
      into deadline
      from auth.sessions s
      join auth.mfa_amr_claims a on a.session_id=s.id and a.authentication_method='totp'
      where s.id=sid::uuid and s.user_id=actor and s.factor_id=factor and s.aal='aal2'
        and a.updated_at <= now_at + interval '5 seconds'
        and exists (select 1 from auth.mfa_amr_claims p where p.session_id=s.id and p.authentication_method='password');
      expires_in := floor(extract(epoch from deadline - now_at))::integer;
      if expires_in > 0 then
        return jsonb_build_object('state','active','factorId',factor,'expiresIn',least(expires_in,600));
      end if;
    end if;
  end if;
  return jsonb_build_object('state','verify','factorId',factor);
end; $$;

-- One persistent budget across replicas. Audit the successful read/write transaction, not its personal data.
create function vendiai_owner.record_access(p_action text, p_record uuid default null) returns void
language plpgsql set search_path = '' as $$
declare bucket timestamptz := date_trunc('minute',clock_timestamp());
begin
  if public.vendiai_owner_gate()->>'state' is distinct from 'active' then
    raise exception 'owner_step_up_required' using errcode='42501';
  end if;
  insert into vendiai_owner.burst as b(singleton,slot,used) values (true,bucket,1)
  on conflict(singleton) do update set slot=greatest(b.slot,excluded.slot),
    used=case when b.slot>=excluded.slot then b.used+1 else 1 end
  where b.slot<excluded.slot or b.used<40;
  if not found then raise exception 'owner_rate' using errcode='54000'; end if;
  delete from vendiai_owner.audit where occurred_at < now() - interval '90 days';
  insert into vendiai_owner.audit(actor_id,action,record_id) values (auth.uid(),p_action,p_record);
end; $$;

create function public.vendiai_owner_contacts(p_page integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_page is null or p_page not between 0 and 499 then
    raise exception 'invalid_page' using errcode='22023';
  end if;
  perform vendiai_owner.record_access('list');
  return (select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc,c.id desc),'[]'::jsonb)
    from (select id,key_id,ciphertext,created_at,updated_at from vendiai_owner.contacts
      order by created_at desc,id desc offset p_page * 20 limit 21) c);
end; $$;

create function public.vendiai_owner_contact(p_action text,p_id uuid,p_key_id text,p_ciphertext text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_id is null or p_action is null or p_action not in ('create','update','delete')
    or (p_action in ('create','update') and (p_key_id is null or p_ciphertext is null))
    or (p_action='delete' and (p_key_id is not null or p_ciphertext is not null)) then
    raise exception 'invalid_contact' using errcode='22023';
  end if;
  perform vendiai_owner.record_access(p_action,p_id);
  if p_action='create' then
    -- The singleton budget lock also serializes this limit against other creates.
    if (select count(*) from vendiai_owner.contacts)>=10000 then
      raise exception 'owner_contact_limit' using errcode='54000';
    end if;
    insert into vendiai_owner.contacts(id,key_id,ciphertext) values (p_id,p_key_id,p_ciphertext);
  elsif p_action='update' then
    update vendiai_owner.contacts set key_id=p_key_id,ciphertext=p_ciphertext,updated_at=clock_timestamp()
    where id=p_id;
  else
    delete from vendiai_owner.contacts where id=p_id;
  end if;
  if not found then raise exception 'owner_contact_missing' using errcode='P0002'; end if;
  return true;
end; $$;

-- Authenticated dashboards receive only the published plain-text content, never drafts or contacts.
create function public.vendiai_dashboard_display() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'title',case when published then title else '' end,
    'message',case when published then message else '' end,
    'published',published,'showGuide',show_guide) end from vendiai_owner.display_settings;
$$;
create function public.vendiai_owner_display() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform vendiai_owner.record_access('display');
  return (select jsonb_build_object('title',title,'message',message,'published',published,'showGuide',show_guide)
    from vendiai_owner.display_settings);
end; $$;
create function public.vendiai_owner_publish(p_title text,p_message text,p_published boolean,p_show_guide boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform vendiai_owner.record_access('publish');
  update vendiai_owner.display_settings set title=btrim(p_title),message=btrim(p_message),
    published=p_published,show_guide=p_show_guide where singleton=true;
  return found;
end; $$;
create function public.vendiai_owner_audit() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform vendiai_owner.record_access('audit');
  return (select coalesce(jsonb_agg(to_jsonb(a) order by a.occurred_at desc),'[]'::jsonb)
    from (select occurred_at,action,record_id from vendiai_owner.audit order by occurred_at desc limit 30) a);
end; $$;

revoke all on all functions in schema vendiai_owner from public, anon, authenticated, service_role;
revoke all on function public.vendiai_owner_gate(), public.vendiai_owner_contacts(integer),
  public.vendiai_owner_contact(text,uuid,text,text), public.vendiai_dashboard_display(), public.vendiai_owner_display(),
  public.vendiai_owner_publish(text,text,boolean,boolean), public.vendiai_owner_audit()
from public, anon, authenticated, service_role;
grant execute on function public.vendiai_owner_gate(), public.vendiai_owner_contacts(integer),
  public.vendiai_owner_contact(text,uuid,text,text), public.vendiai_dashboard_display(), public.vendiai_owner_display(),
  public.vendiai_owner_publish(text,text,boolean,boolean), public.vendiai_owner_audit()
to authenticated;
commit;
