-- Run once, through Supabase migrations, as the project database owner.
begin;
create schema if not exists vendiai_private;
revoke all on schema vendiai_private from public, anon, authenticated;

create table public.plan_limits (
  id text primary key check (id in ('free','premium','business')),
  monthly_generations integer not null check (monthly_generations > 0),
  history_limit integer not null check (history_limit > 0),
  product_limit integer not null check (product_limit > 0)
);
insert into public.plan_limits values ('free',10,20,8), ('premium',100,250,100), ('business',300,1500,350);

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  updated_at timestamptz not null default now()
);
-- Only an operator or a future verified webhook may assign an entitlement.
create table public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null references public.plan_limits(id) default 'free',
  status text not null default 'active' check (status in ('active','inactive')),
  provider text,
  provider_reference text,
  active_until timestamptz,
  updated_at timestamptz not null default now(),
  unique (provider, provider_reference)
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  price text not null default '' check (char_length(price) <= 48),
  description text not null default '' check (char_length(description) <= 1000),
  features text not null default '' check (char_length(features) <= 600),
  image_path text check (image_path is null or image_path ~ ('^' || owner_id::text || '/[0-9a-f-]{36}[.]webp$')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index products_by_owner on public.products(owner_id, created_at desc, id desc);

create table public.generation_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'reserved' check (status in ('reserved','succeeded','failed','rejected')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  model text check (char_length(model) <= 120),
  unique(id, owner_id)
);
create index runs_by_owner on public.generation_runs(owner_id, created_at desc);
create index runs_by_day on public.generation_runs(created_at desc);
create index pending_runs on public.generation_runs(created_at desc) where status = 'reserved';

create function vendiai_private.valid_tags(tags text[]) returns boolean
language sql immutable set search_path = '' as $$
  select cardinality(tags) <= 8 and not exists (
    select 1 from unnest(tags) as tag where tag is null or char_length(tag) not between 1 and 42
  );
$$;
create table public.ads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  generation_id uuid not null,
  variant text not null check (variant in ('professional','catchy','persuasive')),
  platform text not null check (platform in ('facebook','instagram','tiktok','whatsapp','linkedin')),
  language text not null check (language in ('fr','en','ar')),
  product_name text not null check (char_length(trim(product_name)) between 1 and 120),
  title text not null check (char_length(trim(title)) between 1 and 150),
  intro text not null check (char_length(trim(intro)) between 1 and 350),
  body text not null check (char_length(trim(body)) between 1 and 1200),
  cta text not null check (char_length(trim(cta)) between 1 and 250),
  hashtags text[] not null default '{}' check (vendiai_private.valid_tags(hashtags)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, generation_id, variant),
  foreign key (generation_id, owner_id) references public.generation_runs(id, owner_id) on delete cascade
);
create index ads_by_owner on public.ads(owner_id, created_at desc, id desc);
create index ads_by_platform on public.ads(owner_id, platform, created_at desc);

alter table public.plan_limits enable row level security;
alter table public.profiles enable row level security;
alter table public.subscriptions enable row level security;
alter table public.products enable row level security;
alter table public.ads enable row level security;
alter table public.generation_runs enable row level security;

revoke all on public.plan_limits, public.profiles, public.subscriptions, public.products, public.ads, public.generation_runs from public, anon, authenticated;
grant select on public.plan_limits, public.profiles, public.subscriptions, public.products, public.ads to authenticated;
grant select (id, owner_id, status, created_at) on public.generation_runs to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant insert (name, price, description, features, image_path), update (name, price, description, features, image_path) on public.products to authenticated;
grant insert (generation_id, variant, platform, language, product_name, title, intro, body, cta, hashtags), update (title, intro, body, cta, hashtags) on public.ads to authenticated;
grant delete on public.products, public.ads to authenticated;
grant select, insert, update on public.subscriptions to service_role;

create policy "read plan limits" on public.plan_limits for select to authenticated using (true);
create policy "read own profile" on public.profiles for select to authenticated using ((select auth.uid()) = user_id);
create policy "update own profile" on public.profiles for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "read own plan" on public.subscriptions for select to authenticated using ((select auth.uid()) = user_id);
create policy "own products" on public.products for all to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "own ads" on public.ads for all to authenticated using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "read own usage" on public.generation_runs for select to authenticated using ((select auth.uid()) = owner_id);

create function vendiai_private.create_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(user_id,display_name)
    values(new.id, left(trim(coalesce(new.raw_user_meta_data->>'display_name','')),80)) on conflict do nothing;
  return new;
end; $$;
create trigger vendiai_profile_on_signup after insert on auth.users for each row execute function vendiai_private.create_profile();
insert into public.profiles(user_id,display_name)
  select id, left(trim(coalesce(raw_user_meta_data->>'display_name','')),80) from auth.users on conflict do nothing;

create function vendiai_private.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end; $$;
create trigger profile_touch before update on public.profiles for each row execute function vendiai_private.touch_updated_at();
create trigger subscription_touch before update on public.subscriptions for each row execute function vendiai_private.touch_updated_at();
create trigger product_touch before update on public.products for each row execute function vendiai_private.touch_updated_at();
create trigger ad_touch before update on public.ads for each row execute function vendiai_private.touch_updated_at();

create function vendiai_private.plan_for(p_user uuid) returns public.plan_limits
language sql stable security definer set search_path = '' as $$
  select p.* from public.plan_limits p
  where p.id = coalesce((select s.plan from public.subscriptions s where s.user_id=p_user and s.status='active' and (s.active_until is null or s.active_until > now())), 'free');
$$;

