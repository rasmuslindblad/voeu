# Databehandlere og aftaler

Sidst opdateret: 30. november 2026

| Leverandør | Rolle | Data | Region / overførsel | Aftale | Status |
|---|---|---|---|---|---|
| **Supabase, Inc.** | Databehandler: database og anonyme brugerkonti | Alle appens data (se fortegnelse.md) | Projektets region: EU (Irland). Leverandøren er amerikansk | Databehandleraftale (DPA) fra Supabase | [ ] Accepteret/underskrevet · [x] Region bekræftet (EU, Irland) |
| **Netlify, Inc.** | Databehandler: hosting, serverfunktioner, logfiler | Forespørgsler (IP, tid), indhold der passerer funktionerne | Amerikansk leverandør | DPA fra Netlify | [ ] Accepteret/underskrevet |
| **Anthropic, PBC** *(valgfri, kun hvis ejeren slår gaveidéer til)* | Databehandler: laver gaveforslag via API | Aldersgruppe, evt. køn, ønsketitler (renset for links, e-mails og lange tal). Aldrig navne, familienavn, links, fødselsdato | Amerikansk leverandør | DPA/kommercielle vilkår fra Anthropic. Tjek opbevaring og træning på API-data | [ ] Accepteret |
| **ntfy.sh** *(valgfri)* | Underdatabehandler/modtager af beskeder om forslag | Forslagets tekst og familiens navn | Se ntfy.sh's vilkår | Ingen aftale nødvendig, hvis funktionen ikke bruges. Brug ellers et selv-hostet ntfy eller drop funktionen | [ ] Besluttet: bruges / bruges ikke |
| **GitHub, Inc.** | Kildekode (ingen persondata) | Ingen brugerdata. Må ikke indeholde hemmelige nøgler | n/a | Ikke relevant for persondata | OK |

## Opgaver
1. **Supabase:** Hent og acceptér DPA'en (typisk under organisationens indstillinger/legal). Gem en kopi. Bekræft projektets region under *Project Settings → General* og skriv den i politikken.
2. **Netlify:** Acceptér DPA'en under kontoens indstillinger/legal. Gem en kopi.
3. **Overførselsgrundlag:** Bekræft hos hver leverandør, hvilket grundlag de bruger (EU-US Data Privacy Framework og/eller standardkontraktbestemmelser), og ret afsnit 7 i privatlivspolitikken til.
4. **Underdatabehandlere:** Læs leverandørernes lister over underdatabehandlere og abonnér på opdateringer, hvis de tilbyder det.
5. **Sikkerhedskopier:** Det gratis Supabase-abonnement tager **ikke** automatiske backups (Pro og derover tager daglige backups; Point-in-Time Recovery kan tilkøbes). Beslut, om du opgraderer til Pro, før der kommer rigtige data fra andre familier, eller tager manuelle backups med Supabase CLI. Ret afsnit 8 i politikken, hvis du skifter abonnement.
6. **Logfiler:** Notér leverandørernes opbevaringstid for logfiler.

> Ved nye leverandører (fx e-mail, analyse, App Store, push): opdatér denne fil, fortegnelsen og privatlivspolitikken, **før** de tages i brug.
