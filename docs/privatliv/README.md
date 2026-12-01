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
- [x] Navn, kontakt-e-mail og region er udfyldt (ingen postadresse). Der er ikke flere markerede felter i teksten. Det, der stadig mangler, står i tjeklisten her (juridisk gennemgang, databehandleraftaler, backups).
- [x] Kontakt-e-mail er angivet (rasmusgregers@gmail.com). Overvej en dedikeret adresse, før appen får mange brugere, da adressen er offentlig.
- [ ] Indgå/acceptér databehandleraftaler hos Supabase og Netlify (se `databehandlere.md`).
- [ ] **Gaveidéer med AI (Anthropic):** Indgå/acceptér databehandleraftale hos Anthropic og tjek deres opbevaring af API-data, før funktionen bruges med andre familiers data. Funktionen er slået fra som standard og sender kun aldersgruppe, evt. køn og ønsketitler (renset for links), ingen navne. Retsgrundlaget (legitim interesse) og børns ønsketitler bør indgå i den juridiske gennemgang.
- [x] Supabase-region bekræftet: EU (Irland) og skrevet i politikken.
- [ ] Slå begrænsning af anonyme konti (CAPTCHA/rate limits) til i Supabase.
- [ ] **Backups:** Det gratis Supabase-abonnement tager ikke automatiske sikkerhedskopier. Opgradér til Pro (daglige backups), eller tag manuelle backups, før der kommer rigtige data fra andre familier.
- [ ] Bestem, om besked om forslag (ntfy) bruges. Punktet i politikken er formuleret betinget ("hvis besked er slået til") og kan stå, uanset om det bruges.
- [ ] **Juridisk gennemgang af politik og vilkår (især vilkårenes pkt. 8 og afsnit 7 om overførsel til USA) FØR appen deles med andre familier.** Der står ingen markør i selve teksten (rene sider); påmindelsen findes kun her og i `CLAUDE.md`.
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
