-- =====================================================================
-- Voeu – delelink til gæster
-- Kør EFTER 001 og 002.
--
-- I stedet for at oprette gæster ét for ét deler man ét link pr. familie.
-- Den, der åbner det, skriver sit navn og bliver gæst på sin enhed: ser alle
-- lister og kan reservere/købe, men ikke redigere noget.
--
-- Ejeren kan lave et nyt link (det gamle virker så ikke til nye gæster;
-- dem, der allerede er med, beholder deres adgang) og fjerne gæster.
-- =====================================================================

alter table public.families
  add column guest_token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
create unique index families_guest_token_uq on public.families (guest_token);
-- Kolonnen er ikke i familiens SELECT-rettighed (kolonneliste i 001), så appen kan ikke
-- læse den direkte. Kun funktionerne nedenfor kan.

-- Gæster oprettes nu KUN via linket (ikke direkte). Børn af voksne, voksne af ejeren.
drop policy people_insert on public.people;
create policy people_insert on public.people for insert to authenticated
  with check (
    (kind = 'child' and public.is_family_adult(family_id))
    or (kind = 'adult' and public.is_family_owner(family_id))
  );

-- Hent familiens gæstelink (voksne)
create function public.get_guest_link(p_family_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not public.is_family_adult(p_family_id) then
    raise exception 'Ikke tilladt' using errcode = '42501';
  end if;
  select guest_token into t from families where id = p_family_id;
  return t;
end $$;

-- Lav et nyt gæstelink (ejeren). Det gamle holder op med at virke til nye gæster.
create function public.rotate_guest_link(p_family_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare t text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not public.is_family_owner(p_family_id) then
    raise exception 'Ikke tilladt' using errcode = '42501';
  end if;
  update families set guest_token = t where id = p_family_id;
  return t;
end $$;

-- Hvad hedder familien, og er denne enhed allerede med? (vises før man skriver sit navn)
create function public.guest_link_info(p_token text) returns json
language plpgsql security definer set search_path = public as $$
declare f families%rowtype;
begin
  if auth.uid() is null then raise exception 'Ikke logget ind' using errcode = '28000'; end if;
  select * into f from families where guest_token = trim(coalesce(p_token, ''));
  if not found then raise exception 'Linket er ugyldigt eller er skiftet ud' using errcode = 'P0001'; end if;
  return json_build_object(
    'family_name', f.name,
    'already_member', exists (select 1 from people where family_id = f.id and user_id = auth.uid())
  );
end $$;

-- Bliv gæst i familien. Er enheden allerede med, ændres intet.
create function public.join_as_guest(p_token text, p_name text) returns json
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  f families%rowtype;
  pid uuid;
  nm text := trim(coalesce(p_name, ''));
begin
  if uid is null then raise exception 'Ikke logget ind' using errcode = '28000'; end if;
  select * into f from families where guest_token = trim(coalesce(p_token, ''));
  if not found then raise exception 'Linket er ugyldigt eller er skiftet ud' using errcode = 'P0001'; end if;

  select id into pid from people where family_id = f.id and user_id = uid limit 1;
  if pid is not null then
    return json_build_object('family_id', f.id, 'person_id', pid);
  end if;

  if char_length(nm) < 1 or char_length(nm) > 60 then
    raise exception 'Skriv dit navn' using errcode = '22023';
  end if;
  if (select count(*) from people where family_id = f.id) >= 200 then
    raise exception 'Familien er fuld' using errcode = '54000';
  end if;
  insert into people (family_id, name, kind, user_id, claimed_at)
    values (f.id, nm, 'guest', uid, now()) returning id into pid;
  return json_build_object('family_id', f.id, 'person_id', pid);
end $$;

revoke all on function public.get_guest_link(uuid), public.rotate_guest_link(uuid),
  public.guest_link_info(text), public.join_as_guest(text, text) from public, anon, authenticated;
grant execute on function public.get_guest_link(uuid), public.rotate_guest_link(uuid),
  public.guest_link_info(text), public.join_as_guest(text, text) to authenticated;
