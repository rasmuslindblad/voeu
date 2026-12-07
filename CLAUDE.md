# Projektregler (Voeu)

## Påmindelse FØR appen går live eller deles med andre familier
Ejeren har bedt om at blive mindet om dette. **Tag det op uopfordret**, så snart samtalen handler om at dele appen med andre familier, åbne den for flere brugere, offentliggøre den, lægge den i App Store eller på anden måde "gå live":

1. **Juridisk gennemgang** af privatlivspolitikken (`public/privatliv.html`) og vilkårene (`public/vilkaar.html`), især vilkårenes punkt 8 (ansvar) og privatlivspolitikkens afsnit 7 (overførsel til USA). Dokumenterne er et udkast og ikke juridisk rådgivning. Der står ingen markør i selve teksten (ejeren har bedt om rene sider), så påmindelsen findes kun her og i `docs/privatliv/README.md`.
2. **Backups:** Supabase Free tager ikke automatiske sikkerhedskopier. Opgradér til Pro eller tag manuelle backups, før der er rigtige data fra andre.
3. Resten af tjeklisten i `docs/privatliv/README.md` (databehandleraftaler, CAPTCHA på anonyme konti, beslutning om ntfy m.m.).

Gå ikke videre med at hjælpe med en offentlig lancering uden at have nævnt punkt 1 og 2 først.

## Øvrigt
- Vis aldrig hemmelige nøgler (service_role, access tokens) i chat eller kode. Kun den offentlige (publishable) nøgle må ligge i `public/config.js`.
- Kør testene før push: `supabase/test/run-tests.sh`, `test/run-e2e.sh`, `node test/meta.test.mjs`, `node test/notify.test.mjs`, `node test/ideas.test.mjs`, `node test/i18n.test.mjs` (se README).
- SQL-ændringer til Supabase kommer som nye, nummererede filer i `supabase/` (ejeren kører dem selv i SQL Editor). Ejeren kan ikke altid åbne filerne, så skriv SQL'en ud i chatten, så den kan kopieres.
- Nye SQL-funktioner og -regler skal bruge `public.app_uid()` (identiteten bag enheden), aldrig `auth.uid()` direkte (se `supabase/010_multi_device.sql`).
