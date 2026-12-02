-- =====================================================================
-- Voeu – feedback på gaveidéer ("har den allerede" / "ikke relevant")
-- Kør EFTER 001–008 (007 skal være kørt).
--
-- Voksne kan markere et AI-forslag som "har den allerede" eller "ikke relevant" (med en fast grund
-- og evt. en kort tekst). Det gemmes pr. person og bruges til at lave bedre og færre gentagne forslag.
-- Kun voksne i familien kan se, tilføje og slette det. Det slettes sammen med personen/familien.
-- Gæster og fremmede har ingen adgang.
-- =====================================================================

create table public.idea_feedback (
  id           uuid primary key default gen_random_uuid(),
  family_id    uuid not null references public.families(id) on delete cascade,
  person_id    uuid not null references public.people(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 80),
  verdict      text not null check (verdict in ('has', 'irrelevant')),
  reason_code  text check (reason_code is null or reason_code in ('not_interested', 'too_expensive', 'wrong_age', 'similar')),
  reason_text  text check (reason_text is null or char_length(reason_text) <= 60),
  created_at   timestamptz not null default now()
);
create index idea_feedback_person_idx on public.idea_feedback (person_id, created_at desc);
alter table public.idea_feedback enable row level security;

-- Personen skal høre til familien og må ikke være gæst
create function public.idea_person_ok(pid uuid, fid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from people where id = pid and family_id = fid and kind <> 'guest');
$$;

create policy idea_feedback_select on public.idea_feedback for select to authenticated
  using (public.is_family_adult(family_id));
create policy idea_feedback_insert on public.idea_feedback for insert to authenticated
  with check (public.is_family_adult(family_id) and public.idea_person_ok(person_id, family_id));
create policy idea_feedback_delete on public.idea_feedback for delete to authenticated
  using (public.is_family_adult(family_id));

revoke all on public.idea_feedback from anon, authenticated;
grant select (id, family_id, person_id, title, verdict, reason_code, reason_text, created_at) on public.idea_feedback to authenticated;
grant insert (family_id, person_id, title, verdict, reason_code, reason_text) on public.idea_feedback to authenticated;
grant delete on public.idea_feedback to authenticated;

-- Højst 60 noter pr. person (så det ikke vokser uendeligt)
create function public.idea_feedback_cap() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from idea_feedback where person_id = new.person_id) >= 60 then
    raise exception 'For mange noter om personen. Ryd nogle først.' using errcode = '54000';
  end if;
  return new;
end $$;
create trigger idea_feedback_cap_trg before insert on public.idea_feedback
  for each row execute function public.idea_feedback_cap();

revoke all on function public.idea_person_ok(uuid, uuid), public.idea_feedback_cap() from public, anon, authenticated;
grant execute on function public.idea_person_ok(uuid, uuid) to authenticated;   -- bruges af reglen (RLS)
