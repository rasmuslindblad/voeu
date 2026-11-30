-- =====================================================================
-- Ønskeliste v2 – database og adgangsregler (Supabase / Postgres)
--
-- Kør hele filen ÉN gang i Supabase: SQL Editor → New query → indsæt → Run.
-- Forudsætter: "Allow anonymous sign-ins" er slået til (Authentication).
--
-- Principper
--  * Ingen login: hver enhed er en anonym bruger (auth.uid()).
--  * En enhed bliver til en PERSON i en familie via et engangs-invitationslink.
--  * Børn har ingen enhed; voksne ("adult") styrer deres lister.
--  * Gæster ("guest", fx bedsteforældre) kan se alt og reservere/købe.
--  * Status (reserveret/købt) ligger i tabellen `claims` og er SKJULT for den
--    eller dem, ønsket er til. Det håndhæves i databasen (RLS), ikke i appen.
-- =====================================================================

-- ---------- Tabeller ----------

create table public.families (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 80),
  created_by  uuid not null default auth.uid(),
  created_at  timestamptz not null default now()
);

create table public.people (
  id              uuid primary key default gen_random_uuid(),
  family_id       uuid not null references public.families(id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 60),
  kind            text not null check (kind in ('adult', 'child', 'guest')),
  birthday        date,
  is_owner        boolean not null default false,
  user_id         uuid,           -- den anonyme konto (enhed). Aldrig synlig for klienter.
  invite_hash     text,           -- hash af engangslink. Aldrig synlig for klienter.
  invite_expires  timestamptz,
  claimed_at      timestamptz,
  created_at      timestamptz not null default now(),
  check (not is_owner or kind = 'adult')
);
create unique index people_family_user_uq on public.people (family_id, user_id) where user_id is not null;
create unique index people_one_owner_uq   on public.people (family_id) where is_owner;
create unique index people_invite_uq      on public.people (invite_hash) where invite_hash is not null;
create index people_user_idx   on public.people (user_id);
create index people_family_idx on public.people (family_id);

create table public.wishes (
  id           uuid primary key default gen_random_uuid(),
  family_id    uuid not null references public.families(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 200),
  url          text check (url is null or url ~* '^https?://'),
  image        text check (image is null or image ~* '^https?://'),
  price        integer check (price is null or (price >= 0 and price < 1000000)),  -- hele kr.
  note         text check (char_length(note) <= 300),
  is_favorite  boolean not null default false,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now()
);
create index wishes_family_idx on public.wishes (family_id);

-- Hvem et ønske er TIL (flere = fælles ønske)
create table public.wish_people (
  wish_id    uuid not null references public.wishes(id) on delete cascade,
  person_id  uuid not null references public.people(id) on delete cascade,
  primary key (wish_id, person_id)
);
create index wish_people_person_idx on public.wish_people (person_id);

-- Status. Adskilt fra wishes, så den kan skjules for dem, ønsket er til.
create table public.claims (
  wish_id       uuid primary key references public.wishes(id) on delete cascade,
  status        text not null check (status in ('reserved', 'bought')),
  by_person_id  uuid references public.people(id) on delete set null,
  updated_at    timestamptz not null default now()
);

-- Anledninger med nedtælling (jul, fødselsdage, egne datoer)
create table public.events (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  kind        text not null default 'custom' check (kind in ('christmas', 'birthday', 'custom')),
  event_date  date not null,
  person_id   uuid references public.people(id) on delete cascade,
  recurring   boolean not null default false,   -- gentages hvert år (dag + måned)
  created_at  timestamptz not null default now()
);
create index events_family_idx on public.events (family_id);

-- ---------- Hjælpefunktioner (bruges af reglerne) ----------
-- SECURITY DEFINER, så de kan slå op uden at selv blive stoppet af reglerne.

create function public.is_family_member(fid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from people where family_id = fid and user_id = auth.uid());
$$;

create function public.is_family_adult(fid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from people where family_id = fid and user_id = auth.uid() and kind = 'adult');
$$;

create function public.is_family_owner(fid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from people where family_id = fid and user_id = auth.uid() and is_owner);
$$;

create function public.my_person_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from people where user_id = auth.uid();
$$;