create function vendiai_private.check_record_limit() returns trigger language plpgsql security definer set search_path = '' as $$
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
    if not exists (select 1 from public.generation_runs g where g.id=new.generation_id and g.owner_id=new.owner_id and g.status='succeeded') then
      raise exception 'generation_required' using errcode = '42501';
    end if;
    if (select count(*) from public.ads where owner_id=new.owner_id) >= caps.history_limit then
      raise exception 'history_limit' using errcode = 'P0001';
    end if;
  end if;
  return new;
end; $$;
create trigger product_limit before insert on public.products for each row execute function vendiai_private.check_record_limit();
create trigger history_limit before insert on public.ads for each row execute function vendiai_private.check_record_limit();

-- A single short transaction reserves a credit across all app replicas. It never stores a prompt.
create function public.vendiai_reserve_generation(p_user uuid, p_daily_limit integer, p_parallel_limit integer)
returns table (ticket uuid, reason text, used integer, monthly_limit integer)
language plpgsql security definer set search_path = '' as $$
declare caps public.plan_limits; monthly_used integer; moment timestamptz := clock_timestamp(); reserved_id uuid;
begin
  if p_user is null or p_daily_limit is null or p_parallel_limit is null or p_daily_limit not between 1 and 2000 or p_parallel_limit not between 1 and 20 then
    raise exception 'invalid_reservation' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(58637761);
  moment := clock_timestamp();
  caps := vendiai_private.plan_for(p_user);
  select count(*)::integer into monthly_used from public.generation_runs g
    where g.owner_id = p_user and g.created_at >= (date_trunc('month', moment at time zone 'UTC') at time zone 'UTC');
  if monthly_used >= caps.monthly_generations then return query select null::uuid,'quota'::text,monthly_used,caps.monthly_generations; return; end if;
  if exists (select 1 from public.generation_runs g where g.owner_id=p_user and g.status='reserved' and g.created_at >= moment - interval '50 seconds')
    or (select count(*) from public.generation_runs g where g.owner_id=p_user and g.created_at >= moment - interval '1 minute') >= 3 then
    return query select null::uuid,'rate'::text,monthly_used,caps.monthly_generations; return;
  end if;
  if (select count(*) from public.generation_runs g where g.created_at >= (date_trunc('day', moment at time zone 'UTC') at time zone 'UTC')) >= p_daily_limit then
    return query select null::uuid,'budget'::text,monthly_used,caps.monthly_generations; return;
  end if;
  if (select count(*) from public.generation_runs g where g.status='reserved' and g.created_at >= moment - interval '50 seconds') >= p_parallel_limit then
    return query select null::uuid,'capacity'::text,monthly_used,caps.monthly_generations; return;
  end if;
  insert into public.generation_runs(owner_id,created_at) values (p_user,moment) returning id into reserved_id;
  return query select reserved_id,null::text,monthly_used+1,caps.monthly_generations;
end; $$;

create function public.vendiai_finish_generation(p_ticket uuid, p_user uuid, p_status text, p_model text, p_input integer default null, p_output integer default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_status is null or p_status not in ('succeeded','failed','rejected') then raise exception 'invalid_status' using errcode = '22023'; end if;
  update public.generation_runs set status=p_status, completed_at=now(), model=left(p_model,120), input_tokens=p_input, output_tokens=p_output
    where id=p_ticket and owner_id=p_user and status='reserved';
  return found;
end; $$;
revoke all on function public.vendiai_reserve_generation(uuid,integer,integer), public.vendiai_finish_generation(uuid,uuid,text,text,integer,integer) from public, anon, authenticated;
grant execute on function public.vendiai_reserve_generation(uuid,integer,integer), public.vendiai_finish_generation(uuid,uuid,text,text,integer,integer) to service_role;

create function public.vendiai_workspace_stats() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'login_required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'products', (select count(*) from public.products where owner_id=u),
    'saved', (select count(*) from public.ads where owner_id=u),
    'generated', (select count(*) * 3 from public.generation_runs where owner_id=u and status='succeeded'),
    'used', (select count(*) from public.generation_runs where owner_id=u and created_at >= (date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'))
  );
end; $$;
revoke all on function public.vendiai_workspace_stats() from public, anon, authenticated;
grant execute on function public.vendiai_workspace_stats() to authenticated;

revoke all on all functions in schema vendiai_private from public, anon, authenticated;
-- Check constraints invoke this specific pure function by OID, not through a public RPC.
grant execute on function vendiai_private.valid_tags(text[]) to authenticated;

-- Direct storage API callers are limited as well. Leave room for one replacement and recovery of incomplete uploads.
create function vendiai_private.allow_product_image() returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); caps public.plan_limits;
begin
  if v_actor is null then return false; end if;
  perform pg_advisory_xact_lock(hashtext('vendiai_images'), hashtext(v_actor::text));
  caps := vendiai_private.plan_for(v_actor);
  return (select count(*) from storage.objects o where o.bucket_id='product-images' and o.name like (v_actor::text || '/%')) < caps.product_limit + 3;
end; $$;
revoke all on function vendiai_private.allow_product_image() from public, anon, authenticated;
grant execute on function vendiai_private.allow_product_image() to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images','product-images',false,2097152,array['image/webp'])
on conflict (id) do update set public=false, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;
create policy "read own product images" on storage.objects for select to authenticated using (
  bucket_id='product-images' and split_part(name,'/',1)=(select auth.uid())::text
);
create policy "insert own product images" on storage.objects for insert to authenticated with check (
  bucket_id='product-images' and name ~ ('^' || (select auth.uid())::text || '/[0-9a-f-]{36}[.]webp$') and vendiai_private.allow_product_image()
);
create policy "remove own product images" on storage.objects for delete to authenticated using (
  bucket_id='product-images' and split_part(name,'/',1)=(select auth.uid())::text
);
commit;
