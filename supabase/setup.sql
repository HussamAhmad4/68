-- 68 (formerly Heat Receipts): database setup for accounts (Phase 1).
-- How to use: open your Supabase project, go to SQL Editor, paste this whole file, press Run.
-- It is safe to run again: it only creates what is missing and replaces the functions and rules.
--
-- What it makes:
--   profiles   one row per person (tenant or landlord), made automatically at sign up
--   buildings  a landlord's buildings or private homes, each with an invite code for tenants
--   readings   a tenant's heat log entries, stamped with the server's time when first saved
-- Privacy rules (row level security):
--   a tenant sees only their own profile and log, and the building they joined
--   a landlord sees only their own buildings, the tenants who joined them,
--   and the logs of those tenants who chose to share with their landlord

-- ---------- Tables ----------
create table if not exists public.buildings (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  address text not null default '' check (char_length(address) <= 200),
  kind text not null default 'building' check (kind in ('building', 'house')),
  invite_code text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'tenant' check (role in ('tenant', 'landlord')),
  full_name text not null default '' check (char_length(full_name) <= 120),
  home_type text check (home_type in ('building', 'house')),
  address text not null default '' check (char_length(address) <= 200),
  unit text not null default '' check (char_length(unit) <= 40),
  building_id uuid references public.buildings(id) on delete set null,
  share_with_landlord boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.readings (
  tenant_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,40}$'),
  when_at timestamptz not null,
  inside numeric not null,
  data jsonb not null check (pg_column_size(data) < 8000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id)
);
create index if not exists readings_tenant_when on public.readings (tenant_id, when_at desc);
create index if not exists profiles_building on public.profiles (building_id);
create index if not exists buildings_landlord on public.buildings (landlord_id);

-- ---------- Helpers ----------
-- Short invite codes with no look-alike letters (no 0/O, 1/I/L).
create or replace function public.new_invite_code() returns text
language plpgsql volatile set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  code text;
begin
  loop
    code := '';
    for i in 1..6 loop
      code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.buildings where invite_code = code);
  end loop;
  return code;
end $$;

create or replace function public.buildings_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.landlord_id := auth.uid();
  new.invite_code := public.new_invite_code();
  new.created_at := now();
  return new;
end $$;
drop trigger if exists buildings_before_insert on public.buildings;
create trigger buildings_before_insert before insert on public.buildings
  for each row execute function public.buildings_before_insert();

-- Make the profile when someone signs up, from the details they gave on the sign up form.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, role, full_name, home_type, address, unit)
  values (
    new.id,
    case when m->>'role' = 'landlord' then 'landlord' else 'tenant' end,
    left(coalesce(m->>'full_name', ''), 120),
    case when m->>'home_type' in ('building', 'house') then m->>'home_type' end,
    left(coalesce(m->>'address', ''), 200),
    left(coalesce(m->>'unit', ''), 40)
  )
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- The server decides when a reading was first saved, so the "logged at" time can't be backdated.
create or replace function public.readings_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    new.created_at := old.created_at;
    new.tenant_id := old.tenant_id;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists readings_stamp on public.readings;
create trigger readings_stamp before insert or update on public.readings
  for each row execute function public.readings_stamp();

-- Ids of the buildings the signed-in landlord owns.
create or replace function public.my_building_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from public.buildings where landlord_id = auth.uid()
$$;

-- The building the signed-in tenant joined.
create or replace function public.my_joined_building() returns uuid
language sql stable security definer set search_path = public as $$
  select building_id from public.profiles where id = auth.uid()
$$;

-- True if the signed-in landlord may read this tenant's log.
create or replace function public.landlord_can_read(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p join public.buildings b on b.id = p.building_id
    where p.id = t and p.share_with_landlord and b.landlord_id = auth.uid()
  )
$$;

-- A tenant joins a building with the landlord's invite code.
create or replace function public.join_building(code text, unit_no text default null)
returns table (building_id uuid, name text, address text, kind text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare b public.buildings;
begin
  if auth.uid() is null then raise exception 'Please log in first'; end if;
  if (select role from public.profiles where id = auth.uid()) <> 'tenant' then
    raise exception 'Only tenants can join a building';
  end if;
  select * into b from public.buildings where invite_code = upper(trim(code));
  if not found then raise exception 'That invite code was not found'; end if;
  update public.profiles set
    building_id = b.id,
    home_type = b.kind,
    unit = coalesce(nullif(left(trim(unit_no), 40), ''), profiles.unit),
    address = case when profiles.address = '' then b.address else profiles.address end
  where id = auth.uid();
  return query select b.id, b.name, b.address, b.kind;
end $$;

create or replace function public.leave_building() returns void
language sql security definer set search_path = public as $$
  update public.profiles set building_id = null where id = auth.uid()
$$;

-- ---------- Privacy rules ----------
alter table public.profiles enable row level security;
alter table public.buildings enable row level security;
alter table public.readings enable row level security;

drop policy if exists "see own profile or my tenants" on public.profiles;
create policy "see own profile or my tenants" on public.profiles for select to authenticated
  using (id = auth.uid() or building_id in (select public.my_building_ids()));
drop policy if exists "edit own profile" on public.profiles;
create policy "edit own profile" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "landlord manages own buildings" on public.buildings;
create policy "landlord manages own buildings" on public.buildings for all to authenticated
  using (landlord_id = auth.uid())
  with check (landlord_id = auth.uid() and (select role from public.profiles where id = auth.uid()) = 'landlord');
drop policy if exists "tenant sees joined building" on public.buildings;
create policy "tenant sees joined building" on public.buildings for select to authenticated
  using (id = public.my_joined_building());

drop policy if exists "tenant manages own log" on public.readings;
create policy "tenant manages own log" on public.readings for all to authenticated
  using (tenant_id = auth.uid()) with check (tenant_id = auth.uid());
drop policy if exists "landlord reads shared logs" on public.readings;
create policy "landlord reads shared logs" on public.readings for select to authenticated
  using (public.landlord_can_read(tenant_id));

-- People can change their own details, but not their role or building (that goes through join_building).
revoke all on public.profiles, public.buildings, public.readings from anon;
revoke update on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, home_type, address, unit, share_with_landlord) on public.profiles to authenticated;
revoke update on public.buildings from authenticated;
grant select, insert, delete on public.buildings to authenticated;
grant update (name, address, kind) on public.buildings to authenticated;
grant select, insert, update, delete on public.readings to authenticated;
revoke execute on function public.join_building(text, text), public.leave_building(),
  public.my_building_ids(), public.my_joined_building(), public.landlord_can_read(uuid), public.new_invite_code() from anon, public;
grant execute on function public.join_building(text, text), public.leave_building(),
  public.my_building_ids(), public.my_joined_building(), public.landlord_can_read(uuid) to authenticated;
