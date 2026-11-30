-- =====================================================================
-- Voeu – delelinks pr. liste, nedtælling pr. liste og forslag til forbedringer
-- Kør EFTER 001, 002 og 003.
--
-- 1. Gæster kan nu få adgang til KUN én (eller flere) udvalgte lister via et
--    delelink pr. liste. Begrænsningen ligger i databasen (RLS), ikke i appen.
--    Det eksisterende gæstelink til hele familien virker fortsat.
-- 2. Hver liste (person) kan have sin egen nedtælling (en anledning).
-- 3. Alle kan sende forslag til forbedringer. Super admin læser dem.
-- =====================================================================

-- ---------- 1. Kolonner ----------
alter table public.people add column sees_all boolean not null default true;
alter table public.people add column countdown_event_id uuid references public.events(id) on delete set null;
grant select (sees_all, countdown_event_id) on public.people to authenticated;
grant update (countdown_event_id)           on public.people to authenticated;

-- Nedtællingen skal være en anledning i SAMME familie
create function public.people_check_countdown() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.countdown_event_id is not null
     and (select family_id from events where id = new.countdown_event_id) is distinct from new.family_id then
    raise exception 'Anledningen hører ikke til familien' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger people_check_countdown before insert or update of countdown_event_id on public.people
  for each row execute function public.people_check_countdown();

-- ---------- 2. Tabeller ----------
-- Hvilke lister en begrænset gæst må se
create table public.guest_lists (
  guest_id  uuid not null references public.people(id) on delete cascade,
  list_id   uuid not null references public.people(id) on delete cascade,
  primary key (guest_id, list_id)
);
-- Delelinks til én liste
create table public.share_links (
  id               uuid primary key default gen_random_uuid(),
  family_id        uuid not null references public.families(id) on delete cascade,
  scope_person_id  uuid not null references public.people(id) on delete cascade,
  token            text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_at       timestamptz not null default now()
);
create index share_links_family_idx on public.share_links (family_id);
alter table public.guest_lists enable row level security;
alter table public.share_links enable row level security;
revoke all on public.share_links from anon, authenticated;   -- kun via funktioner (token må ikke læses direkte)

