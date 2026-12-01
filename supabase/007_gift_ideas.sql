-- =====================================================================
-- Voeu – gaveidéer med AI (valgfri funktion, slået fra som standard)
-- Kør EFTER 001–006.
--
-- 1. Ejeren slår funktionen til/fra pr. familie (families.ideas_enabled).
-- 2. Hver bestilling af idéer ("runde") tæller. Grænsen er 10 pr. familie pr. kalendermåned
--    (dansk tid). Kun voksne kan bestille. Selve AI-kaldet sker i Netlify-funktionen
--    /api/ideas, som først reserverer en runde her (med brugerens egen adgang) og
--    giver den tilbage, hvis AI-kaldet fejler.
-- 3. Der gemmes kun familie og tidspunkt for en runde, ingen titler, personer eller svar.
-- =====================================================================

alter table public.families add column ideas_enabled boolean not null default false;
grant select (ideas_enabled) on public.families to authenticated;
grant update (ideas_enabled) on public.families to authenticated;

create table public.idea_rounds (
  id          uuid primary key default gen_random_uuid(),
  family_id   uuid not null references public.families(id) on delete cascade,
  created_at  timestamptz not null default now(),
  refunded    boolean not null default false
);
create index idea_rounds_family_idx on public.idea_rounds (family_id, created_at);
alter table public.idea_rounds enable row level security;   -- ingen politikker: klienter har ingen direkte adgang
revoke all on public.idea_rounds from anon, authenticated;

-- Hvor mange runder er der brugt i denne måned?
create function public.idea_rounds_used(p_family_id uuid) returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from idea_rounds
   where family_id = p_family_id and not refunded
     and created_at >= date_trunc('month', now() at time zone 'Europe/Copenhagen') at time zone 'Europe/Copenhagen';
$$;

-- Til visning i appen: { enabled, left, limit }
create function public.idea_status(p_family_id uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare en boolean;
begin
  if not public.is_family_adult(p_family_id) then raise exception 'Kun voksne kan bede om idéer' using errcode = '42501'; end if;
  select ideas_enabled into en from families where id = p_family_id;
  return json_build_object('enabled', coalesce(en, false), 'left', greatest(0, 10 - public.idea_rounds_used(p_family_id)), 'limit', 10);
end $$;

-- Reservér en runde (kaldes af Netlify-funktionen med brugerens egen adgang)
create function public.reserve_idea_round(p_family_id uuid) returns json
language plpgsql security definer set search_path = public as $$
declare en boolean; used integer; rid uuid;
begin
  if not public.is_family_adult(p_family_id) then raise exception 'Kun voksne kan bede om idéer' using errcode = '42501'; end if;
  select ideas_enabled into en from families where id = p_family_id for update;   -- låser familien, så to samtidige kald ikke snyder grænsen
  if not coalesce(en, false) then raise exception 'Gaveidéer er ikke slået til' using errcode = '42501'; end if;
  used := public.idea_rounds_used(p_family_id);
  if used >= 10 then raise exception 'Månedens idéer er brugt' using errcode = '53400'; end if;
  insert into idea_rounds (family_id) values (p_family_id) returning id into rid;
  return json_build_object('id', rid, 'left', 10 - used - 1);
end $$;

-- Giv en runde tilbage, hvis AI-kaldet fejlede (kun den, der kender id'et, og kun én gang)
create function public.refund_idea_round(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare fid uuid;
begin
  select family_id into fid from idea_rounds where id = p_id;
  if fid is null or not public.is_family_adult(fid) then return; end if;
  update idea_rounds set refunded = true where id = p_id and not refunded;
end $$;

revoke all on function public.idea_rounds_used(uuid), public.idea_status(uuid), public.reserve_idea_round(uuid), public.refund_idea_round(uuid) from public, anon, authenticated;
grant execute on function public.idea_status(uuid), public.reserve_idea_round(uuid), public.refund_idea_round(uuid) to authenticated;
