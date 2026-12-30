begin;

-- Existing tickets are ad generations. Keep old binaries usable while deploying this migration.
alter table public.generation_runs add column kind text not null default 'ads'
  check (kind in ('ads', 'strategy', 'research'));
grant select (kind) on public.generation_runs to authenticated;

create function public.vendiai_reserve_ai(p_user uuid, p_daily_limit integer, p_parallel_limit integer, p_kind text)
returns table (ticket uuid, reason text, used integer, monthly_limit integer)
language plpgsql security definer set search_path = '' as $$
declare caps public.plan_limits; monthly_used integer; moment timestamptz; reserved_id uuid;
begin
  if p_user is null or p_kind is null or p_kind not in ('ads','strategy','research')
    or p_daily_limit is null or p_parallel_limit is null or p_daily_limit not between 1 and 2000
    or p_parallel_limit not between 1 and 20 then
    raise exception 'invalid_reservation' using errcode = '22023';
  end if;
  -- Keep the same lock for all modes and older deployments. No brief, question or source is stored here.
  perform pg_advisory_xact_lock(58637761);
  moment := clock_timestamp();
  caps := vendiai_private.plan_for(p_user);
  select count(*)::integer into monthly_used from public.generation_runs g
    where g.owner_id = p_user and g.created_at >= (date_trunc('month', moment at time zone 'UTC') at time zone 'UTC');
  if monthly_used >= caps.monthly_generations then
    return query select null::uuid,'quota'::text,monthly_used,caps.monthly_generations; return;
  end if;
  -- Long enough for the longest bounded provider call plus quota finalization. Abandoned slots expire.
  if exists (select 1 from public.generation_runs g where g.owner_id=p_user and g.status='reserved' and g.created_at >= moment - interval '75 seconds')
    or (select count(*) from public.generation_runs g where g.owner_id=p_user and g.created_at >= moment - interval '1 minute') >= 3 then
    return query select null::uuid,'rate'::text,monthly_used,caps.monthly_generations; return;
  end if;
  if (select count(*) from public.generation_runs g where g.created_at >= (date_trunc('day', moment at time zone 'UTC') at time zone 'UTC')) >= p_daily_limit then
    return query select null::uuid,'budget'::text,monthly_used,caps.monthly_generations; return;
  end if;
  if (select count(*) from public.generation_runs g where g.status='reserved' and g.created_at >= moment - interval '75 seconds') >= p_parallel_limit then
    return query select null::uuid,'capacity'::text,monthly_used,caps.monthly_generations; return;
  end if;
  insert into public.generation_runs(owner_id,created_at,kind) values (p_user,moment,p_kind) returning id into reserved_id;
  return query select reserved_id,null::text,monthly_used+1,caps.monthly_generations;
end; $$;
revoke all on function public.vendiai_reserve_ai(uuid,integer,integer,text) from public, anon, authenticated;
grant execute on function public.vendiai_reserve_ai(uuid,integer,integer,text) to service_role;

create or replace function public.vendiai_reserve_generation(p_user uuid, p_daily_limit integer, p_parallel_limit integer)
returns table (ticket uuid, reason text, used integer, monthly_limit integer)
language sql security definer set search_path = '' as $$
  select * from public.vendiai_reserve_ai(p_user,p_daily_limit,p_parallel_limit,'ads');
$$;

create or replace function vendiai_private.check_record_limit() returns trigger language plpgsql security definer set search_path = '' as $$
declare caps public.plan_limits;
begin
  if new.owner_id is null then raise exception 'owner_required' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('vendiai_' || tg_table_name), hashtext(new.owner_id::text));
  caps := vendiai_private.plan_for(new.owner_id);
  if tg_table_name = 'products' then
    if (select count(*) from public.products where owner_id=new.owner_id) >= caps.product_limit then
      raise exception 'product_limit' using errcode = 'P0001';
    end if;
  elsif tg_table_name = 'ads' then
    if not exists (select 1 from public.generation_runs g where g.id=new.generation_id and g.owner_id=new.owner_id and g.status='succeeded' and g.kind='ads') then
      raise exception 'generation_required' using errcode = '42501';
    end if;
    if (select count(*) from public.ads where owner_id=new.owner_id) >= caps.history_limit then
      raise exception 'history_limit' using errcode = 'P0001';
    end if;
  end if;
  return new;
end; $$;

create or replace function public.vendiai_workspace_stats() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'login_required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'products', (select count(*) from public.products where owner_id=u),
    'saved', (select count(*) from public.ads where owner_id=u),
    'generated', (select count(*) * 3 from public.generation_runs where owner_id=u and status='succeeded' and kind='ads'),
    'used', (select count(*) from public.generation_runs where owner_id=u and created_at >= (date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'))
  );
end; $$;

commit;
