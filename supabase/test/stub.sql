-- KUN TIL LOKAL TEST. Må ikke køres i Supabase.
-- Efterligner de dele af Supabase, schema.sql afhænger af.

create schema if not exists auth;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;

-- Som i Supabase: id'et ligger i JWT-claim 'sub'
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

-- Værste tilfælde: Supabase giver som standard alt til anon/authenticated på nye tabeller.
-- schema.sql skal lukke det igen.
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables    to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;

-- Testhjælpere
create schema if not exists test;
grant usage on schema test to public;

create or replace function test.eq(label text, got anyelement, want anyelement) returns void language plpgsql as $$
begin
  if got is not distinct from want then raise notice 'PASS  %', label;
  else raise exception 'FAIL  % (fik %, ventede %)', label, got, want; end if;
end $$;

-- Antal rækker et udsagn returnerer
create or replace function test.rows(q text) returns bigint language plpgsql as $$
declare n bigint;
begin execute 'select count(*) from (' || q || ') t' into n; return n; end $$;

-- Antal rækker et INSERT/UPDATE/DELETE rammer (0 hvis reglerne filtrerer det væk)
create or replace function test.affected(q text) returns bigint language plpgsql as $$
declare n bigint;
begin execute q; get diagnostics n = row_count; return n; end $$;

-- Udsagnet SKAL fejle (fx rettighed/regel)
create or replace function test.fails(label text, q text) returns void language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    raise notice 'PASS  % (afvist: %)', label, sqlerrm; return;
  end;
  raise exception 'FAIL  % (blev IKKE afvist)', label;
end $$;

grant execute on all functions in schema test to public;
