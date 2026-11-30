# Privatliv og databeskyttelse (intern)

Dette er de interne dokumenter, der hører til Voeus privatlivspolitik (`public/privatliv.html`) og vilkår (`public/vilkaar.html`).

> **Vigtigt:** Dokumenterne er skrevet som et grundigt udkast ud fra, hvad appen faktisk gør, og ud fra almindelig forståelse af GDPR. De er **ikke juridisk rådgivning**. Lad en jurist (eller Datatilsynets vejledninger) gennemgå dem, før appen åbnes for andre end jeres egen kreds. Det gælder især afsnittene om dataansvar, retsgrundlag, ansvarsbegrænsning og overførsler til lande uden for EU.

## Indhold
| Fil | Hvad |
|---|---|
| [fortegnelse.md](fortegnelse.md) | Fortegnelse over behandlingsaktiviteter (GDPR art. 30) |
| [databehandlere.md](databehandlere.md) | Leverandører, databehandleraftaler og overførselsgrundlag |
| [procedurer.md](procedurer.md) | Rettighedsanmodninger, brud, sletning og årlig oprydning |
| [konsekvensanalyse.md](konsekvensanalyse.md) | Screening: skal der laves en DPIA? |

## Tjekliste før appen deles med andre familier
- [x] Navn, kontakt-e-mail og region er udfyldt (ingen postadresse). Resterende gule `[UDFYLD: …]`-felter i `public/privatliv.html` og `public/vilkaar.html`: overførselsgrundlag, sikkerhedskopi-periode, ntfy og juridisk gennemgang. Søg efter `todo` i filerne.
- [x] Kontakt-e-mail er angivet (rasmusgregers@gmail.com). Overvej en dedikeret adresse, før appen får mange brugere, da adressen er offentlig.
- [ ] Indgå/acceptér databehandleraftaler hos Supabase og Netlify (se `databehandlere.md`).
- [x] Supabase-region bekræftet: EU (Irland) og skrevet i politikken.
- [ ] Slå begrænsning af anonyme konti (CAPTCHA/rate limits) til i Supabase.
- [ ] Bestem, om besked om forslag (ntfy) bruges. Slet ellers punktet i politikken.
- [ ] Lad en jurist gennemgå politik og vilkår (især vilkårenes pkt. 8).
- [ ] Aftal procedurerne i `procedurer.md` (hvem svarer, hvor ofte ryddes der op).
- [ ] Sæt en påmindelse i kalenderen om årlig oprydning og gennemgang.

## Hvad appen understøtter af rettigheder
| Rettighed | Sådan i appen |
|---|---|
| Indsigt og dataportabilitet | Indstillinger → *Privatliv og mine data* → *Hent mine data* (JSON) |
| Berigtigelse | Indstillinger → *Mig* (egen), *Redigér* (voksne for børn) |
| Sletning | *Forlad familien og slet mine data* (alle undtagen ejeren), ejeren: *Slet familien* |
| Tilbagekald af samtykke | Fjern fødselsdato; forlad familien |
| Skjulte oplysninger | Reservationer er skjult for modtageren; fødselsdatoer kan kun hentes af voksne |
