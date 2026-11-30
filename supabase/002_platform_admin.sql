-- =====================================================================
-- Deseo – super admin (support) og revisionslog
-- Kør EFTER 001_schema.sql.
--
-- En super admin kan finde en person og lave et NYT magisk link (fx hvis en
-- voksen har mistet sin telefon, og ejeren ikke kan hjælpe). Det gamle link
-- kan ikke findes frem: der gemmes kun et hash, aldrig selve linket.
-- Hver handling skrives i audit_log.
--
-- Du gør dig selv til super admin ved at indsætte dit enheds-id (vises i appen
-- under Indstillinger → "Enheds-id") i platform_admins. Det kan kun ske her i
-- SQL Editor, aldrig fra appen:
--   insert into public.platform_admins (user_id, note) values ('<enheds-id>', 'Rasmus');
-- =====================================================================

create table public.platform_admins (
  user_id     uuid primary key,
  note        text,
  created_at  timestamptz not null default now()
);

create table public.audit_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor      uuid,
  action     text not null,
  family_id  uuid,
  person_id  uuid,
  detail     jsonb
);
create index audit_log_family_idx on public.audit_log (family_id, at desc);

-- Ingen regler = ingen adgang fra appen. Kun funktionerne nedenfor og SQL Editor.
alter table public.platform_admins enable row level security;
alter table public.audit_log       enable row level security;
revoke all on public.platform_admins from anon, authenticated;
revoke all on public.audit_log       from anon, authenticated;

create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid());
$$;

-- Søg på familie- eller personnavn
create function public.admin_find(p_query text)
returns table (family_id uuid, family_name text, person_id uuid, person_name text,
               kind text, is_owner boolean, claimed boolean)
language plpgsql security definer set search_path = public as $$
declare q text := trim(coalesce(p_query, ''));
begin
  if not public.is_platform_admin() then
    raise exception 'Ikke tilladt' using errcode = '42501';
  end if;
  if char_length(q) < 2 then
    raise exception 'Skriv mindst 2 bogstaver' using errcode = '22023';
  end if;
  insert into audit_log (actor, action, detail) values (auth.uid(), 'admin_find', jsonb_build_object('query', q));
  return query
    select f.id, f.name, p.id, p.name, p.kind, p.is_owner, (p.user_id is not null)
    from people p join families f on f.id = p.family_id
    where f.name ilike '%' || q || '%' or p.name ilike '%' || q || '%'
    order by f.name, p.name
    limit 50;
end $$;

-- Nyt magisk link til en person (gamle links og enheder holder op med at virke,
-- når det nye bruges)
create function public.admin_create_invite(p_person_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  p people%rowtype;
  token text;
begin
  if not public.is_platform_admin() then
    raise exception 'Ikke tilladt' using errcode = '42501';
  end if;
  select * into p from people where id = p_person_id;
  if not found then raise exception 'Personen findes ikke' using errcode = 'P0002'; end if;
  if p.kind = 'child' then raise exception 'Børn har ingen enhed' using errcode = '22023'; end if;
  token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  update people
     set invite_hash = encode(sha256(convert_to(token, 'utf8')), 'hex'),
         invite_expires = now() + interval '14 days'
   where id = p_person_id;
  insert into audit_log (actor, action, family_id, person_id)
    values (auth.uid(), 'admin_create_invite', p.family_id, p.id);
  return token;
end $$;

revoke all on function public.is_platform_admin(), public.admin_find(text), public.admin_create_invite(uuid)
  from public, anon, authenticated;
grant execute on function public.is_platform_admin(), public.admin_find(text), public.admin_create_invite(uuid)
  to authenticated;
