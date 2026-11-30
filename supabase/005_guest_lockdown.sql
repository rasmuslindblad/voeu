-- =====================================================================
-- Voeu – gæster låses tættere
-- Kør EFTER 001–004.
--
-- Gæster (også dem med link til hele familien) kan nu KUN hente det, de skal
-- bruge for at vise listerne:
--  * Personer: dem, der har en liste de må se, sig selv og dem, der har
--    reserveret gaver (så de kan se "Reserveret af …"). IKKE andre gæster.
--  * Anledninger: jul og de anledninger, der er valgt som nedtælling på en liste
--    de må se. Ikke familiens øvrige anledninger eller fødselsdage.
--  * Fødselsdatoer på personer kan ikke læses direkte af nogen i appen. Voksne
--    henter dem med en funktion. (En fødselsdag, der er valgt som nedtælling,
--    ses som anledning.)
-- Voksne og ejeren ser alt som før.
-- =====================================================================

-- ---------- Personer ----------
create or replace function public.can_see_person(pid uuid, fid uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  me people%rowtype;
  tk text;
begin
  select * into me from people where family_id = fid and user_id = auth.uid() limit 1;
  if not found then return false; end if;
  if me.kind <> 'guest' then return true; end if;           -- voksne ser alle (tabellen slås ikke op for nye rækker)

  select kind into tk from people where id = pid;
  if pid = me.id then return true; end if;
  -- Personer med en liste, gæsten må se
  if tk <> 'guest' then
    if me.sees_all then return true; end if;
    if exists (select 1 from guest_lists where guest_id = me.id and list_id = pid) then return true; end if;
  end if;
  -- Dem, der har reserveret på ønsker, gæsten må se
  if me.sees_all then
    return exists (select 1 from claims c where c.by_person_id = pid);
  end if;
  return exists (
    select 1 from claims c
    where c.by_person_id = pid
      and exists (select 1 from wish_people wp join guest_lists gl on gl.list_id = wp.person_id and gl.guest_id = me.id
                  where wp.wish_id = c.wish_id)
  );
end $$;

-- ---------- Anledninger ----------
create function public.can_see_event(eid uuid, fid uuid, ekind text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare me people%rowtype;
begin
  select * into me from people where family_id = fid and user_id = auth.uid() limit 1;
  if not found then return false; end if;
  if me.kind <> 'guest' then return true; end if;
  if ekind = 'christmas' then return true; end if;
  -- Anledninger, der er valgt som nedtælling på en liste, gæsten må se
  return exists (
    select 1 from people p
    where p.family_id = fid and p.countdown_event_id = eid and p.kind <> 'guest'
      and (me.sees_all or exists (select 1 from guest_lists gl where gl.guest_id = me.id and gl.list_id = p.id))
  );
end $$;

drop policy events_select on public.events;
create policy events_select on public.events for select to authenticated
  using (public.is_family_member(family_id) and public.can_see_event(id, family_id, kind));

-- ---------- Fødselsdatoer ----------
revoke select (birthday) on public.people from authenticated;

create function public.get_birthdays(p_family_id uuid)
returns table (person_id uuid, birthday date)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_family_adult(p_family_id) then
    raise exception 'Ikke tilladt' using errcode = '42501';
  end if;
  return query select p.id, p.birthday from people p where p.family_id = p_family_id and p.birthday is not null;
end $$;

revoke all on function public.can_see_event(uuid, uuid, text), public.get_birthdays(uuid) from public, anon, authenticated;
grant execute on function public.can_see_event(uuid, uuid, text), public.get_birthdays(uuid) to authenticated;
