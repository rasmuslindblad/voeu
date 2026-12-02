-- =====================================================================
-- Voeu – gendannelseslinket udløber ikke
-- Kør EFTER 001–007.
--
-- Et gendannelseslink (ejeren/en voksen laver et link til SIG SELV) er til nødstilfælde og skal kunne
-- gemmes længe. Det virker stadig kun én gang og erstattes af et nyt. Invitationer til andre personer
-- udløber fortsat efter 14 dage. Support-links (admin_create_invite) udløber også efter 14 dage.
-- =====================================================================

create or replace function public.create_invite(p_person_id uuid) returns text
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
         -- link til en selv (gendannelse): udløber ikke. Link til andre: 14 dage.
         invite_expires = case when p.user_id is not distinct from auth.uid() then null else now() + interval '14 days' end
   where id = p_person_id;
  return token;
end $$;

create or replace function public.claim_invite(p_token text) returns json
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  p people%rowtype;
begin
  if uid is null then raise exception 'Ikke logget ind' using errcode = '28000'; end if;
  select * into p from people
   where invite_hash = encode(sha256(convert_to(trim(coalesce(p_token, '')), 'utf8')), 'hex')
     and (invite_expires is null or invite_expires > now())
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

revoke all on function public.create_invite(uuid), public.claim_invite(text) from public, anon, authenticated;
grant execute on function public.create_invite(uuid), public.claim_invite(text) to authenticated;
