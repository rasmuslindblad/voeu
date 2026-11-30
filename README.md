# Voeu

Ønskelister for familien. Ingen login, ingen reklamer. Hver person har en liste; alle andre i familien kan se, hvad der er reserveret eller købt, undtagen den, ønsket er til.

- **Familier og invitationer:** Én opretter familien. Voksne inviteres med personlige engangslinks.
- **Gæster via ét delelink:** Bedsteforældre, onkler og tanter får samme link. De skriver deres navn og kan se alle lister og reservere gaver. Ejeren kan lave et nyt link og fjerne gæster.
- **Skjult status:** Håndhævet i databasen (Row Level Security), ikke kun i skærmbilledet.
- **Roller:** Ejer, voksen, gæst (fx bedsteforælder) og barn (uden enhed, voksne styrer listen).
- **Anledninger:** Nedtælling til jul, fødselsdage og egne datoer.
- **Hent fra link:** Indsæt et produktlink, så hentes en pæn titel (alt efter "|" fjernes), billede og pris. Farve og størrelse, der fremgår af linket eller produktdata, sættes i noten.
- **Sammenlign pris:** Hvert ønske har små links til Pricerunner og Google Shopping med varens titel som søgning.
- **Support:** En super admin kan lave et nyt magisk link til en person, der har mistet sin telefon. Alt logges.

## Opbygning

| Del | Teknologi |
|---|---|
| App | Almindelig HTML/CSS/JavaScript (ingen byggetrin), kan lægges på hjemmeskærmen (PWA) |
| Database og anonyme brugere | Supabase (Postgres + Row Level Security) |
| Hentning af produktinfo | Netlify Function (`netlify/functions/meta.mjs`) |
| Hosting | Netlify |

Skrifter og Supabase-klienten ligger i repoet (`public/fonts`, `public/vendor`), så appen ikke kalder tredjepart ud over Supabase.

## Opsætning

### 1. Supabase
1. Opret et projekt (region i EU).
2. Authentication → Sign In / Providers → slå **Allow anonymous sign-ins** til. Slå også **CAPTCHA/rate limits** til, før appen deles bredt.
3. SQL Editor: kør `supabase/001_schema.sql`, derefter `002_platform_admin.sql` og `003_guest_link.sql` (ét ad gangen, i den rækkefølge).
4. Advisors → Security Advisor: gennemgå advarsler.
5. Indsæt *Project URL* og *publishable key* i `public/config.js`. **Aldrig** secret/service_role-nøglen.

### 2. Netlify
1. Importér dette repo (Add new project → Import from Git). Ingen build-kommando; publish-mappen er `public`.
2. Valgfrit: miljøvariablerne `SUPABASE_URL` og `SUPABASE_PUBLISHABLE_KEY` (standardværdierne i funktionen er projektets offentlige værdier).

### 3. Gør dig selv til super admin
1. Åbn appen på din telefon → Indstillinger → kopiér **Enheds-id**.
2. Kør i Supabase SQL Editor:
   ```sql
   insert into public.platform_admins (user_id, note) values ('<enheds-id>', 'Dit navn');
   ```
3. Åbn `https://din-adresse/#/admin`.

Et nyt magisk link gør, at det gamle holder op med at virke. Der gemmes kun et hash af links, så ingen kan finde et eksisterende link frem; man kan kun lave et nyt.

## Tests

```bash
# Databasen og adgangsreglerne (86 kontroller). Kræver psql/Postgres lokalt.
PGUSER=postgres supabase/test/run-tests.sh

# Hele appen i en rigtig browser mod lokal Postgres (60 kontroller, inkl. CSP).
cd test && npm install && ./run-e2e.sh

# Hentning af produktinfo, SSRF-beskyttelse, titel, farve/størrelse (88 kontroller)
node test/meta.test.mjs
```

`test/` og `supabase/test/` er kun til lokal test. Filerne i `supabase/test/` må ikke køres i Supabase.

## Kendte begrænsninger og næste skridt
- **Ejerens tabte telefon:** Ejeren bør gemme et *Gendannelseslink* (Indstillinger). Ellers kræves support.
- **Støtte til flere ejere/overdragelse** af familien er ikke bygget.
- **Reservationer** opdateres, når appen åbnes igen eller man ændrer noget (ingen live-opdatering endnu).
- **Gæstelinket** kan bruges af alle, der har det. Kommer det på afveje, kan ejeren lave et nyt (nye gæster kan så ikke bruge det gamle) og fjerne gæster. Der er en grænse på 200 personer pr. familie.
- **Pricerunner-søgelinket** bruger adressen `pricerunner.dk/results?q=`. Den er bekræftet på Pricerunners svenske side, men ikke på den danske, så tjek, at den virker.
- **Rate limits:** Begrænsning i `meta`-funktionen er pr. kørende instans. Brug Supabases indbyggede begrænsning mod massetilmelding af anonyme konti.
- **iPhone-app, push, delings-menu, leveringstider** er ikke bygget.
- **Persondata:** Børns navne og ønsker er persondata. Før offentlig lancering: privatlivspolitik og databehandleraftale med Supabase og Netlify.
