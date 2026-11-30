# Procedurer

Sidst opdateret: 30. november 2026 · Ansvarlig: Rasmus Lindblad Sørensen

## 1. Anmodninger fra registrerede (indsigt, sletning m.m.)
**Frist:** svar senest **1 måned** efter modtagelsen (kan forlænges med to måneder ved komplekse sager; giv besked inden for den første måned).

1. **Notér** modtagelsesdato, hvem anmoder, og hvad der ønskes (log: dato, ID, handling, afsluttet).
2. **Pege på selvbetjening først:** Indsigt og portabilitet: *Indstillinger → Hent mine data*. Sletning: *Forlad familien*. Berigtigelse: *Indstillinger → Mig*.
3. **Identitet.** Der er ingen konti, så kontrollér på en måde, der passer til risikoen:
   - Bed om *enheds-id* (vises under Indstillinger → Mig) og familiens navn. Kun den, der har enheden, kan se det.
   - Alternativt: bekræftelse fra familiens ejer.
   - Giv aldrig oplysninger ud om andre personer end anmelderen. Børns oplysninger: kun til en voksen i familien.
4. **Udfør** (eller afvis med begrundelse, hvis anmodningen er åbenlyst grundløs). Sletning, som ikke kan gøres i appen (fx ejer, der har mistet adgang): brug support-værktøjerne eller SQL (se punkt 3), og notér handlingen.
5. **Svar** skriftligt og gem svaret.

## 2. Brud på persondatasikkerheden
Et brud er fx uautoriseret adgang, tab eller utilsigtet offentliggørelse af persondata (herunder lækkede links eller nøgler).

1. **Stop skaden:** skift/tilbagekald nøgler, slå links fra (nyt gæstelink; slet delelinks), luk hullet.
2. **Notér** tidspunkt for opdagelse, hvad der skete, hvilke data og hvor mange personer.
3. **Vurdér risiko** for de registrerede (børns oplysninger tæller tungt). Er risikoen **ikke usandsynlig**: anmeld til **Datatilsynet senest 72 timer** efter, du blev opmærksom (digitalt via Datatilsynets løsning på virk.dk).
4. **Er risikoen høj:** underret også de berørte uden unødig forsinkelse (i appen og/eller via familiens ejere).
5. **Dokumentér** alle brud i en intern brudlog, også dem der ikke anmeldes (hvad, effekt, handling, begrundelse).
6. **Lær:** opdatér tests og procedurer.

**Skabelon til brudlog:** Dato/tid opdaget · Hvem opdagede · Beskrivelse · Berørte personer (antal/type) · Datatyper · Konsekvenser · Handlinger · Anmeldt til Datatilsynet (ja/nej + dato) · Berørte underrettet (ja/nej + dato) · Opfølgning.

## 3. Sletning og oprydning
**Individuel sletning (i appen):** en person forlader familien, eller ejeren fjerner personen. Ejeren sletter familien. Ønsker uden modtager slettes automatisk.

**Anonym enhed uden familie:** hvis en registreret beder om sletning af sit anonyme id, slet brugeren i Supabase (*Authentication → Users*) efter at have fundet id'et (= *enheds-id*).

**Årlig oprydning** (kør i Supabase SQL Editor; sæt en kalenderpåmindelse):

```sql
-- Supportlog ældre end 12 måneder
delete from public.audit_log where at < now() - interval '12 months';

-- Behandlede forslag ældre end 12 måneder
delete from public.feedback where status in ('laest', 'faerdig') and created_at < now() - interval '12 months';

-- Ubehandlede forslag ældre end 24 måneder
delete from public.feedback where created_at < now() - interval '24 months';
```

Tjek også: gamle, ubrugte anonyme brugere i *Authentication → Users* kan ryddes efter behov.

## 4. Brug af support-adgang (super admin)
- Kun én super admin (angivet i `platform_admins`). Hold listen kort.
- Brug kun support-værktøjerne, når en person har bedt om hjælp, og anmodningen virker rigtig (verificér via familiens ejer, hvis du er i tvivl).
- Et nyt login-link giver adgang til personens visning, herunder skjulte reservationer. Brug det kun til at overdrage adgangen, ikke til at læse med.
- Alle handlinger logges automatisk (`audit_log`). Gennemgå loggen mindst én gang om året.

## 5. Adgangsstyring og nøgler
- Hemmelige nøgler (service role, access tokens) deles aldrig i chat, kode eller repo. Brug kun *publishable key* i appen.
- Slå to-faktor til på GitHub-, Netlify- og Supabase-kontoerne.
- Tilbagekald personlige adgangsnøgler, når de ikke længere bruges.

## 6. Ændringer i tjenesten
Før en ny funktion, der behandler nye typer persondata eller bruger nye leverandører: opdatér fortegnelsen, databehandlere, privatlivspolitikken og konsekvensanalysen, og meddel væsentlige ændringer i appen.
