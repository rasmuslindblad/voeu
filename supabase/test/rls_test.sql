-- KUN TIL LOKAL TEST. Kører som fire "enheder" mod schema.sql og tjekker reglerne.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = notice;

-- Faste bruger-id'er (anonyme enheder)
\set maria   '''11111111-1111-1111-1111-111111111111'''
\set rasmus  '''22222222-2222-2222-2222-222222222222'''
\set mormor  '''33333333-3333-3333-3333-333333333333'''
\set fremmed '''44444444-4444-4444-4444-444444444444'''

-- Log ind som en enhed: nulstil rolle, sæt bruger, skift til 'authenticated'
create or replace function test.login(u uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', u::text, false);
  set role authenticated;
end $$;
create or replace function test.logout() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
  set role anon;
end $$;

\echo '--- 1. Opsætning: Maria opretter familie, tilføjer personer og inviterer ---'
select test.login(:maria);
select public.create_family('Familien', 'Maria') as fid \gset
select test.eq('familie oprettet', (select count(*) from public.families), 1::bigint);
select test.eq('jul oprettet automatisk', (select count(*) from public.events where kind = 'christmas'), 1::bigint);

insert into public.people (family_id, name, kind) values (:'fid', 'Rasmus', 'adult')  returning id as p_rasmus \gset
insert into public.people (family_id, name, kind) values (:'fid', 'Vincent', 'child') returning id as p_vincent \gset
select test.fails('gæster kan ikke oprettes direkte (kun via link)', format('insert into public.people (family_id, name, kind) values (%L, %L, %L)', :'fid', 'Direkte', 'guest'));
select public.get_guest_link(:'fid') as gtok \gset
select id as p_maria from public.people where name = 'Maria' \gset

select test.fails('kan ikke invitere et barn', format('select public.create_invite(%L)', :'p_vincent'));
select public.create_invite(:'p_rasmus') as tok_rasmus \gset

select test.login(:rasmus);
select test.fails('forkert link afvises', $$select public.claim_invite('forkert')$$);
select public.claim_invite(:'tok_rasmus');
select test.fails('link virker kun én gang', format('select public.claim_invite(%L)', :'tok_rasmus'));

\echo '--- 1b. Gæstelink ---'
select test.login(:mormor);
select test.eq('link-info viser familiens navn og at enheden ikke er med endnu', (public.guest_link_info(:'gtok')->>'family_name') || '/' || (public.guest_link_info(:'gtok')->>'already_member'), 'Familien/false'::text);
select test.fails('gæstelink uden navn afvises', format('select public.join_as_guest(%L, %L)', :'gtok', '  '));
select test.fails('forkert gæstelink afvises', $$select public.join_as_guest('forkert', 'Mormor')$$);
select public.join_as_guest(:'gtok', 'Mormor');
select test.eq('Mormor er gæst i familien', (select kind from public.my_memberships()), 'guest'::text);
select test.eq('samme enhed igen giver samme person (ingen dublet)', (select (public.join_as_guest(:'gtok', 'Andet navn')->>'person_id')::uuid = person_id from public.my_memberships()), true);
select test.eq('link-info viser nu at enheden er med', (public.guest_link_info(:'gtok')->>'already_member'), 'true'::text);
reset role;
select id as p_mormor from public.people where name = 'Mormor' \gset
select test.eq('kun én Mormor oprettet', (select count(*) from public.people where kind = 'guest'), 1::bigint);
select test.login(:mormor);
select test.fails('gæst kan ikke hente gæstelinket', format('select public.get_guest_link(%L)', :'fid'));
select test.fails('gæst kan ikke lave nyt gæstelink', format('select public.rotate_guest_link(%L)', :'fid'));
select test.fails('gæstelink-kolonnen kan ikke læses direkte', 'select guest_token from public.families');
select test.login('99999999-9999-9999-9999-999999999999');
select test.fails('fremmed kan ikke hente gæstelink til andres familie', format('select public.get_guest_link(%L)', :'fid'));
select test.login(:rasmus);
select test.eq('voksen kan hente gæstelinket', public.get_guest_link(:'fid'), :'gtok'::text);
select test.fails('voksen (ikke ejer) kan ikke lave nyt gæstelink', format('select public.rotate_guest_link(%L)', :'fid'));
select test.fails('voksen kan ikke oprette gæst direkte', format('insert into public.people (family_id, name, kind) values (%L, %L, %L)', :'fid', 'Direkte', 'guest'));
select test.login(:maria);
select public.rotate_guest_link(:'fid') as gtok2 \gset
select test.eq('nyt gæstelink er et andet', :'gtok2' <> :'gtok', true);
select test.login('88888888-8888-8888-8888-888888888888');
select test.fails('det gamle gæstelink virker ikke mere til nye', format('select public.join_as_guest(%L, %L)', :'gtok', 'Ny'));
select public.join_as_guest(:'gtok2', 'Onkel Jens');
select test.eq('nyt link virker til nye gæster', (select person_name from public.my_memberships()), 'Onkel Jens'::text);
select test.login(:mormor);
select test.eq('eksisterende gæst beholder adgangen efter nyt link', (select count(*) from public.my_memberships()), 1::bigint);

\echo '--- 2. Ønsker: voksne må, gæster må ikke ---'
select test.login(:maria);
insert into public.wishes (family_id, title, price) values (:'fid', 'Hot Wheels', 199)  returning id as w_vincent \gset
insert into public.wishes (family_id, title, price) values (:'fid', 'Kaffemaskine', 1999) returning id as w_maria \gset
insert into public.wishes (family_id, title) values (:'fid', 'Lampe (fælles)')          returning id as w_fael \gset
insert into public.wish_people values (:'w_vincent', :'p_vincent');
insert into public.wish_people values (:'w_maria',   :'p_maria');
insert into public.wish_people values (:'w_fael',    :'p_maria'), (:'w_fael', :'p_rasmus');
select test.fails('kan ikke gøre gæst til modtager', format('insert into public.wish_people values (%L, %L)', :'w_vincent', :'p_mormor'));

select test.login(:mormor);
select test.eq('gæst ser alle 3 ønsker', (select count(*) from public.wishes), 3::bigint);
select test.fails('gæst kan ikke oprette ønske', format('insert into public.wishes (family_id, title) values (%L, %L)', :'fid', 'x'));
select test.eq('gæst kan ikke ændre ønske', test.affected(format('update public.wishes set title = %L where id = %L', 'hacket', :'w_vincent')), 0::bigint);
select test.eq('gæst kan ikke slette ønske', test.affected(format('delete from public.wishes where id = %L', :'w_vincent')), 0::bigint);

\echo '--- 3. Fremmed ser intet ---'
select test.login(:fremmed);
select public.create_family('Anden familie', 'Fremmed') as fid2 \gset
reset role;
select id as p_fremmed from public.people where family_id = :'fid2' \gset
select test.login(:fremmed);
select test.eq('fremmed ser kun egen familie', (select count(*) from public.families), 1::bigint);
select test.eq('fremmed ser ingen ønsker', (select count(*) from public.wishes), 0::bigint);
select test.eq('fremmed ser ingen personer fra andre', (select count(*) from public.people where family_id = :'fid'), 0::bigint);
select test.eq('fremmed ser ingen status', (select count(*) from public.claims), 0::bigint);
select test.fails('fremmed kan ikke reservere i andres familie', format('insert into public.claims (wish_id, status) values (%L, %L)', :'w_vincent', 'reserved'));
select test.fails('fremmed kan ikke oprette ønske hos andre', format('insert into public.wishes (family_id, title) values (%L, %L)', :'fid', 'x'));
select test.fails('fremmed kan ikke lave invitation til andres person', format('select public.create_invite(%L)', :'p_mormor'));
select test.fails('fremmed kan ikke slette andres familie', format('select public.delete_family(%L)', :'fid'));

select test.logout();
select test.fails('ikke-logget ind: ingen adgang til ønsker', 'select * from public.wishes');
select test.fails('ikke-logget ind: kan ikke oprette familie', $$select public.create_family('x','y')$$);

\echo '--- 4. Status: skjult for modtageren ---'
select test.login(:mormor);
insert into public.claims (wish_id, status) values (:'w_vincent', 'reserved');
insert into public.claims (wish_id, status) values (:'w_maria',   'reserved');
insert into public.claims (wish_id, status) values (:'w_fael',    'reserved');
select test.eq('Mormor ser sine 3 reservationer', (select count(*) from public.claims), 3::bigint);
select test.eq('"hvem" sættes af databasen (Mormor)', (select by_person_id from public.claims where wish_id = :'w_vincent'), :'p_mormor'::uuid);
select test.fails('kan ikke forfalske hvem der reserverer', format('insert into public.claims (wish_id, status, by_person_id) values (%L, %L, %L)', :'w_vincent', 'reserved', :'p_maria'));

select test.login(:maria);
select test.eq('Maria ser KUN status på Vincents ønske (ikke egne eller fælles)', (select count(*) from public.claims), 1::bigint);
select test.eq('...og det er Vincents', (select wish_id from public.claims), :'w_vincent'::uuid);
select test.eq('Maria kan ikke ændre status på sit eget ønske', test.affected(format('update public.claims set status = %L where wish_id = %L', 'bought', :'w_maria')), 0::bigint);
select test.eq('Maria kan ikke slette status på sit eget ønske', test.affected(format('delete from public.claims where wish_id = %L', :'w_maria')), 0::bigint);
select test.fails('Maria kan ikke selv reservere sit eget ønske', format('insert into public.claims (wish_id, status) values (%L, %L)', :'w_maria', 'reserved'));

select test.login(:rasmus);
select test.eq('Rasmus ser status på Vincents og Marias ønske, men ikke det fælles', (select count(*) from public.claims), 2::bigint);
select test.eq('Rasmus kan ikke se status på det fælles ønske', (select count(*) from public.claims where wish_id = :'w_fael'), 0::bigint);

\echo '--- 5. Markér købt: voksen på barns liste ---'
select test.eq('forælder (ikke modtager) markerer købt på barnets ønske', test.affected(format('update public.claims set status = %L where wish_id = %L', 'bought', :'w_vincent')), 1::bigint);
select test.eq('status er nu købt', (select status from public.claims where wish_id = :'w_vincent'), 'bought'::text);
select test.eq('oprindelig reserverer bevares', (select by_person_id from public.claims where wish_id = :'w_vincent'), :'p_mormor'::uuid);

select test.login(:mormor);
select test.eq('gæst kan fortryde egen reservation', test.affected(format('delete from public.claims where wish_id = %L', :'w_maria')), 1::bigint);
select test.login(:rasmus);
insert into public.claims (wish_id, status) values (:'w_maria', 'reserved');
select test.login(:mormor);
select test.eq('gæst kan ikke ændre andres reservation', test.affected(format('update public.claims set status = %L where wish_id = %L', 'bought', :'w_maria')), 0::bigint);
select test.eq('gæst kan ikke slette andres reservation', test.affected(format('delete from public.claims where wish_id = %L', :'w_maria')), 0::bigint);
select test.fails('to kan ikke reservere samme ønske', format('insert into public.claims (wish_id, status) values (%L, %L)', :'w_vincent', 'reserved'));

\echo '--- 6. Skjulte kolonner og rettigheder ---'
select test.login(:maria);
select test.fails('user_id kan ikke læses', 'select user_id from public.people');
select test.fails('invite_hash kan ikke læses', 'select invite_hash from public.people');
select test.fails('kan ikke sætte user_id', format('update public.people set user_id = %L where id = %L', :maria, :'p_vincent'));
select test.fails('kan ikke flytte ønske til anden familie', format('update public.wishes set family_id = %L where id = %L', :'fid2', :'w_maria'));
select test.fails('kan ikke ændre created_by', format('update public.wishes set created_by = %L where id = %L', :rasmus, :'w_maria'));
select test.fails('kan ikke gøre sig selv til ejer', format('update public.people set is_owner = true where id = %L', :'p_rasmus'));
select test.fails('created_by på familie kan ikke læses', 'select created_by from public.families');
select test.eq('kan læse person-kolonner der er tilladt', (select count(*) from public.people where family_id = :'fid'), 5::bigint);

select test.login(:rasmus);
select test.fails('voksen (ikke ejer) kan ikke invitere', format('select public.create_invite(%L)', :'p_mormor'));
select test.fails('voksen (ikke ejer) kan ikke tilføje voksen', format('insert into public.people (family_id, name, kind) values (%L, %L, %L)', :'fid', 'Ny', 'adult'));
select test.eq('voksen kan tilføje barn', test.affected(format('insert into public.people (family_id, name, kind) values (%L, %L, %L)', :'fid', 'Charlie', 'child')), 1::bigint);
select test.eq('voksen kan ikke slette personer', test.affected(format('delete from public.people where id = %L', :'p_vincent')), 0::bigint);
select test.fails('kan ikke fastgøre person fra anden familie til ønske', format('insert into public.wish_people values (%L, %L)', :'w_maria', :'p_fremmed'));

\echo '--- 6b. Delelinks pr. liste ---'
reset role;
select id as p_charlie from public.people where name = 'Charlie' and family_id = :'fid' \gset
select test.login(:maria);
insert into public.wishes (family_id, title) values (:'fid', 'Fælles dino (Vincent + Charlie)') returning id as w_vc \gset
insert into public.wishes (family_id, title) values (:'fid', 'Charlies bog') returning id as w_charlie \gset
insert into public.wish_people values (:'w_vc', :'p_vincent'), (:'w_vc', :'p_charlie'), (:'w_charlie', :'p_charlie');
insert into public.events (family_id, name, kind, event_date, person_id, recurring) values (:'fid', 'Marias fødselsdag', 'birthday', '1985-06-20', :'p_maria', true);
insert into public.events (family_id, name, kind, event_date, person_id, recurring) values (:'fid', 'Vincents fødselsdag', 'birthday', '2017-03-15', :'p_vincent', true);

select test.fails('kan ikke lave listelink til en gæst', format('select public.create_share_link(%L, %L)', :'fid', :'p_mormor'));
select test.fails('kan ikke lave listelink til person i anden familie', format('select public.create_share_link(%L, %L)', :'fid', :'p_fremmed'));
select public.create_share_link(:'fid', :'p_vincent') as ltok_v \gset
select test.login(:mormor);
select test.fails('gæst kan ikke lave listelinks', format('select public.create_share_link(%L, %L)', :'fid', :'p_vincent'));
select test.fails('gæst kan ikke se listen over delelinks', format('select * from public.list_share_links(%L)', :'fid'));
select test.login(:fremmed);
select test.fails('fremmed kan ikke lave listelink til andres familie', format('select public.create_share_link(%L, %L)', :'fid', :'p_vincent'));
select test.login(:rasmus);
select public.create_share_link(:'fid', :'p_charlie') as ltok_c \gset
select test.eq('voksen (ikke ejer) kan også lave listelinks, og se listen (2 links)', (select count(*) from public.list_share_links(:'fid')), 2::bigint);
select test.fails('delelink-tabellen kan ikke læses direkte', 'select token from public.share_links');

-- Begrænset gæst G1 via Vincents link
select test.login('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
select test.eq('link-info viser listens navn', (public.guest_link_info(:'ltok_v')->>'scope_name') || '/' || (public.guest_link_info(:'ltok_v')->>'family_name'), 'Vincent/Familien'::text);
select public.join_as_guest(:'ltok_v', 'Onkel Hans');
select test.eq('begrænset gæst ser kun Vincents ønsker (2)', (select count(*) from public.wishes), 2::bigint);
select test.eq('...ikke Marias, det fælles Maria+Rasmus eller Charlies', (select count(*) from public.wishes where id in (:'w_maria', :'w_fael', :'w_charlie')), 0::bigint);
select test.eq('ser kun Vincent, sig selv og den, der reserverede (Mormor)', (select string_agg(name, ',' order by name) from public.people), 'Mormor,Onkel Hans,Vincent'::text);
select test.eq('ser ikke Maria, Rasmus eller Charlie', (select count(*) from public.people where name in ('Maria', 'Rasmus', 'Charlie')), 0::bigint);
select test.eq('ser kun reservationer på Vincents ønsker', (select count(*) from public.claims), 1::bigint);
select test.eq('wish_people afslører ikke Charlie på det fælles ønske', (select count(*) from public.wish_people where person_id = :'p_charlie'), 0::bigint);
select test.eq('ser kun jul (personlige anledninger kun hvis de er valgt som nedtælling)', (select string_agg(name, ',' order by name) from public.events), 'Jul'::text);
select test.eq('kan reservere det fælles ønske på Vincents liste', test.affected(format('insert into public.claims (wish_id, status) values (%L, %L)', :'w_vc', 'reserved')), 1::bigint);
select test.fails('kan IKKE reservere på Marias liste', format('insert into public.claims (wish_id, status) values (%L, %L)', :'w_maria', 'reserved'));
select test.eq('ser ikke guest_lists', (select count(*) from public.guest_lists), 0::bigint);
select test.fails('kan ikke hente gæstelinket til hele familien', format('select public.get_guest_link(%L)', :'fid'));
select test.eq('kan se sin egen nedtælling-kolonne', (select count(*) from public.people where id = :'p_vincent' and countdown_event_id is null), 1::bigint);

-- Flere lister: samme enhed bruger Charlies link
select public.join_as_guest(:'ltok_c', 'ignoreres');
select test.eq('efter Charlies link ses også hans ønsker (3)', (select count(*) from public.wishes), 3::bigint);
select test.eq('og Charlie er nu synlig', (select count(*) from public.people where name = 'Charlie'), 1::bigint);
select public.join_as_guest(:'ltok_c', 'ignoreres');
reset role;
select test.eq('samme link igen giver ingen dubletter', (select count(*) from public.guest_lists where guest_id = (select id from public.people where name = 'Onkel Hans')), 2::bigint);
select test.eq('kun én Onkel Hans oprettet', (select count(*) from public.people where name = 'Onkel Hans'), 1::bigint);

-- Voksne ser hvem der ser hvad
select test.login(:maria);
select test.eq('voksen ser hvilke lister en gæst har (2)', (select count(*) from public.guest_lists), 2::bigint);
select test.eq('voksen ser at gæsten er begrænset', (select sees_all from public.people where name = 'Onkel Hans'), false);

-- Opgradér med familielinket
select test.login('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
select public.join_as_guest(:'gtok2', 'ignoreres');
select test.eq('familielinket giver adgang til alt (5 ønsker)', (select count(*) from public.wishes), 5::bigint);

-- Anden begrænset gæst G2: kun Vincent
select test.login('cccccccc-cccc-cccc-cccc-cccccccccccc');
select public.join_as_guest(:'ltok_v', 'Tante Lis');
select test.eq('G2 ser kun Vincents ønsker (2)', (select count(*) from public.wishes), 2::bigint);

-- Slet link: nye kan ikke bruge det, eksisterende beholder adgang
select test.login(:mormor);
select test.fails('gæst kan ikke slette delelinks', $$select public.delete_share_link(gen_random_uuid())$$);
select test.login(:rasmus);
select id as lid_c from public.list_share_links(:'fid') where scope_person_id = :'p_charlie' \gset
select public.delete_share_link(:'lid_c');
select test.login(:fremmed);
select test.fails('fremmed kan ikke slette andres delelinks', format('select public.delete_share_link(%L)', :'lid_c'));
select test.login('dddddddd-dddd-dddd-dddd-dddddddddddd');
select test.fails('slettet delelink virker ikke til nye', format('select public.join_as_guest(%L, %L)', :'ltok_c', 'Ny'));
select test.login('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
select test.eq('eksisterende gæst beholder adgangen efter sletning', (select count(*) from public.my_memberships()), 1::bigint);

\echo '--- 6c. Nedtælling pr. liste ---'
select test.login(:maria);
insert into public.events (family_id, name, kind, event_date, recurring) values (:'fid', 'Familiefest', 'custom', '2027-05-01', false) returning id as ev1 \gset
select test.eq('voksen kan vælge nedtælling for et barns liste', test.affected(format('update public.people set countdown_event_id = %L where id = %L', :'ev1', :'p_vincent')), 1::bigint);
select test.eq('ejeren kan vælge for en anden voksen', test.affected(format('update public.people set countdown_event_id = %L where id = %L', :'ev1', :'p_rasmus')), 1::bigint);
select test.login(:fremmed);
insert into public.events (family_id, name, kind, event_date) values (:'fid2', 'Anden families fest', 'custom', '2027-01-01') returning id as ev_f \gset
select test.login(:maria);
select test.fails('kan ikke vælge en anden families anledning', format('update public.people set countdown_event_id = %L where id = %L', :'ev_f', :'p_vincent'));
select test.login(:rasmus);
select test.eq('voksen (ikke ejer) kan ikke ændre en anden voksens liste', test.affected(format('update public.people set countdown_event_id = null where id = %L', :'p_maria')), 0::bigint);
select test.eq('voksen kan ændre sin egen liste', test.affected(format('update public.people set countdown_event_id = %L where id = %L', :'ev1', :'p_rasmus')), 1::bigint);
select test.login(:mormor);
select test.eq('gæst kan ikke ændre nedtælling', test.affected(format('update public.people set countdown_event_id = null where id = %L', :'p_vincent')), 0::bigint);
select test.login('cccccccc-cccc-cccc-cccc-cccccccccccc');
select test.eq('begrænset gæst ser listens nedtælling', (select countdown_event_id::text from public.people where id = :'p_vincent'), :'ev1'::text);
select test.eq('...og kan se den anledning (Familiefest)', (select count(*) from public.events where id = :'ev1'), 1::bigint);
select test.login(:maria);
select test.eq('anledning slettes uden at fjerne personen', test.affected(format('delete from public.events where id = %L', :'ev1')), 1::bigint);
select test.eq('listens nedtælling nulstilles, når anledningen slettes', (select count(*) from public.people where id = :'p_vincent' and countdown_event_id is null), 1::bigint);

\echo '--- 6d. Forslag til forbedringer ---'
reset role;
insert into public.platform_admins (user_id, note) values ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'Feedback-admin');
select test.login(:mormor);
insert into public.feedback (message, family_id) values ('Super forslag: mørk tilstand', :'fid') returning id as fb1 \gset
select test.fails('for kort forslag afvises', $$insert into public.feedback (message) values ('x')$$);
select test.fails('kan ikke angive anden bruger', format('insert into public.feedback (message, user_id) values (%L, %L)', 'Forslag', :maria));
select test.fails('kan ikke sætte status selv', format('insert into public.feedback (message, status) values (%L, %L)', 'Forslag', 'faerdig'));
select test.fails('kan ikke sende på vegne af en familie, man ikke er med i', format('insert into public.feedback (message, family_id) values (%L, %L)', 'Forslag', :'fid2'));
select test.eq('ser sit eget forslag', (select count(*) from public.feedback), 1::bigint);
select test.login(:rasmus);
select test.eq('andre ser ikke forslaget', (select count(*) from public.feedback), 0::bigint);
select test.fails('almindelig bruger kan ikke læse alle forslag', $$select * from public.admin_list_feedback()$$);
select test.fails('almindelig bruger kan ikke ændre status', format('select public.admin_set_feedback_status(%L, %L)', :'fb1', 'laest'));
select test.login(:mormor);
do $$ begin for i in 1..9 loop insert into public.feedback (message) values ('forslag nummer ' || i); end loop; end $$;
select test.fails('max 10 forslag i døgnet', $$insert into public.feedback (message) values ('nummer elleve')$$);
select test.login('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee');
select test.eq('super admin ser alle forslag (10)', (select count(*) from public.admin_list_feedback()), 10::bigint);
select test.eq('forslaget viser familie og person', (select family_name || '/' || person_name from public.admin_list_feedback() where id = :'fb1'), 'Familien/Mormor'::text);
select public.admin_set_feedback_status(:'fb1', 'laest');
select test.eq('status kan ændres', (select status from public.admin_list_feedback() where id = :'fb1'), 'laest'::text);
select test.fails('ugyldig status afvises', format('select public.admin_set_feedback_status(%L, %L)', :'fb1', 'slettet'));
select test.eq('super admin kan ikke læse tabellen direkte (kun via funktion)', (select count(*) from public.feedback), 0::bigint);

\echo '--- 6e. Gæster låses tættere ---'
-- Familie-gæst (Mormor) ser kun personer med lister, sig selv og dem, der har reserveret
select test.login(:mormor);
select test.eq('familie-gæst ser personer med lister, sig selv og dem der har reserveret', (select string_agg(name, ',' order by name) from public.people), 'Charlie,Maria,Mormor,Onkel Hans,Rasmus,Vincent'::text);
select test.eq('...men ikke gæster, der intet har reserveret (Tante Lis)', (select count(*) from public.people where name = 'Tante Lis'), 0::bigint);
select test.eq('familie-gæst ser kun jul som anledning (ingen fødselsdage)', (select string_agg(name, ',' order by name) from public.events), 'Jul'::text);

-- Fødselsdage kan ikke læses direkte af nogen
select test.login(:maria);
select test.fails('fødselsdage kan ikke læses direkte (heller ikke af ejeren)', 'select birthday from public.people');
update public.people set birthday = '2017-03-15' where id = :'p_vincent';
select test.eq('voksne henter fødselsdage med funktionen', (select birthday::text from public.get_birthdays(:'fid') where person_id = :'p_vincent'), '2017-03-15'::text);
select test.login(:mormor);
select test.fails('gæst kan ikke hente fødselsdage', format('select * from public.get_birthdays(%L)', :'fid'));
select test.login(:fremmed);
select test.fails('fremmed kan ikke hente andres fødselsdage', format('select * from public.get_birthdays(%L)', :'fid'));
select test.login(:maria);
select test.eq('voksne ser alle anledninger', (select count(*) from public.events where family_id = :'fid'), 3::bigint);

-- En fødselsdag valgt som nedtælling bliver synlig for dem, der må se listen
select id as ev_vb from public.events where name = 'Vincents fødselsdag' and family_id = :'fid' \gset
update public.people set countdown_event_id = :'ev_vb' where id = :'p_vincent';
select test.login(:mormor);
select test.eq('familie-gæst ser nu listens nedtælling (Vincents fødselsdag)', (select string_agg(name, ',' order by name) from public.events), 'Jul,Vincents fødselsdag'::text);
select test.login('cccccccc-cccc-cccc-cccc-cccccccccccc');
select test.eq('liste-gæst (Vincent) ser samme, men ikke Marias fødselsdag', (select string_agg(name, ',' order by name) from public.events), 'Jul,Vincents fødselsdag'::text);
select test.login(:maria);
update public.people set countdown_event_id = null where id = :'p_vincent';

\echo '--- 6f. Privatliv: forlad familien og oprydning ---'
-- Tante Lis (begrænset gæst) sender et forslag og forlader familien
select test.login('cccccccc-cccc-cccc-cccc-cccccccccccc');
insert into public.feedback (message, family_id) values ('Forslag fra Tante Lis', :'fid');
select test.fails('uden for familien kan man ikke forlade den', format('select public.leave_family(%L)', :'fid2'));
select public.leave_family(:'fid');
select test.eq('efter at have forladt familien har enheden ingen adgang', (select count(*) from public.my_memberships()), 0::bigint);
select test.eq('...og ser ingen ønsker', (select count(*) from public.wishes), 0::bigint);
reset role;
select test.eq('personen er slettet', (select count(*) from public.people where name = 'Tante Lis'), 0::bigint);
select test.eq('forslag fra den, der forlod familien, er slettet', (select count(*) from public.feedback where message = 'Forslag fra Tante Lis'), 0::bigint);
select test.eq('andres forslag er urørte', (select count(*) from public.feedback), 10::bigint);

-- Ejeren kan ikke forlade (kun slette familien)
select test.login(:maria);
select test.fails('ejeren kan ikke forlade familien', format('select public.leave_family(%L)', :'fid'));

-- Gerda (gæst) reserverer en gave og forlader familien: reservationen bliver anonym
select test.login('ffffffff-ffff-ffff-ffff-ffffffffffff');
select public.join_as_guest(:'gtok2', 'Gerda');
insert into public.claims (wish_id, status) values (:'w_charlie', 'reserved');
select public.leave_family(:'fid');
select test.login(:maria);
select test.eq('reservationen står tilbage som anonym (ingen person)', (select count(*) from public.claims where wish_id = :'w_charlie' and by_person_id is null), 1::bigint);
reset role;
select test.eq('Gerda er slettet', (select count(*) from public.people where name = 'Gerda'), 0::bigint);

-- Ønsker uden modtager slettes, når personen fjernes
select test.login(:maria);
insert into public.people (family_id, name, kind) values (:'fid', 'Voksen X', 'adult') returning id as p_x \gset
insert into public.wishes (family_id, title) values (:'fid', 'Kun til Voksen X') returning id as w_kun_x \gset
insert into public.wishes (family_id, title) values (:'fid', 'Fælles Maria og Voksen X') returning id as w_fael_x \gset
insert into public.wish_people values (:'w_kun_x', :'p_x'), (:'w_fael_x', :'p_x'), (:'w_fael_x', :'p_maria');
select test.eq('ejeren kan fjerne personen', test.affected(format('delete from public.people where id = %L', :'p_x')), 1::bigint);
select test.eq('ønsker, der kun hørte til personen, er slettet', (select count(*) from public.wishes where id = :'w_kun_x'), 0::bigint);
select test.eq('det fælles ønske består, fordi Maria stadig er modtager', (select count(*) from public.wishes where id = :'w_fael_x'), 1::bigint);

\echo '--- 7. Gendannelse efter tabt telefon ---'
select test.login(:maria);
select public.create_invite(:'p_maria') as tok_gen \gset
reset role;
select test.eq('gendannelseslink udløber ikke', (select invite_expires is null from public.people where id = :'p_maria'), true);
select test.login(:maria);
select public.create_invite(:'p_rasmus') as tok_ras2 \gset
reset role;
select test.eq('invitation til en anden udløber om ca. 14 dage', (select invite_expires between now() + interval '13 days' and now() + interval '15 days' from public.people where id = :'p_rasmus'), true);
update public.people set invite_expires = now() - interval '1 minute' where id = :'p_rasmus';
select test.login('99999999-9999-9999-9999-999999999999');
select test.fails('udløbet invitation virker ikke', format('select public.claim_invite(%L)', :'tok_ras2'));
select test.login(:maria);
select test.login('55555555-5555-5555-5555-555555555555');
select public.claim_invite(:'tok_gen');
select test.eq('ny enhed er nu Maria', (select person_name from public.my_memberships()), 'Maria'::text);
select test.login(:maria);
select test.eq('gammel enhed har mistet adgangen', (select count(*) from public.my_memberships()), 0::bigint);
select test.eq('gammel enhed ser ikke længere ønsker', (select count(*) from public.wishes), 0::bigint);

\echo '--- 7b. Super admin ---'
reset role;
insert into public.platform_admins (user_id, note) values ('66666666-6666-6666-6666-666666666666', 'Support');
select test.login(:rasmus);
select test.fails('almindelig bruger kan ikke bruge admin_find', $$select * from public.admin_find('Maria')$$);
select test.fails('almindelig bruger kan ikke bruge admin_create_invite', format('select public.admin_create_invite(%L)', :'p_mormor'));
select test.eq('almindelig bruger er ikke super admin', public.is_platform_admin(), false);
select test.fails('almindelig bruger kan ikke læse platform_admins', 'select * from public.platform_admins');
select test.fails('almindelig bruger kan ikke læse audit_log', 'select * from public.audit_log');
select test.login('66666666-6666-6666-6666-666666666666');
select test.eq('super admin genkendes', public.is_platform_admin(), true);
select test.eq('super admin kan søge', (select count(*) from public.admin_find('Mormor')) >= 1, true);
select test.fails('søgning kræver mindst 2 tegn', $$select * from public.admin_find('M')$$);
select public.admin_create_invite(:'p_mormor') as tok_admin \gset
select test.fails('admin kan ikke lave link til barn', format('select public.admin_create_invite(%L)', :'p_vincent'));
select test.login('77777777-7777-7777-7777-777777777777');
select public.claim_invite(:'tok_admin');
select test.eq('ny enhed er Mormor via admin-link', (select person_name from public.my_memberships()), 'Mormor'::text);
select test.login(:mormor);
select test.eq('Mormors gamle enhed har mistet adgangen', (select count(*) from public.my_memberships()), 0::bigint);
reset role;
select test.eq('lykkede admin-handlinger er logget (søgning + link)', (select count(*) from public.audit_log where action in ('admin_find', 'admin_create_invite')), 2::bigint);

\echo '--- 7c. Grænse for antal personer ---'
select test.login(:fremmed);
select public.get_guest_link(:'fid2') as gtok3 \gset
reset role;
insert into public.people (family_id, name, kind) select :'fid2', 'x' || g, 'child' from generate_series(1, 199) g;
select test.login('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select test.fails('familie med 200 personer er fuld', format('select public.join_as_guest(%L, %L)', :'gtok3', 'Ny'));

\echo '--- 7d. Gaveidéer (AI): til/fra, grænse pr. måned, kun voksne ---'
select test.login('55555555-5555-5555-5555-555555555555');
select test.eq('idéer er slået fra som standard', (public.idea_status(:'fid')::jsonb ->> 'enabled')::boolean, false);
select test.fails('kan ikke reservere runde, når funktionen er slået fra', format('select public.reserve_idea_round(%L)', :'fid'));
update public.families set ideas_enabled = true where id = :'fid';
select test.eq('ejeren kan slå idéer til', (select ideas_enabled from public.families where id = :'fid'), true);
select test.eq('der er 10 runder tilbage', (public.idea_status(:'fid')::jsonb ->> 'left')::int, 10);
select public.reserve_idea_round(:'fid')::jsonb ->> 'id' as rid \gset
select test.eq('en runde er brugt', (public.idea_status(:'fid')::jsonb ->> 'left')::int, 9);
select public.refund_idea_round(:'rid'::uuid);
select test.eq('runden gives tilbage, hvis AI fejler', (public.idea_status(:'fid')::jsonb ->> 'left')::int, 10);
select public.refund_idea_round(:'rid'::uuid);
select test.eq('en runde kan kun gives tilbage én gang', (public.idea_status(:'fid')::jsonb ->> 'left')::int, 10);
select public.reserve_idea_round(:'fid') from generate_series(1, 10);
select test.eq('alle 10 runder er brugt', (public.idea_status(:'fid')::jsonb ->> 'left')::int, 0);
select test.fails('runde nr. 11 afvises', format('select public.reserve_idea_round(%L)', :'fid'));
select test.login(:rasmus);
update public.families set ideas_enabled = false where id = :'fid';
select test.eq('voksen kan ikke ændre indstillingen (ingen rækker rørt)', (select ideas_enabled from public.families where id = :'fid'), true);
select test.eq('voksen kan se status', (public.idea_status(:'fid')::jsonb ->> 'left')::int, 0);
select test.login(:fremmed);
select test.fails('fremmed kan ikke se status', format('select public.idea_status(%L)', :'fid'));
select test.fails('fremmed kan ikke reservere', format('select public.reserve_idea_round(%L)', :'fid'));
select test.fails('klienter kan ikke læse runder direkte', 'select * from public.idea_rounds');
select test.login('77777777-7777-7777-7777-777777777777');
select test.fails('gæst kan ikke bede om idéer', format('select public.reserve_idea_round(%L)', :'fid'));
select test.fails('gæst kan ikke se status', format('select public.idea_status(%L)', :'fid'));
reset role;
update public.idea_rounds set created_at = created_at - interval '40 days' where family_id = :'fid';
select test.login('55555555-5555-5555-5555-555555555555');
select test.eq('nye runder en ny måned: grænsen nulstilles', (public.idea_status(:'fid')::jsonb ->> 'left')::int, 10);

\echo '--- 7e. Feedback på gaveidéer ---'
select test.login('55555555-5555-5555-5555-555555555555');
select test.eq('voksen kan gemme "har allerede"', test.affected(format('insert into public.idea_feedback (family_id, person_id, title, verdict) values (%L, %L, %L, %L)', :'fid', :'p_vincent', 'Magnetisk byggesæt', 'has')), 1::bigint);
select test.eq('voksen kan gemme "ikke relevant" med grund og tekst', test.affected(format('insert into public.idea_feedback (family_id, person_id, title, verdict, reason_code, reason_text) values (%L, %L, %L, %L, %L, %L)', :'fid', :'p_vincent', 'Fodboldtrøje', 'irrelevant', 'not_interested', 'Hader fodbold')), 1::bigint);
select test.eq('voksne kan læse noterne', (select count(*) from public.idea_feedback where person_id = :'p_vincent'), 2::bigint);
select test.fails('ugyldig dom afvises', format('insert into public.idea_feedback (family_id, person_id, title, verdict) values (%L, %L, %L, %L)', :'fid', :'p_vincent', 'X', 'maybe'));
select test.fails('ugyldig grund afvises', format('insert into public.idea_feedback (family_id, person_id, title, verdict, reason_code) values (%L, %L, %L, %L, %L)', :'fid', :'p_vincent', 'X', 'irrelevant', 'hacker'));
select test.fails('for lang tekst afvises', format('insert into public.idea_feedback (family_id, person_id, title, verdict, reason_text) values (%L, %L, %L, %L, %L)', :'fid', :'p_vincent', 'X', 'irrelevant', repeat('x', 61)));
select test.fails('kan ikke gemme noter om en gæst', format('insert into public.idea_feedback (family_id, person_id, title, verdict) values (%L, %L, %L, %L)', :'fid', :'p_mormor', 'X', 'has'));
select test.fails('person fra en anden familie afvises', format('insert into public.idea_feedback (family_id, person_id, title, verdict) values (%L, (select id from public.people where family_id = %L limit 1), %L, %L)', :'fid', :'fid2', 'X', 'has')) where true;
select test.login(:fremmed);
select test.eq('fremmed kan ikke læse noterne', (select count(*) from public.idea_feedback), 0::bigint);
select test.fails('fremmed kan ikke gemme noter i andres familie', format('insert into public.idea_feedback (family_id, person_id, title, verdict) values (%L, %L, %L, %L)', :'fid', :'p_vincent', 'X', 'has'));
select test.login('77777777-7777-7777-7777-777777777777');
select test.eq('gæst kan ikke læse noterne', (select count(*) from public.idea_feedback), 0::bigint);
select test.fails('gæst kan ikke gemme noter', format('insert into public.idea_feedback (family_id, person_id, title, verdict) values (%L, %L, %L, %L)', :'fid', :'p_vincent', 'X', 'has'));
select test.login('55555555-5555-5555-5555-555555555555');
select test.eq('voksen kan slette en note', test.affected(format('delete from public.idea_feedback where person_id = %L and title = %L', :'p_vincent', 'Fodboldtrøje')), 1::bigint);
reset role;
insert into public.idea_feedback (family_id, person_id, title, verdict) select :'fid', :'p_vincent', 'Idé ' || g, 'has' from generate_series(1, 59) g;
select test.login('55555555-5555-5555-5555-555555555555');
select test.fails('højst 60 noter pr. person', format('insert into public.idea_feedback (family_id, person_id, title, verdict) values (%L, %L, %L, %L)', :'fid', :'p_vincent', 'En for meget', 'has'));
reset role;
delete from public.people where id = :'p_vincent';
select test.eq('noterne slettes sammen med personen', (select count(*) from public.idea_feedback where person_id = :'p_vincent'), 0::bigint);

\echo '--- 7f. Flere enheder pr. person ---'
select test.login('55555555-5555-5555-5555-555555555555');
select test.eq('uden alias er app_uid() enhedens eget id', public.app_uid(), '55555555-5555-5555-5555-555555555555'::uuid);
select public.create_device_code()::jsonb ->> 'code' as dcode \gset
select test.eq('koden har 10 tegn', length(:'dcode'), 10);
reset role;
select test.eq('selve koden gemmes ikke (kun hash)', (select count(*) from public.device_codes where code_hash = :'dcode'), 0::bigint);
select test.login('a2a2a2a2-a2a2-a2a2-a2a2-a2a2a2a2a2a2');
select test.eq('ny enhed har ingen adgang først', (select count(*) from public.my_memberships()), 0::bigint);
select test.eq('forkert kode afvises', (public.redeem_device_code('ABCDEFGHJK', 'x')::jsonb ->> 'ok')::boolean, false);
select test.eq('rigtig kode (med bindestreg og små bogstaver) tilføjer enheden', (public.redeem_device_code(lower(substr(:'dcode', 1, 5)) || '-' || substr(:'dcode', 6), 'iPhone Safari')::jsonb ->> 'families')::int, 1);
select test.eq('ny enhed ser nu familien', (select count(*) from public.my_memberships()), 1::bigint);
select test.eq('...og er ejer (præcis som første enhed)', public.is_family_owner(:'fid'), true);
select test.eq('app_uid() er identiteten', public.app_uid(), '55555555-5555-5555-5555-555555555555'::uuid);
insert into public.wishes (family_id, title) values (:'fid', 'Fra ekstra enhed') returning id as w_dev \gset
reset role;
select test.eq('ønske oprettet fra ekstra enhed tilhører identiteten', (select created_by from public.wishes where id = :'w_dev'), '55555555-5555-5555-5555-555555555555'::uuid);
select test.login('55555555-5555-5555-5555-555555555555');
select test.eq('første enhed ser ønsket fra den anden', (select count(*) from public.wishes where id = :'w_dev'), 1::bigint);
select test.login('a3a3a3a3-a3a3-a3a3-a3a3-a3a3a3a3a3a3');
select test.eq('koden kan kun bruges én gang', (public.redeem_device_code(:'dcode', 'x')::jsonb ->> 'ok')::boolean, false);
select test.login('55555555-5555-5555-5555-555555555555');
select public.create_device_code()::jsonb ->> 'code' as dcode2 \gset
reset role;
update public.device_codes set expires_at = now() - interval '1 second';
select test.login('a3a3a3a3-a3a3-a3a3-a3a3-a3a3a3a3a3a3');
select test.eq('udløbet kode afvises', (public.redeem_device_code(:'dcode2', 'x')::jsonb ->> 'ok')::boolean, false);
select test.login('a2a2a2a2-a2a2-a2a2-a2a2-a2a2a2a2a2a2');
select public.create_device_code()::jsonb ->> 'code' as dcode3 \gset
select test.login('a3a3a3a3-a3a3-a3a3-a3a3-a3a3a3a3a3a3');
select public.redeem_device_code(:'dcode3', 'Computer');
select test.eq('en ekstra enhed kan selv lave en kode, og den tredje enhed kommer ind', (select count(*) from public.my_memberships()), 1::bigint);
select test.login('55555555-5555-5555-5555-555555555555');
select test.eq('oversigt: første enhed + 2 ekstra', (select count(*) from public.my_devices()), 3::bigint);
select test.eq('oversigten markerer, at dette er den første enhed', (select is_this from public.my_devices() where is_main), true);
select test.fails('en enhed kan ikke bruge sin egen identitets kode', format('select public.redeem_device_code(%L, %L)', (public.create_device_code()::jsonb ->> 'code'), 'x'));
select test.login('77777777-7777-7777-7777-777777777777');
select public.create_device_code()::jsonb ->> 'code' as dcode_g \gset
select test.login('55555555-5555-5555-5555-555555555555');
select public.create_device_code()::jsonb ->> 'code' as dcode4 \gset
select test.login('77777777-7777-7777-7777-777777777777');
select test.fails('enhed, der allerede er med i en familie, kan ikke tilføjes til en anden identitet', format('select public.redeem_device_code(%L, %L)', :'dcode4', 'x'));
select test.login('a5a5a5a5-a5a5-a5a5-a5a5-a5a5a5a5a5a5');
select test.eq('forsøg 1', (public.redeem_device_code('AAAAAAAAAA', 'x')::jsonb ->> 'ok')::boolean, false);
select test.eq('forsøg 2', (public.redeem_device_code('AAAAAAAAAB', 'x')::jsonb ->> 'ok')::boolean, false);
select test.eq('forsøg 3', (public.redeem_device_code('AAAAAAAAAC', 'x')::jsonb ->> 'ok')::boolean, false);
select test.eq('forsøg 4', (public.redeem_device_code('AAAAAAAAAD', 'x')::jsonb ->> 'ok')::boolean, false);
select test.eq('forsøg 5', (public.redeem_device_code('AAAAAAAAAE', 'x')::jsonb ->> 'ok')::boolean, false);
select test.fails('efter 5 forkerte forsøg afvises også den rigtige kode (begrænsning)', format('select public.redeem_device_code(%L, %L)', :'dcode4', 'x'));
select test.eq('begrænsningen gav ikke adgang', (select count(*) from public.my_memberships()), 0::bigint);
reset role;
delete from public.device_code_fails;
select test.login('a5a5a5a5-a5a5-a5a5-a5a5-a5a5a5a5a5a5');
select test.fails('klienter kan ikke læse device_links', 'select * from public.device_links');
select test.fails('klienter kan ikke læse device_codes', 'select * from public.device_codes');
select test.fails('klienter kan ikke indsætte alias selv', format('insert into public.device_links (device_uid, identity_uid) values (%L, %L)', 'a5a5a5a5-a5a5-a5a5-a5a5-a5a5a5a5a5a5', '55555555-5555-5555-5555-555555555555'));
reset role;
insert into public.device_links (device_uid, identity_uid) select gen_random_uuid(), '55555555-5555-5555-5555-555555555555'::uuid from generate_series(1, 3);
select test.eq('der er nu 5 ekstra enheder', (select count(*) from public.device_links where identity_uid = '55555555-5555-5555-5555-555555555555'::uuid), 5::bigint);
select test.login('55555555-5555-5555-5555-555555555555');
select public.create_device_code()::jsonb ->> 'code' as dcode5 \gset
select test.login('a5a5a5a5-a5a5-a5a5-a5a5-a5a5a5a5a5a5');
select test.fails('højst 5 ekstra enheder', format('select public.redeem_device_code(%L, %L)', :'dcode5', 'x'));
reset role;
delete from public.device_links where label is null;
select test.login('55555555-5555-5555-5555-555555555555');
select id as dev_id from public.my_devices() where label = 'iPhone Safari' \gset
select public.remove_device(:'dev_id');
select test.login('a2a2a2a2-a2a2-a2a2-a2a2-a2a2a2a2a2a2');
select test.eq('fjernet enhed har mistet adgangen', (select count(*) from public.my_memberships()), 0::bigint);
select test.eq('...og er blevet en almindelig ny enhed', public.app_uid(), 'a2a2a2a2-a2a2-a2a2-a2a2-a2a2a2a2a2a2'::uuid);
select test.login('a3a3a3a3-a3a3-a3a3-a3a3-a3a3a3a3a3a3');
select public.forget_this_device();
select test.eq('"log ud" fjerner enhedens alias', (select count(*) from public.my_memberships()), 0::bigint);
select test.login('55555555-5555-5555-5555-555555555555');
select test.eq('oversigt: kun den første enhed er tilbage', (select count(*) from public.my_devices()), 1::bigint);
select test.eq('ejeren har stadig fuld adgang', public.is_family_owner(:'fid'), true);

-- Gendannelseslink flytter personen og logger alle gamle enheder ud (inkl. alias)
select test.login(:fremmed);
select public.create_device_code()::jsonb ->> 'code' as dcode6 \gset
select test.login('a7a7a7a7-a7a7-a7a7-a7a7-a7a7a7a7a7a7');
select public.redeem_device_code(:'dcode6', 'Tablet');
select test.eq('fremmeds ekstra enhed ser familien', (select count(*) from public.my_memberships()), 1::bigint);
select id as p_fremmed from public.people where family_id = :'fid2' and is_owner \gset
select test.login(:fremmed);
select public.create_invite(:'p_fremmed') as tok_frem \gset
select test.login('a8a8a8a8-a8a8-a8a8-a8a8-a8a8a8a8a8a8');
select public.claim_invite(:'tok_frem');
select test.eq('ny enhed via gendannelseslink er nu personen', (select count(*) from public.my_memberships()), 1::bigint);
select test.login(:fremmed);
select test.eq('den gamle enhed har mistet adgangen', (select count(*) from public.my_memberships()), 0::bigint);
select test.login('a7a7a7a7-a7a7-a7a7-a7a7-a7a7a7a7a7a7');
select test.eq('...og dens ekstra enhed også', (select count(*) from public.my_memberships()), 0::bigint);
select test.login('a8a8a8a8-a8a8-a8a8-a8a8-a8a8a8a8a8a8');
select test.eq('den nye enhed er ejer af sin familie', public.is_family_owner(:'fid2'), true);

\echo '--- 8. Sletning (GDPR) ---'
select test.login('55555555-5555-5555-5555-555555555555');
select public.delete_family(:'fid');
reset role;
select test.eq('alt er slettet', (select count(*) from public.wishes where family_id = :'fid') + (select count(*) from public.people where family_id = :'fid') + (select count(*) from public.claims), 0::bigint);

\echo ''
\echo 'ALLE TESTS BESTÅET'
