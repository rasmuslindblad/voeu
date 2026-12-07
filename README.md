# Voeu

Ønskelister for familien. Ingen login, ingen reklamer. Hver person har en liste; alle andre i familien kan se, hvad der er reserveret eller købt, undtagen den, ønsket er til.

- **Familier og invitationer:** Én opretter familien. Voksne inviteres med personlige engangslinks.
- **Del-knap:** Voksne har en egen knap, **Del**, ved siden af indstillinger. Siden samler familielinket, linkene til enkelte lister og en oversigt over, hvem der har adgang.
- **Gæster via delelinks:** Bedsteforældre, onkler og tanter får et link, skriver deres navn og kan se lister og reservere gaver. Linket kan gælde **hele familien** eller **kun én persons liste** (flere kan lægges sammen). Den begrænsede adgang håndhæves i databasen. Voksne laver og sletter links; ejeren kan lave et nyt familielink og fjerne gæster.
- **Nedtælling pr. liste:** Hver liste har sin egen nedtælling (standard jul; voksne vælger selv, fx en fødselsdag). Gæster ser listens nedtælling.
- **Forslag til forbedringer:** Alle kan sende forslag. Super admin læser dem på `#/admin`, og kan få dem som besked på telefonen (se nedenfor).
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
3. SQL Editor: kør `supabase/001_schema.sql`, derefter `002_platform_admin.sql`, `003_guest_link.sql`, `004_share_links_countdown_feedback.sql`, `005_guest_lockdown.sql` og `006_privacy.sql` (ét ad gangen, i den rækkefølge).
4. Advisors → Security Advisor: gennemgå advarsler.
5. Indsæt *Project URL* og *publishable key* i `public/config.js`. **Aldrig** secret/service_role-nøglen.

