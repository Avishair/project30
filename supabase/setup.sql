-- PROJECT 30 — Supabase database setup
-- Paste this whole file into Supabase > SQL Editor > New query, then press Run.
-- It is safe to run more than once.
--
-- What it creates:
--   vaults  : one row per user holding the *wrapped* (encrypted) data key. Useless without your secret phrase.
--   records : your data, every row encrypted on your device before upload.
--   push_records() : saves changes and detects conflicting edits from two devices.
-- Row Level Security: each signed-in user can only read and write their own rows.
-- Anonymous (not signed in) visitors get no access at all.

create sequence if not exists public.records_seq;

create table if not exists public.vaults (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.records (
  user_id    uuid   not null default auth.uid() references auth.users(id) on delete cascade,
  id         text   not null check (length(id) between 3 and 200),
  collection text   not null check (length(collection) between 1 and 40),
  iv         text   not null check (length(iv) between 8 and 64),
  ct         text   not null check (length(ct) <= 1000000),
  rev        integer not null default 1,
  deleted    boolean not null default false,
  seq        bigint  not null default nextval('public.records_seq'),
  device     text,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists records_user_seq on public.records (user_id, seq);

-- ---------- Row Level Security ----------
alter table public.vaults  enable row level security;
alter table public.records enable row level security;
alter table public.vaults  force row level security;
alter table public.records force row level security;

drop policy if exists vaults_own_select on public.vaults;
drop policy if exists vaults_own_insert on public.vaults;
drop policy if exists vaults_own_update on public.vaults;
create policy vaults_own_select on public.vaults for select to authenticated using (user_id = (select auth.uid()));
create policy vaults_own_insert on public.vaults for insert to authenticated with check (user_id = (select auth.uid()));
create policy vaults_own_update on public.vaults for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists records_own_select on public.records;
drop policy if exists records_own_insert on public.records;
drop policy if exists records_own_update on public.records;
create policy records_own_select on public.records for select to authenticated using (user_id = (select auth.uid()));
create policy records_own_insert on public.records for insert to authenticated with check (user_id = (select auth.uid()));
create policy records_own_update on public.records for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- No delete policy: rows are never hard-deleted from the app (deletions sync as encrypted tombstones).

-- ---------- Privileges ----------
revoke all on public.vaults  from anon, public;
revoke all on public.records from anon, public;
revoke all on sequence public.records_seq from anon, public;
grant select, insert, update on public.vaults  to authenticated;
grant select, insert, update on public.records to authenticated;
grant usage on sequence public.records_seq to authenticated;

-- ---------- Save changes with conflict detection ----------
create or replace function public.push_records(items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  it   jsonb;
  res  jsonb := '[]'::jsonb;
  me   uuid := auth.uid();
  base integer;
  r    record;
begin
  if me is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 500 then
    raise exception 'invalid batch';
  end if;

  for it in select value from jsonb_array_elements(items) loop
    base := coalesce((it->>'base_rev')::integer, 0);

    if base = 0 then
      insert into public.records (user_id, id, collection, iv, ct, deleted, rev, device)
      values (me, it->>'id', it->>'collection', it->>'iv', it->>'ct', coalesce((it->>'deleted')::boolean, false), 1, it->>'device')
      on conflict (user_id, id) do nothing
      returning rev, seq into r;
    else
      update public.records
         set iv = it->>'iv', ct = it->>'ct', deleted = coalesce((it->>'deleted')::boolean, false),
             rev = public.records.rev + 1, seq = nextval('public.records_seq'), updated_at = now(), device = it->>'device'
       where user_id = me and public.records.id = it->>'id' and public.records.rev = base
      returning public.records.rev, public.records.seq into r;
    end if;

    if found then
      res := res || jsonb_build_array(jsonb_build_object('id', it->>'id', 'status', 'ok', 'rev', r.rev, 'seq', r.seq));
    else
      select x.rev, x.collection, x.iv, x.ct, x.deleted into r
        from public.records x where x.user_id = me and x.id = it->>'id';
      if found then
        res := res || jsonb_build_array(jsonb_build_object('id', it->>'id', 'status', 'conflict', 'rev', r.rev,
               'collection', r.collection, 'iv', r.iv, 'ct', r.ct, 'deleted', r.deleted));
      else
        res := res || jsonb_build_array(jsonb_build_object('id', it->>'id', 'status', 'missing'));
      end if;
    end if;
  end loop;
  return res;
end;
$$;

revoke all on function public.push_records(jsonb) from public, anon;
grant execute on function public.push_records(jsonb) to authenticated;

-- Quick self-check: should list both tables with rls_enabled = true
select relname as table_name, relrowsecurity as rls_enabled
from pg_class where relname in ('vaults', 'records') and relnamespace = 'public'::regnamespace;
