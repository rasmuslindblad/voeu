# Screening: kræver Voeu en konsekvensanalyse (DPIA)?

Sidst vurderet: 30. november 2026 · Ansvarlig: Rasmus Lindblad Sørensen

> Udkast til egen vurdering. Lad en jurist bekræfte, især hvis tjenesten vokser.

## Beskrivelse
Voeu behandler navne, valgfri fødselsdato og ønskelister for familier, herunder børn (oplysninger lagt ind af voksne). Der er ingen reklame, profilering, overvågning eller følsomme oplysninger.

## Vurdering ud fra typiske kriterier
| Kriterium | Vurdering |
|---|---|
| Omfattende behandling af særlige kategorier (art. 9) | Nej. Ikke tilsigtet; brugere opfordres til ikke at skrive sådanne oplysninger |
| Systematisk, omfattende overvågning eller profilering | Nej |
| Automatiske afgørelser med retsvirkning | Nej |
| Sårbare registrerede (børn) | **Ja, i begrænset omfang.** Kun navn, evt. fødselsdato og ønsker. Børnene bruger ikke appen. Voksne styrer. Data vises kun til familien og gæster med link |
| Omfattende behandling (stor skala) | Nej, p.t. nogle få familier |
| Nye teknologier / kobling af datasæt | Nej |
| Hindrer personer i at udøve rettigheder | Nej. Selvbetjening til indsigt og sletning |

## Konklusion
En fuld DPIA vurderes **ikke at være påkrævet** på nuværende tidspunkt, fordi behandlingen er begrænset, lavrisiko og uden følsomme data eller overvågning. Børns oplysninger er dog en skærpende faktor, og de nævnte tiltag mod risiko er derfor på plads.

## Risici og tiltag
| Risiko | Tiltag |
|---|---|
| Uvedkommende får adgang til en families lister | Personlige engangslinks (gemmes kun som hash); gæstelinks kan skiftes/slettes; adgangsregler i databasen; gæster ser kun nødvendige personer/anledninger; automatiske tests |
| Spoilere (modtageren ser, hvad der er købt) | Reservationer skjules i databasen for modtageren |
| Misbrug af support-adgang | Ét super admin-id; alt logges; procedure for brug |
| Lækkede links | Slet/skift links; nyt link flytter adgang; procedure for brud |
| Børns fødselsdatoer | Kan kun hentes af voksne i familien |
| Uønsket hentning af interne adresser via link-funktionen | Beskyttelse mod SSRF (kun offentlige adresser, port 80/443, begrænset størrelse/tid), kræver login, begrænset antal kald |
| Persondata i butikkers billeder (IP-adresse) | Oplyst i privatlivspolitikken (billeder indlæses fra butikkens server) |

## Revurdér ved
- Mange flere brugere (stor skala), eller offentlig åbning af tjenesten
- Nye funktioner: iPhone-app med push, analyse, annoncer, deling uden for familien, indsamling af nye typer data
- Nye leverandører eller ændret placering af data