### 2. Netlify
1. Importér dette repo (Add new project → Import from Git). Ingen build-kommando; publish-mappen er `public`.
2. Valgfrit: miljøvariablerne `SUPABASE_URL` og `SUPABASE_PUBLISHABLE_KEY` (standardværdierne i funktionerne er projektets offentlige værdier).
3. Valgfrit, **besked om nye forslag**: sæt `FEEDBACK_NOTIFY_URL` til adressen på et emne på [ntfy.sh](https://ntfy.sh), fx `https://ntfy.sh/voeu-et-langt-hemmeligt-navn`. Installér den gratis ntfy-app på telefonen, og abonnér på samme emne. Så får du en push, hver gang nogen sender et forslag. Er variablen ikke sat, sker der intet, og forslagene kan stadig læses på support-siden. Alle, der kender emnets navn, kan læse med, så vælg et langt, tilfældigt navn.

### 3. Gør dig selv til super admin
1. Åbn appen på din telefon → Indstillinger → kopiér **Enheds-id**.
2. Kør i Supabase SQL Editor:
   ```sql
   insert into public.platform_admins (user_id, note) values ('<enheds-id>', 'Dit navn');
   ```
3. Åbn `https://din-adresse/#/admin`.

Et nyt magisk link gør, at det gamle holder op med at virke. Der gemmes kun et hash af links, så ingen kan finde et eksisterende link frem; man kan kun lave et nyt.

## Privatliv
Privatlivspolitik (`public/privatliv.html`) og vilkår (`public/vilkaar.html`) vises i appen. De indeholder gule felter (`[UDFYLD: …]`), som skal udfyldes, før appen deles med andre. Interne dokumenter (fortegnelse, databehandlere, procedurer og konsekvensanalyse) ligger i [`docs/privatliv/`](docs/privatliv/README.md) sammen med en tjekliste. Det er et udkast og ikke juridisk rådgivning.

Appen understøtter rettighederne selv: *Hent mine data* (indsigt/portabilitet), *Forlad familien og slet mine data*, rettelse af navn/fødselsdag og sletning af hele familien (ejeren).

> **Før appen deles med andre familier:** få en jurist til at gennemgå privatlivspolitik og vilkår, og tag stilling til backups (Supabase Free tager ikke automatiske sikkerhedskopier). Se `docs/privatliv/README.md` og `CLAUDE.md`.

## Tests

```bash
# Databasen og adgangsreglerne (164 kontroller). Kræver psql/Postgres lokalt.
PGUSER=postgres supabase/test/run-tests.sh

# Hele appen i en rigtig browser mod lokal Postgres (205 kontroller, inkl. CSP, sprog, introfilm og gaveidéer).
cd test && npm install && ./run-e2e.sh

# Hentning af produktinfo, SSRF-beskyttelse, titel, farve/størrelse (88 kontroller)
node test/meta.test.mjs

# Beskeder om nye forslag (16 kontroller)
node test/notify.test.mjs

# Gaveidéer: login, runder, AI-kald, tilbagegivelse, renset input
node test/ideas.test.mjs

# Alle tekster findes på engelsk og svensk, med samme pladsholdere
node test/i18n.test.mjs
```

`test/` og `supabase/test/` er kun til lokal test. Filerne i `supabase/test/` må ikke køres i Supabase.

## Sprog
Appen findes på dansk (kildesprog), engelsk og svensk. Sproget følger browserens sprogliste (første understøttede sprog; findes ingen, bliver det engelsk). Det kan skiftes med 🌐-knappen i øverste højre hjørne (velkomst, forside, indstillinger); valget huskes. Teksterne ligger i `public/i18n.js`; dansk tekst i `app.js` er nøglen. Nye tekster skrives som `T("dansk tekst")` og tilføjes i begge sprog (`node test/i18n.test.mjs` fejler ellers). Privatlivspolitik og vilkår findes også som `-en`/`-sv`-sider; de er vejledende oversættelser, og den danske version gælder. Support-/adminsiden er kun på dansk.

## Introfilm og hjemmeskærm
Velkomstsiden har øverst en kort, animeret introfilm (5 scener, på brugerens sprog, tryk for næste). Den er bygget i HTML/CSS i `app.js` (`FILM`), så den er oversat, vejer næsten intet og virker med CSP. Knappen "Læg på hjemmeskærmen" findes på velkomstsiden, i filmens sidste scene og under Indstillinger → Mig. På Android/Chrome/Edge åbner den det rigtige installationsvindue; på iPhone (hvor Apple ikke tillader en knap) og andre viser den en trin-for-trin-vejledning. Knappen skjules, når appen allerede kører som installeret app.

## Gaveidéer med AI (valgfri)
Ejeren slår funktionen til under Indstillinger → Familie (slået fra som standard). Voksne får så knappen *Giv mig idéer til …* på en persons liste: de vælger aldersgruppe (forudfyldt ud fra fødselsdato) og evt. køn og får 6 forslag, som kan lægges ind som ønsker. Højst **10 runder pr. familie pr. kalendermåned** (dansk tid), tælles i databasen (`supabase/007_gift_ideas.sql`, kør efter 001–006).

Netlify-funktionen `netlify/functions/ideas.mjs` kalder Anthropic. Der sendes kun aldersgruppe, evt. køn og ønsketitler (renset for links, e-mails og lange tal), aldrig navne, familienavn, links eller fødselsdato. En runde reserveres i databasen med brugerens egen adgang og gives tilbage, hvis AI-kaldet fejler. Selve forslagene gemmes ikke.

**Feedback:** Hvert forslag kan markeres *Har den allerede* eller *Ikke relevant* (fast grund + evt. kort tekst uden navne). Det gemmes pr. person (`supabase/009_idea_feedback.sql`, højst 60 pr. person, kun voksne kan se/slette) og sendes med næste gang (`person_id` → funktionen henter det med brugerens egen adgang). Voksne kan se, slette og rydde det i dialogen (*Se / ryd*). Uden 009 virker idéerne som før, bare uden feedback-knapperne.

**Opsætning (nøglen sættes kun i Netlify, aldrig i koden eller chat):**
1. Kør `supabase/007_gift_ideas.sql` i Supabase SQL Editor.
2. Opret en API-nøgle på console.anthropic.com (API keys), læg penge på kontoen og sæt en månedlig udgiftsgrænse.
3. Netlify → Site configuration → Environment variables → tilføj `ANTHROPIC_API_KEY` (markér som hemmelig/secret) og gem. Valgfrit: `ANTHROPIC_MODEL` (standard `claude-haiku-5-5`).
4. Deploy igen (Deploys → Trigger deploy), og slå funktionen til i appen.
Uden nøglen svarer funktionen blot, at idéer ikke er sat op endnu.

## Flere enheder (log ind på en anden enhed)
En person har en *identitet* (`people.user_id`), og hver enhed er en anonym bruger. En ekstra enhed får et alias (`device_links`), og alle regler bruger `public.app_uid()` (identiteten) i stedet for `auth.uid()` (`supabase/010_multi_device.sql`, kør efter 001–009). **Nye SQL-funktioner og regler skal bruge `public.app_uid()`.**

- Under Indstillinger → Enheder laver man en engangskode (10 tegn, gælder 10 minutter, gemmes kun som hash) med QR-kode. På den nye enhed skrives koden i feltet *Har du fået et link eller en kode?* (eller QR-linket `#/code/KODE` åbnes).
- Højst 5 ekstra enheder. 5 forkerte forsøg pr. enhed pr. 10 minutter (og 300 i alt) giver en pause. Enheder kan fjernes i oversigten, og *Log ud* fjerner enhedens alias.
- En app på hjemmeskærmen på iPhone har egen lagring og er derfor en ny enhed; installationsvejledningen advarer og tilbyder en kode.
- Gendannelseslinket (efter en tabt telefon) er uændret: det *flytter* personen til den nye enhed og logger alle andre enheder ud.
- QR-koder laves med det indlejrede `public/vendor/qrcode.js` (qrcode-generator, MIT). På velkomstsiden kan man scanne en QR-kode med kameraet (*Scan QR-kode*, virker også i en app på hjemmeskærmen). Scanningen bruger `public/vendor/jsqr.js` (jsQR, Apache-2.0), som først hentes, når scanneren åbnes. Kameraet er kun tilladt for appen selv (`Permissions-Policy: camera=(self)` i `netlify.toml`); billederne forlader aldrig enheden.

## Kendte begrænsninger og næste skridt
- **Ejerens tabte telefon:** Ejeren bør gemme et *Gendannelseslink* (Indstillinger). Ellers kræves support.
- **Støtte til flere ejere/overdragelse** af familien er ikke bygget.
- **Reservationer** opdateres, når appen åbnes igen eller man ændrer noget (ingen live-opdatering endnu).
- **Gæstelinket** kan bruges af alle, der har det. Kommer det på afveje, kan ejeren lave et nyt (nye gæster kan så ikke bruge det gamle) og fjerne gæster. Der er en grænse på 200 personer pr. familie.
- **Pricerunner-søgelinket** bruger adressen `pricerunner.dk/results?q=`. Den er bekræftet på Pricerunners svenske side, men ikke på den danske, så tjek, at den virker.
- **Rate limits:** Begrænsning i `meta`-funktionen er pr. kørende instans. Brug Supabases indbyggede begrænsning mod massetilmelding af anonyme konti.
- **iPhone-app, push, delings-menu, leveringstider** er ikke bygget.
- **Persondata:** Børns navne og ønsker er persondata. Før offentlig lancering: privatlivspolitik og databehandleraftale med Supabase og Netlify.
