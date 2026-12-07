-- =====================================================================
-- Voeu – flere enheder pr. person ("log ind på en anden enhed")
-- Kør EFTER 001–009.
--
-- Idé: en person har en IDENTITET (det id, der står i people.user_id). Hver enhed er en anonym bruger
-- med et eget id. En ekstra enhed får et "alias" til identiteten (device_links), og så opfører den sig
-- præcis som den første enhed. Det sker ved, at alle regler bruger public.app_uid() i stedet for auth.uid().
--
--  * create_device_code(): laver en engangskode (10 tegn, gælder 10 minutter) på en enhed, der allerede er med.
--  * redeem_device_code(kode, navn): bruges på den nye enhed og tilføjer den til samme identitet (højst 5 ekstra).
--  * my_devices() / remove_device(id) / forget_this_device(): oversigt, fjern en enhed, log denne enhed ud.
-- Gendannelseslinket (claim_invite) er uændret: det FLYTTER personen til den nye enhed og logger de gamle ud.
-- =====================================================================

create table public.device_links (
  id            uuid primary key default gen_random_uuid(),
  device_uid    uuid not null unique,      -- den ekstra enheds eget anonyme id
  identity_uid  uuid not null,             -- identiteten (people.user_id), enheden hører til
  label         text check (label is null or char_length(label) <= 40),
  created_at    timestamptz not null default now()
);
create index device_links_identity_idx on public.device_links (identity_uid);
alter table public.device_links enable row level security;
revoke all on public.device_links from anon, authenticated;

create table public.device_codes (
  code_hash     text primary key,          -- sha256 af koden (selve koden gemmes ikke)
  identity_uid  uuid not null,
  expires_at    timestamptz not null,
  created_at    timestamptz not null default now()
);
create index device_codes_identity_idx on public.device_codes (identity_uid);
alter table public.device_codes enable row level security;
revoke all on public.device_codes from anon, authenticated;

create table public.device_code_fails (
  id          bigint generated always as identity primary key,
  device_uid  uuid,
  at          timestamptz not null default now()
);
create index device_code_fails_at_idx on public.device_code_fails (at);
alter table public.device_code_fails enable row level security;
revoke all on public.device_code_fails from anon, authenticated;

-- Den identitet, den aktuelle enhed handler på vegne af
create function public.app_uid() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce((select identity_uid from device_links where device_uid = auth.uid()), auth.uid());
$$;
revoke all on function public.app_uid() from public, anon;
grant execute on function public.app_uid() to authenticated;

-- Alle eksisterende regler og funktioner bruger nu app_uid() i stedet for auth.uid()
do $$
declare r record;
begin
  for r in
    select p.oid, p.proname from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname <> 'app_uid'
       and p.prosrc like '%auth.uid()%'
  loop
    execute replace(pg_get_functiondef(r.oid), 'auth.uid()', 'public.app_uid()');
  end loop;
end $$;

-- Standardværdier og regler, der brugte auth.uid() direkte
alter table public.families alter column created_by set default public.app_uid();
alter table public.wishes   alter column created_by set default public.app_uid();
alter table public.feedback alter column user_id    set default public.app_uid();
drop policy feedback_select on public.feedback;
drop policy feedback_insert on public.feedback;
create policy feedback_select on public.feedback for select to authenticated using (user_id = public.app_uid());
create policy feedback_insert on public.feedback for insert to authenticated
  with check (user_id = public.app_uid()
              and (family_id is null or public.is_family_member(family_id))
              and public.feedback_recent_count() < 10);

-- ---------- Koder ----------
create function public.create_device_code() returns json
language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.app_uid();
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   -- 32 tegn uden I, O, 0, 1
  digest bytea := sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()));
  code text := '';
  i int;
begin
  if me is null or not exists (select 1 from people where user_id = me) then
    raise exception 'Ikke tilladt' using errcode = '42501';
  end if;
  for i in 0..9 loop
    code := code || substr(alphabet, (get_byte(digest, i) % 32) + 1, 1);   -- 256 er delelig med 32: ingen skævhed
  end loop;
  delete from device_codes where identity_uid = me or expires_at < now();
  insert into device_codes (code_hash, identity_uid, expires_at)
  values (encode(sha256(convert_to(code, 'utf8')), 'hex'), me, now() + interval '10 minutes');
  return json_build_object('code', code, 'expires_in', 600);
end $$;

create function public.redeem_device_code(p_code text, p_label text) returns json
language plpgsql security definer set search_path = public as $$
declare
  dev uuid := auth.uid();
  norm text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  c device_codes%rowtype;
begin
  if dev is null then raise exception 'Ikke logget ind' using errcode = '28000'; end if;
  delete from device_code_fails where at < now() - interval '1 hour';
  if (select count(*) from device_code_fails where device_uid = dev and at > now() - interval '10 minutes') >= 5
     or (select count(*) from device_code_fails where at > now() - interval '10 minutes') >= 300 then
    raise exception 'For mange forsøg. Vent lidt og prøv igen.' using errcode = '54000';
  end if;
  select * into c from device_codes
   where code_hash = encode(sha256(convert_to(norm, 'utf8')), 'hex') and expires_at > now()
   for update;
  if not found then
    -- Returnerer (i stedet for at kaste en fejl), så forsøget bliver gemt og tæller med i begrænsningen
    insert into device_code_fails (device_uid) values (dev);
    return json_build_object('ok', false, 'error', 'Koden er ugyldig eller udløbet');
  end if;
  if public.app_uid() = c.identity_uid then
    raise exception 'Denne enhed er allerede logget ind' using errcode = 'P0001';
  end if;
  if exists (select 1 from device_links where device_uid = dev or identity_uid = dev)
     or exists (select 1 from people where user_id = dev) then
    raise exception 'Denne enhed er allerede med i en familie. Brug en ny enhed, eller log ud først.' using errcode = 'P0001';
  end if;
  if (select count(*) from device_links where identity_uid = c.identity_uid) >= 5 then
    raise exception 'Der er allerede 6 enheder. Fjern en først.' using errcode = 'P0001';
  end if;
  insert into device_links (device_uid, identity_uid, label) values (dev, c.identity_uid, nullif(left(trim(coalesce(p_label, '')), 40), ''));
  delete from device_codes where code_hash = c.code_hash;
  return json_build_object('ok', true, 'families', (select count(*) from people where user_id = c.identity_uid));
end $$;

-- Mine enheder: den første (id mangler) og de ekstra
create function public.my_devices()
returns table (id uuid, label text, created_at timestamptz, is_this boolean, is_main boolean)
language sql stable security definer set search_path = public as $$
  select null::uuid, null::text, null::timestamptz, (public.app_uid() = auth.uid()), true
   where exists (select 1 from people where user_id = public.app_uid())
  union all
  select d.id, d.label, d.created_at, (d.device_uid = auth.uid()), false
    from device_links d where d.identity_uid = public.app_uid()
  order by 3 nulls first;
$$;

create function public.remove_device(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from device_links where id = p_id and identity_uid = public.app_uid();
end $$;

-- Log denne enhed ud: fjern dens alias (kaldes før appen skifter til et nyt anonymt id)
create function public.forget_this_device() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from device_links where device_uid = auth.uid();
end $$;

revoke all on function public.create_device_code(), public.redeem_device_code(text, text), public.my_devices(),
  public.remove_device(uuid), public.forget_this_device() from public, anon, authenticated;
grant execute on function public.create_device_code(), public.redeem_device_code(text, text), public.my_devices(),
  public.remove_device(uuid), public.forget_this_device() to authenticated;
