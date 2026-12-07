# Fortegnelse over behandlingsaktiviteter (GDPR art. 30)

Sidst opdateret: 30. november 2026 · Ansvarlig: Rasmus Lindblad Sørensen (privatperson) · Kontakt: rasmusgregers@gmail.com

## 1. Drift af ønskelister (kerneservicen)
| | |
|---|---|
| **Formål** | At lade familier lave og dele ønskelister, reservere gaver uden at spolere overraskelser, og tælle ned til anledninger |
| **Registrerede** | Familiens ejer og voksne, børn (oplysninger lagt ind af voksne), gæster (fx bedsteforældre) |
| **Kategorier af oplysninger** | Anonymt enheds-id; familiens navn; personers navne og rolle; valgfri fødselsdato; ønsker (titel, link, billede-link, pris, note, favorit); reservationer (hvem, status, tidspunkt); anledninger (navn, dato) |
| **Følsomme oplysninger (art. 9)** | Ikke tilsigtet. Brugere opfordres til ikke at skrive sådanne oplysninger i noter |
| **Retsgrundlag** | Art. 6, stk. 1, litra b (levering af tjenesten). Fødselsdato: litra a (samtykke) |
| **Modtagere** | Supabase, Inc. (database/login), Netlify, Inc. (hosting). Brugere inden for samme familie ser hinanden efter rollereglerne |
| **Overførsel til tredjeland** | Leverandørerne er amerikanske; SCC/EU-US DPF (se databehandlere.md) |
| **Opbevaring** | Så længe familien findes; fjernes ved sletning af person/familie. Reservationer anonymiseres, når den reserverende forlader familien |
| **Sikkerhed** | HTTPS; adgangsregler i databasen (Row Level Security) pr. person og rolle; invitationslinks gemmes kun som hash; ingen adgangskoder; minimal dataindsamling; automatiske tests af adgangsreglerne |

## 2. Support og sikkerhedslog
| | |
|---|---|
| **Formål** | At hjælpe personer, der har mistet adgang, og at kunne dokumentere supportens handlinger |
| **Registrerede** | Personer, support har søgt efter eller lavet nyt login-link til |
| **Oplysninger** | Tidspunkt, handling, søgeord/familie/person-id, super admins enheds-id |
| **Retsgrundlag** | Art. 6, stk. 1, litra f (legitim interesse i sikkerhed og ansvarlighed) |
| **Opbevaring** | 12 måneder, derefter slettes (se procedurer.md) |

## 3. Forslag til forbedringer
| | |
|---|---|
| **Formål** | At indsamle idéer til at forbedre tjenesten og kunne spørge ind |
| **Oplysninger** | Fritekst, dato, familie, afsenders navn (via enheden), status |
| **Retsgrundlag** | Art. 6, stk. 1, litra a (samtykke; brugeren sender selv) |
| **Modtagere** | Supabase; evt. ntfy.sh (kun tekst og familiens navn, hvis besked er slået til) |
| **Opbevaring** | Slettes senest 12 måneder efter behandling; slettes straks, hvis afsenderen forlader familien |

## 3b. Gaveidéer med AI (valgfri)
| | |
|---|---|
| **Formål** | Foreslå gaver ud fra en listes ønsker og personens alder |
| **Oplysninger** | Aldersgruppe, evt. køn, ønsketitler (ingen navne/links/fødselsdato). Tæller over brugte runder (familie + tidspunkt). Voksnes svar på forslag pr. person (titel, har allerede/ikke relevant, fast grund, evt. kort tekst ≤ 60 tegn; højst 60 pr. person), sendes med til AI'en |
| **Retsgrundlag** | Art. 6, stk. 1, litra f (legitim interesse). Slået fra som standard; ejeren slår til |
| **Modtagere** | Anthropic (databehandler, USA); Netlify (funktionen), Supabase (tæller) |
| **Opbevaring** | Forslag gemmes ikke af Voeu. Tæller og svar slettes af voksne eller sammen med personen/familien |

## 3c. Flere enheder
| | |
|---|---|
| **Formål** | Lade en person bruge Voeu på flere enheder (telefon, tablet, computer, app på hjemmeskærm) uden adgangskode |
| **Oplysninger** | Enhedens anonyme id knyttet til personens identitet, grov betegnelse (≤ 40 tegn, fx "iPhone · Safari"), tidspunkt. Engangskoder (kun hash, 10 min). Mislykkede kodeforsøg (slettes efter 1 time) |
| **Retsgrundlag** | Art. 6, stk. 1, litra b |
| **Modtagere** | Supabase |
| **Opbevaring** | Indtil enheden fjernes/logges ud, eller personen/familien slettes (identiteten forsvinder fra people) |

## 4. Tekniske logfiler hos leverandører
| | |
|---|---|
| **Formål** | Drift, fejlfinding, sikkerhed |
| **Oplysninger** | IP-adresse, tidspunkt, forespørgselstype |
| **Retsgrundlag** | Art. 6, stk. 1, litra f |
| **Opbevaring** | Efter leverandørernes regler (se databehandlere.md) |

## 5. Hentning af produktoplysninger (serverfunktion)
Når en voksen indsætter et produktlink, henter Netlify-funktionen siden for at finde titel, billede og pris. Funktionen gemmer ikke brugerens oplysninger hos butikken og sender kun et neutralt klientnavn. Funktionen kontrollerer, at kalderen er logget ind, og afviser interne adresser.
