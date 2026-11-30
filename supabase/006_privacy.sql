-- =====================================================================
-- Voeu – privatliv: forlad familien og oprydning
-- Kør EFTER 001–005.
--
-- 1. Man kan selv forlade en familie og få sine oplysninger slettet
--    (reservationer anonymiseres, egne forslag slettes).
-- 2. Ønsker, der ikke længere hører til nogen (fordi personen er fjernet), slettes.
-- =====================================================================

-- Slet ønsker uden modtagere, når en person fjernes
create function public.cleanup_orphan_wishes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from wishes w
   where w.family_id = old.family_id
     and not exists (select 1 from wish_people wp where wp.wish_id = w.id);
  return null;
end $$;
create trigger people_cleanup_wishes after delete on public.people
  for each row execute function public.cleanup_orphan_wishes();

-- Forlad familien (alle undtagen ejeren; ejeren sletter i stedet familien)
create function public.leave_family(p_family_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me people%rowtype;
begin
  select * into me from people where family_id = p_family_id and user_id = auth.uid();
  if not found then raise exception 'Du er ikke med i familien' using errcode = '42501'; end if;
  if me.is_owner then
    raise exception 'Ejeren kan ikke forlade familien. Slet familien i stedet.' using errcode = '22023';
  end if;
  delete from feedback where user_id = auth.uid() and family_id = p_family_id;  -- egne forslag fra familien
  delete from people where id = me.id;   -- reservationer bliver anonyme ("ukendt"); egne ønsker uden modtager slettes
end $$;

revoke all on function public.cleanup_orphan_wishes(), public.leave_family(uuid) from public, anon, authenticated;
grant execute on function public.leave_family(uuid) to authenticated;
