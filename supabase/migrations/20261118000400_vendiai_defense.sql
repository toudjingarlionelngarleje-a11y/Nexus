-- Compatible with VendiAI 1.1 and 1.2. No users, credentials or stored files are modified.
begin;

-- A valid but revoked bearer token must not authorize access to an account's private rows.
create function vendiai_private.session_live() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := auth.uid(); claims jsonb := auth.jwt(); sid text := claims->>'session_id';
begin
  if actor is null or claims->>'role' is distinct from 'authenticated' or sid is null
    or sid !~ '^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$' then
    return false;
  end if;
  return exists (
    select 1 from auth.sessions s join auth.users u on s.user_id=u.id
    where s.id=sid::uuid and s.user_id=actor
      and (s.not_after is null or s.not_after>statement_timestamp())
      and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and not u.is_anonymous and (u.email_confirmed_at is not null or u.phone_confirmed_at is not null)
  );
end; $$;
revoke all on function vendiai_private.session_live() from public, anon, authenticated, service_role;
-- Existing policies refer to the resolved function OID; the private schema is still not exposed.
grant execute on function vendiai_private.session_live() to authenticated;

create policy "vendiai active session" on public.profiles as restrictive for all to authenticated
  using ((select vendiai_private.session_live())) with check ((select vendiai_private.session_live()));
create policy "vendiai active session" on public.subscriptions as restrictive for all to authenticated
  using ((select vendiai_private.session_live())) with check ((select vendiai_private.session_live()));
create policy "vendiai active session" on public.products as restrictive for all to authenticated
  using ((select vendiai_private.session_live())) with check ((select vendiai_private.session_live()));
create policy "vendiai active session" on public.ads as restrictive for all to authenticated
  using ((select vendiai_private.session_live())) with check ((select vendiai_private.session_live()));
create policy "vendiai active session" on public.generation_runs as restrictive for all to authenticated
  using ((select vendiai_private.session_live())) with check ((select vendiai_private.session_live()));
create policy "vendiai active product image session" on storage.objects as restrictive for all to authenticated
  using (bucket_id is distinct from 'product-images' or (select vendiai_private.session_live()))
  with check (bucket_id is distinct from 'product-images' or (select vendiai_private.session_live()));

-- Durable, bounded authentication counters, with no raw credentials, IPs or emails.
create table vendiai_private.auth_slots (
  scope text not null check (scope in ('peer','login','mail','sms','otp','mfa','password')),
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  resets_at timestamptz not null,
  count integer not null check (count between 1 and 60),
  primary key(scope,fingerprint)
);
create index vendiai_auth_slot_expiry on vendiai_private.auth_slots(resets_at);
alter table vendiai_private.auth_slots enable row level security;
alter table vendiai_private.auth_slots force row level security;
revoke all on vendiai_private.auth_slots from public, anon, authenticated, service_role;

create function vendiai_private.prune_auth_slots() returns void
language sql set search_path = '' as $$
  delete from vendiai_private.auth_slots a using (
    select scope,fingerprint from vendiai_private.auth_slots
    where resets_at<clock_timestamp()-interval '15 minutes'
    order by resets_at limit 150 for update skip locked
  ) expired where a.scope=expired.scope and a.fingerprint=expired.fingerprint;
$$;

create function vendiai_private.take_auth_slot(p_scope text,p_fp text,p_max integer,p_period integer) returns integer
language plpgsql set search_path = '' as $$
declare moment timestamptz := clock_timestamp(); deadline timestamptz;
begin
  insert into vendiai_private.auth_slots as s(scope,fingerprint,resets_at,count)
    values(p_scope,p_fp,moment+make_interval(secs=>p_period),1)
  on conflict(scope,fingerprint) do update
    set count=case when s.resets_at<=moment then 1 else s.count+1 end,
        resets_at=case when s.resets_at<=moment then excluded.resets_at else s.resets_at end
    where s.resets_at<=moment or s.count<p_max;
  if found then return 0; end if;
  select resets_at into deadline from vendiai_private.auth_slots where scope=p_scope and fingerprint=p_fp;
  return greatest(1,ceil(extract(epoch from deadline-clock_timestamp()))::integer);
end; $$;
revoke all on function vendiai_private.prune_auth_slots(), vendiai_private.take_auth_slot(text,text,integer,integer)
from public, anon, authenticated, service_role;

-- Only a server credential can charge unauthenticated attempts. Arguments cannot choose the cap.
create function public.vendiai_limit_auth(p_kind text,p_peer text,p_credential text) returns integer
language plpgsql security definer set search_path = '' as $$
declare cooldown integer;
begin
  if p_kind is null or p_kind not in ('login','register','reset','phone','verify','google')
    or p_peer is null or p_peer !~ '^[a-f0-9]{64}$'
    or (p_kind<>'google' and (p_credential is null or p_credential !~ '^[a-f0-9]{64}$'))
    or (p_kind='google' and p_credential is not null) then
    raise exception 'invalid_auth_budget' using errcode='22023';
  end if;
  perform vendiai_private.prune_auth_slots();
  cooldown := vendiai_private.take_auth_slot('peer',p_peer,50,60);
  if cooldown>0 then return cooldown; end if;
  case p_kind
    when 'login' then return vendiai_private.take_auth_slot('login',p_credential,14,300);
    when 'register' then return vendiai_private.take_auth_slot('mail',p_credential,4,300);
    when 'reset' then return vendiai_private.take_auth_slot('mail',p_credential,4,300);
    when 'phone' then return vendiai_private.take_auth_slot('sms',p_credential,4,300);
    when 'verify' then return vendiai_private.take_auth_slot('otp',p_credential,10,300);
    else return 0;
  end case;
end; $$;
revoke all on function public.vendiai_limit_auth(text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.vendiai_limit_auth(text,text,text) to service_role;

-- Signed-in callers can charge only their own budget. This also covers the owner's TOTP step.
create function public.vendiai_limit_account(p_action text) returns integer
language plpgsql security definer set search_path = '' as $$
declare fingerprint text;
begin
  if not vendiai_private.session_live() then raise exception 'session_required' using errcode='42501'; end if;
  if p_action is null or p_action not in ('mfa','password') then
    raise exception 'invalid_account_budget' using errcode='22023';
  end if;
  perform vendiai_private.prune_auth_slots();
  fingerprint := encode(sha256(convert_to('vendiai:account:v1:'||auth.uid()::text,'UTF8')),'hex');
  return vendiai_private.take_auth_slot(p_action,fingerprint,case when p_action='mfa' then 12 else 5 end,300);
end; $$;
revoke all on function public.vendiai_limit_account(text) from public, anon, authenticated, service_role;
grant execute on function public.vendiai_limit_account(text) to authenticated;
commit;