-- ---------- Hjælpefunktioner til reglerne ----------
create function public.person_family(pid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select family_id from people where id = pid;
$$;

-- Må jeg se dette ønske? Begrænsede gæster ser kun ønsker på deres lister.
-- Familiens id gives med: en regel må ikke slå den række op, der lige er oprettet
-- (den er endnu ikke synlig for funktionen, og så ville "insert ... returning" fejle).
create function public.can_see_wish(wid uuid, fid uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  me people%rowtype;
begin
  select * into me from people where family_id = fid and user_id = auth.uid() limit 1;
  if not found then return false; end if;
  if me.kind <> 'guest' or me.sees_all then return true; end if;
  return exists (
    select 1 from wish_people wp join guest_lists gl on gl.list_id = wp.person_id
    where wp.wish_id = wid and gl.guest_id = me.id
  );
end $$;

-- Må jeg se denne person? Begrænsede gæster ser sig selv, deres lister og dem, der
-- har reserveret på de ønsker, de må se (så de kan se, hvem der køber hvad).
create function public.can_see_person(pid uuid, fid uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  me people%rowtype;
begin
  select * into me from people where family_id = fid and user_id = auth.uid() limit 1;
  if not found then return false; end if;
  if me.kind <> 'guest' or me.sees_all then return true; end if;
  if pid = me.id then return true; end if;
  if exists (select 1 from guest_lists where guest_id = me.id and list_id = pid) then return true; end if;
  return exists (
    select 1 from claims c
    where c.by_person_id = pid
      and exists (select 1 from wish_people wp join guest_lists gl on gl.list_id = wp.person_id and gl.guest_id = me.id
                  where wp.wish_id = c.wish_id)
  );
end $$;

-- ---------- Regler (erstatter dem fra 001) ----------
drop policy people_select      on public.people;
drop policy wishes_select      on public.wishes;
drop policy wish_people_select on public.wish_people;
drop policy claims_select      on public.claims;
drop policy claims_insert      on public.claims;
drop policy claims_update      on public.claims;
drop policy claims_delete      on public.claims;
drop policy events_select      on public.events;

create policy people_select on public.people for select to authenticated
  using (public.is_family_member(family_id) and public.can_see_person(id, family_id));

create policy wishes_select on public.wishes for select to authenticated
  using (public.is_family_member(family_id) and public.can_see_wish(id, family_id));

create policy wish_people_select on public.wish_people for select to authenticated
  using (public.is_family_member(public.wish_family(wish_id))
         and public.can_see_wish(wish_id, public.wish_family(wish_id)) and public.can_see_person(person_id, public.wish_family(wish_id)));

create policy claims_select on public.claims for select to authenticated
  using (public.is_family_member(public.wish_family(wish_id))
         and public.can_see_wish(wish_id, public.wish_family(wish_id))
         and not public.is_subject(wish_id));
create policy claims_insert on public.claims for insert to authenticated
  with check (public.is_family_member(public.wish_family(wish_id))
              and public.can_see_wish(wish_id, public.wish_family(wish_id))
              and not public.is_subject(wish_id));
create policy claims_update on public.claims for update to authenticated
  using (public.is_family_member(public.wish_family(wish_id))
         and public.can_see_wish(wish_id, public.wish_family(wish_id))
         and not public.is_subject(wish_id)
         and (by_person_id in (select public.my_person_ids())
              or public.is_family_adult(public.wish_family(wish_id))))
  with check (public.is_family_member(public.wish_family(wish_id))
              and public.can_see_wish(wish_id, public.wish_family(wish_id))
              and not public.is_subject(wish_id));
create policy claims_delete on public.claims for delete to authenticated
  using (public.is_family_member(public.wish_family(wish_id))
         and public.can_see_wish(wish_id, public.wish_family(wish_id))
         and not public.is_subject(wish_id)
         and (by_person_id in (select public.my_person_ids())
              or public.is_family_adult(public.wish_family(wish_id))));

-- Anledninger: familie-anledninger (jul) ses af alle; personlige (fødselsdage) kun hvis man må se personen
create policy events_select on public.events for select to authenticated
  using (public.is_family_member(family_id)
         and (person_id is null or public.can_see_person(person_id, family_id)));

-- Voksne kan se, hvilke lister gæster må se
grant select on public.guest_lists to authenticated;
create policy guest_lists_select on public.guest_lists for select to authenticated
  using (public.is_family_adult(public.person_family(guest_id)));

-- ---------- Delelinks ----------

-- Intern: hvad peger et link på? (familiens gæstelink = hele familien, ellers et listelink)
create function public.link_target(p_token text)
returns table (family_id uuid, scope_person_id uuid, scope_name text)
language plpgsql stable security definer set search_path = public as $$
declare t text := trim(coalesce(p_token, ''));
begin
  return query select f.id, null::uuid, null::text from families f where f.guest_token = t;
  if found then return; end if;
  return query select s.family_id, s.scope_person_id, p.name from share_links s join people p on p.id = s.scope_person_id where s.token = t;
end $$;

-- Lav et link til kun én liste (kun voksne)
create function public.create_share_link(p_family_id uuid, p_scope_person_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not public.is_family_adult(p_family_id) then
    raise exception 'Kun voksne kan oprette delelinks' using errcode = '42501';
  end if;
  if not exists (select 1 from people where id = p_scope_person_id and family_id = p_family_id and kind <> 'guest') then
    raise exception 'Vælg en person med en ønskeliste' using errcode = '22023';
  end if;
  if (select count(*) from share_links where family_id = p_family_id) >= 100 then
    raise exception 'For mange delelinks' using errcode = '54000';
  end if;
  insert into share_links (family_id, scope_person_id) values (p_family_id, p_scope_person_id) returning token into t;
  return t;
end $$;

create function public.list_share_links(p_family_id uuid)
returns table (id uuid, scope_person_id uuid, token text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_family_adult(p_family_id) then
    raise exception 'Ikke tilladt' using errcode = '42501';
  end if;
  return query select s.id, s.scope_person_id, s.token, s.created_at from share_links s
    where s.family_id = p_family_id order by s.created_at;
end $$;

-- Slet et link (nye gæster kan ikke bruge det mere; dem, der allerede er med, beholder deres adgang)
create function public.delete_share_link(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare fid uuid;
begin
  select family_id into fid from share_links where id = p_id;
  if fid is null or not public.is_family_adult(fid) then
    raise exception 'Ikke tilladt' using errcode = '42501';
  end if;
  delete from share_links where id = p_id;
end $$;

-- Erstatter funktionerne fra 003, så de også kender listelinks
create or replace function public.guest_link_info(p_token text) returns json
language plpgsql security definer set search_path = public as $$
declare
  t record;
  fname text;
begin
  if auth.uid() is null then raise exception 'Ikke logget ind' using errcode = '28000'; end if;
  select * into t from public.link_target(p_token);
  if not found then raise exception 'Linket er ugyldigt eller er skiftet ud' using errcode = 'P0001'; end if;
  select name into fname from families where id = t.family_id;
  return json_build_object(
    'family_name', fname,
    'scope_name', t.scope_name,
    'already_member', exists (select 1 from people where family_id = t.family_id and user_id = auth.uid())
  );
end $$;

create or replace function public.join_as_guest(p_token text, p_name text) returns json
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  t record;
  me people%rowtype;
  pid uuid;
  nm text := trim(coalesce(p_name, ''));
begin
  if uid is null then raise exception 'Ikke logget ind' using errcode = '28000'; end if;
  select * into t from public.link_target(p_token);
  if not found then raise exception 'Linket er ugyldigt eller er skiftet ud' using errcode = 'P0001'; end if;

  select * into me from people where family_id = t.family_id and user_id = uid limit 1;
  if found then
    if me.kind = 'guest' then
      if t.scope_person_id is null then
        update people set sees_all = true where id = me.id;                   -- familielinket giver adgang til alt
      elsif not me.sees_all then
        insert into guest_lists (guest_id, list_id) values (me.id, t.scope_person_id) on conflict do nothing;
      end if;
    end if;
    return json_build_object('family_id', t.family_id, 'person_id', me.id);
  end if;

  if char_length(nm) < 1 or char_length(nm) > 60 then
    raise exception 'Skriv dit navn' using errcode = '22023';
  end if;
  if (select count(*) from people where family_id = t.family_id) >= 200 then
    raise exception 'Familien er fuld' using errcode = '54000';
  end if;
  insert into people (family_id, name, kind, user_id, claimed_at, sees_all)
    values (t.family_id, nm, 'guest', uid, now(), t.scope_person_id is null) returning id into pid;
  if t.scope_person_id is not null then
    insert into guest_lists (guest_id, list_id) values (pid, t.scope_person_id);
  end if;
  return json_build_object('family_id', t.family_id, 'person_id', pid);
end $$;

-- ---------- 3. Forslag til forbedringer ----------
create table public.feedback (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid(),
  family_id   uuid references public.families(id) on delete set null,
  message     text not null check (char_length(message) between 3 and 2000),
  status      text not null default 'ny' check (status in ('ny', 'laest', 'faerdig')),
  created_at  timestamptz not null default now()
);
create index feedback_user_idx on public.feedback (user_id, created_at desc);
alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;

create function public.feedback_recent_count() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from feedback where user_id = auth.uid() and created_at > now() - interval '1 day';
$$;

-- Alle kan sende (max 10 i døgnet) og se deres egne; kun super admin læser alle
grant select (id, family_id, message, status, created_at) on public.feedback to authenticated;
grant insert (family_id, message) on public.feedback to authenticated;
create policy feedback_select on public.feedback for select to authenticated using (user_id = auth.uid());
create policy feedback_insert on public.feedback for insert to authenticated
  with check (user_id = auth.uid()
              and (family_id is null or public.is_family_member(family_id))
              and public.feedback_recent_count() < 10);

create function public.admin_list_feedback()
returns table (id uuid, created_at timestamptz, status text, message text, family_name text, person_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Ikke tilladt' using errcode = '42501'; end if;
  return query
    select f.id, f.created_at, f.status, f.message, fam.name, p.name
    from feedback f
    left join families fam on fam.id = f.family_id
    left join people p on p.user_id = f.user_id and p.family_id = f.family_id
    order by f.created_at desc limit 200;
end $$;

create function public.admin_set_feedback_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Ikke tilladt' using errcode = '42501'; end if;
  if p_status not in ('ny', 'laest', 'faerdig') then raise exception 'Ugyldig status' using errcode = '22023'; end if;
  update feedback set status = p_status where feedback.id = p_id;
end $$;

-- ---------- Rettigheder til funktioner ----------
revoke all on function
  public.person_family(uuid), public.can_see_wish(uuid, uuid), public.can_see_person(uuid, uuid), public.link_target(text),
  public.create_share_link(uuid, uuid), public.list_share_links(uuid), public.delete_share_link(uuid),
  public.guest_link_info(text), public.join_as_guest(text, text), public.feedback_recent_count(),
  public.admin_list_feedback(), public.admin_set_feedback_status(uuid, text)
from public, anon, authenticated;

-- link_target er kun til intern brug (kaldes af andre funktioner), ikke af appen
grant execute on function
  public.person_family(uuid), public.can_see_wish(uuid, uuid), public.can_see_person(uuid, uuid),
  public.create_share_link(uuid, uuid), public.list_share_links(uuid), public.delete_share_link(uuid),
  public.guest_link_info(text), public.join_as_guest(text, text), public.feedback_recent_count(),
  public.admin_list_feedback(), public.admin_set_feedback_status(uuid, text)
to authenticated;