create function public.my_person(fid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from people where family_id = fid and user_id = auth.uid() limit 1;
$$;

create function public.wish_family(wid uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select family_id from wishes where id = wid;
$$;

-- Er jeg (denne enhed) en af dem, ønsket er til?
create function public.is_subject(wid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from wish_people wp join people p on p.id = wp.person_id
    where wp.wish_id = wid and p.user_id = auth.uid()
  );
$$;

-- ---------- Triggere ----------

-- Hvem der reserverer sættes af databasen (kan ikke forfalskes af appen)
create function public.claims_set_actor() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.by_person_id := public.my_person(public.wish_family(new.wish_id));
  new.updated_at := now();
  return new;
end $$;
create trigger claims_before_insert before insert on public.claims
  for each row execute function public.claims_set_actor();

create function public.claims_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger claims_before_update before update on public.claims
  for each row execute function public.claims_touch();

-- ---------- Rettigheder pr. kolonne ----------
-- Start med at lukke alt, åbn derefter kun det nødvendige.
-- Anonyme (ikke-loggede) kald får ingenting.

alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant usage on schema public to authenticated;

-- families (created_by er skjult)
grant select (id, name, created_at) on public.families to authenticated;
grant update (name)                 on public.families to authenticated;

-- people (user_id og invite_* er skjult)
grant select (id, family_id, name, kind, birthday, is_owner, claimed_at, created_at) on public.people to authenticated;
grant insert (family_id, name, kind, birthday) on public.people to authenticated;
grant update (name, birthday)                  on public.people to authenticated;
grant delete                                   on public.people to authenticated;

-- wishes (created_by er skjult)
grant select (id, family_id, title, url, image, price, note, is_favorite, created_at) on public.wishes to authenticated;
grant insert (family_id, title, url, image, price, note, is_favorite) on public.wishes to authenticated;
grant update (title, url, image, price, note, is_favorite)            on public.wishes to authenticated;
grant delete                                                          on public.wishes to authenticated;

-- wish_people
grant select, insert, delete on public.wish_people to authenticated;

-- claims (by_person_id sættes af triggeren, kan ikke angives af appen)
grant select                     on public.claims to authenticated;
grant insert (wish_id, status)   on public.claims to authenticated;
grant update (status)            on public.claims to authenticated;
grant delete                     on public.claims to authenticated;

-- events
grant select                                                       on public.events to authenticated;
grant insert (family_id, name, kind, event_date, person_id, recurring) on public.events to authenticated;
grant update (name, event_date, recurring)                          on public.events to authenticated;
grant delete                                                        on public.events to authenticated;

-- ---------- Row Level Security ----------

alter table public.families    enable row level security;
alter table public.people      enable row level security;
alter table public.wishes      enable row level security;
alter table public.wish_people enable row level security;
alter table public.claims      enable row level security;
alter table public.events      enable row level security;

-- families: kun medlemmer ser den; kun ejeren omdøber. Oprettes/slettes via funktioner.
create policy families_select on public.families for select to authenticated
  using (public.is_family_member(id));
create policy families_update on public.families for update to authenticated
  using (public.is_family_owner(id)) with check (public.is_family_owner(id));

-- people
create policy people_select on public.people for select to authenticated
  using (public.is_family_member(family_id));
-- Voksne tilføjer børn og gæster; kun ejeren tilføjer voksne
create policy people_insert on public.people for insert to authenticated
  with check (public.is_family_adult(family_id)
              and (kind <> 'adult' or public.is_family_owner(family_id)));
-- Ejeren redigerer alle; voksne redigerer børn/gæster og sig selv
create policy people_update on public.people for update to authenticated
  using (public.is_family_owner(family_id)
         or (public.is_family_adult(family_id) and kind <> 'adult')
         or id in (select public.my_person_ids()))
  with check (public.is_family_owner(family_id)
         or (public.is_family_adult(family_id) and kind <> 'adult')
         or id in (select public.my_person_ids()));
-- Kun ejeren sletter personer (dog ikke sig selv)
create policy people_delete on public.people for delete to authenticated
  using (public.is_family_owner(family_id) and not is_owner);

-- wishes: alle i familien ser; voksne redigerer
create policy wishes_select on public.wishes for select to authenticated
  using (public.is_family_member(family_id));
create policy wishes_insert on public.wishes for insert to authenticated
  with check (public.is_family_adult(family_id));
create policy wishes_update on public.wishes for update to authenticated
  using (public.is_family_adult(family_id)) with check (public.is_family_adult(family_id));
create policy wishes_delete on public.wishes for delete to authenticated
  using (public.is_family_adult(family_id));

-- wish_people: personen skal høre til samme familie og må ikke være gæst
create policy wish_people_select on public.wish_people for select to authenticated
  using (public.is_family_member(public.wish_family(wish_id)));
create policy wish_people_insert on public.wish_people for insert to authenticated
  with check (
    public.is_family_adult(public.wish_family(wish_id))
    and exists (select 1 from public.people p
                where p.id = person_id
                  and p.family_id = public.wish_family(wish_id)
                  and p.kind <> 'guest')
  );
create policy wish_people_delete on public.wish_people for delete to authenticated
  using (public.is_family_adult(public.wish_family(wish_id)));

-- claims: DET VIGTIGE. Den ønsket er til, ser og rører aldrig status.
create policy claims_select on public.claims for select to authenticated
  using (public.is_family_member(public.wish_family(wish_id))
         and not public.is_subject(wish_id));
create policy claims_insert on public.claims for insert to authenticated
  with check (public.is_family_member(public.wish_family(wish_id))
              and not public.is_subject(wish_id));
-- Ændres/fjernes af den, der reserverede, eller af en voksen (fx forælder på børnenes lister)
create policy claims_update on public.claims for update to authenticated
  using (public.is_family_member(public.wish_family(wish_id))
         and not public.is_subject(wish_id)
         and (by_person_id in (select public.my_person_ids())
              or public.is_family_adult(public.wish_family(wish_id))))
  with check (public.is_family_member(public.wish_family(wish_id))
              and not public.is_subject(wish_id));
create policy claims_delete on public.claims for delete to authenticated
  using (public.is_family_member(public.wish_family(wish_id))
         and not public.is_subject(wish_id)
         and (by_person_id in (select public.my_person_ids())
              or public.is_family_adult(public.wish_family(wish_id))));

-- events: alle ser; voksne redigerer
create policy events_select on public.events for select to authenticated
  using (public.is_family_member(family_id));
create policy events_insert on public.events for insert to authenticated
  with check (public.is_family_adult(family_id));
create policy events_update on public.events for update to authenticated
  using (public.is_family_adult(family_id)) with check (public.is_family_adult(family_id));
create policy events_delete on public.events for delete to authenticated
  using (public.is_family_adult(family_id));

-- ---------- Funktioner appen kalder ----------

-- Opret familie. Den, der kalder, bliver ejer. Jul oprettes automatisk.
create function public.create_family(p_family_name text, p_my_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  fid uuid;
begin
  if uid is null then raise exception 'Ikke logget ind' using errcode = '28000'; end if;
  if char_length(trim(coalesce(p_family_name, ''))) = 0 or char_length(trim(coalesce(p_my_name, ''))) = 0 then
    raise exception 'Navn mangler' using errcode = '22023';
  end if;
  if (select count(*) from families where created_by = uid) >= 5 then
    raise exception 'For mange familier fra denne enhed' using errcode = '54000';
  end if;
  insert into families (name, created_by) values (trim(p_family_name), uid) returning id into fid;
  insert into people (family_id, name, kind, is_owner, user_id, claimed_at)
    values (fid, trim(p_my_name), 'adult', true, uid, now());
  insert into events (family_id, name, kind, event_date, recurring)
    values (fid, 'Jul', 'christmas', make_date(extract(year from current_date)::int, 12, 24), true);
  return fid;
end $$;

-- Lav et personligt engangslink til en person (kun ejeren). Giver teksten, der
-- skal i linket. Bruges også til at gendanne adgang, hvis en telefon er tabt
-- (det nye link flytter personen til den nye enhed).
create function public.create_invite(p_person_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  p people%rowtype;
  token text;
begin
  select * into p from people where id = p_person_id;
  if not found or not public.is_family_owner(p.family_id) then
    raise exception 'Ikke tilladt' using errcode = '42501';
  end if;
  if p.kind = 'child' then
    raise exception 'Børn har ingen enhed' using errcode = '22023';
  end if;
  token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  update people
     set invite_hash = encode(sha256(convert_to(token, 'utf8')), 'hex'),
         invite_expires = now() + interval '14 days'
   where id = p_person_id;
  return token;
end $$;

-- Brug et link: gør denne enhed til personen. Linket virker kun én gang.
create function public.claim_invite(p_token text) returns json
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  p people%rowtype;
begin
  if uid is null then raise exception 'Ikke logget ind' using errcode = '28000'; end if;
  select * into p from people
   where invite_hash = encode(sha256(convert_to(trim(coalesce(p_token, '')), 'utf8')), 'hex')
     and invite_expires > now()
   for update;
  if not found then raise exception 'Linket er ugyldigt eller udløbet' using errcode = 'P0001'; end if;
  if exists (select 1 from people where family_id = p.family_id and user_id = uid and id <> p.id) then
    raise exception 'Denne enhed er allerede med i familien som en anden person' using errcode = 'P0001';
  end if;
  update people
     set user_id = uid, claimed_at = now(), invite_hash = null, invite_expires = null
   where id = p.id;
  return json_build_object('family_id', p.family_id, 'person_id', p.id);
end $$;

-- Hvilke familier og hvem er jeg i hver af dem?
create function public.my_memberships()
returns table (family_id uuid, family_name text, person_id uuid, person_name text, kind text, is_owner boolean)
language sql stable security definer set search_path = public as $$
  select f.id, f.name, p.id, p.name, p.kind, p.is_owner
  from people p join families f on f.id = p.family_id
  where p.user_id = auth.uid();
$$;

-- Slet hele familien og alle data (kun ejeren)
create function public.delete_family(p_family_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_family_owner(p_family_id) then
    raise exception 'Ikke tilladt' using errcode = '42501';
  end if;
  delete from families where id = p_family_id;
end $$;

-- Funktionerne må kun kaldes af (anonyme) loggede brugere
grant execute on function
  public.is_family_member(uuid), public.is_family_adult(uuid), public.is_family_owner(uuid),
  public.my_person_ids(), public.my_person(uuid), public.wish_family(uuid), public.is_subject(uuid),
  public.create_family(text, text), public.create_invite(uuid), public.claim_invite(text),
  public.my_memberships(), public.delete_family(uuid)
to authenticated;
