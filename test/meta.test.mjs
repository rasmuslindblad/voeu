// Tests af "hent info fra link": sikkerhed (SSRF), hentning og aflæsning.
// Kør:  node test/meta.test.mjs
import http from "node:http";
import zlib from "node:zlib";
import { isPrivateIp, vet, safeGet, parseMeta, cleanTitle, buildNote, BlockedError } from "../netlify/lib/meta-core.mjs";

let pass = 0, fail = 0;
const ok = (label, cond, extra = "") => { cond ? pass++ : fail++; console.log((cond ? "PASS  " : "FAIL  ") + label + (cond ? "" : "   <- " + extra)); };
const blocks = async (label, url, opts) => {
  try { await vet(url, opts); ok(label, false, "blev ikke afvist"); }
  catch (e) { ok(label, e instanceof BlockedError, String(e)); }
};

/* ---------- IP-regler ---------- */
const priv = ["127.0.0.1", "10.0.0.1", "172.16.5.5", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
  "::1", "::", "fc00::1", "fd12:3456::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:7f00:1", "ff02::1", "ikke-en-ip"];
const pub = ["8.8.8.8", "93.184.216.34", "172.32.0.1", "172.15.255.255", "100.63.255.255", "2606:4700:4700::1111", "::ffff:8.8.8.8"];
for (const ip of priv) ok(`privat: ${ip}`, isPrivateIp(ip) === true);
for (const ip of pub) ok(`offentlig: ${ip}`, isPrivateIp(ip) === false);

/* ---------- Afvisning før der åbnes forbindelse ---------- */
await blocks("localhost afvises", "http://localhost/");
await blocks("127.0.0.1 afvises", "http://127.0.0.1/");
await blocks("10.x afvises", "http://10.1.2.3/");
await blocks("cloud-metadata afvises", "http://169.254.169.254/latest/meta-data/");
await blocks("IPv6 loopback afvises", "http://[::1]/");
await blocks("ftp afvises", "ftp://example.com/");
await blocks("file afvises", "file:///etc/passwd");
await blocks("port 22 afvises", "http://example.com:22/", { resolve: async () => ["93.184.216.34"] });
await blocks("brugernavn i link afvises", "http://user:pw@example.com/", { resolve: async () => ["93.184.216.34"] });
await blocks(".internal afvises", "http://db.internal/");
await blocks("navn der peger på privat IP afvises", "http://evil.example/", { resolve: async () => ["10.0.0.5"] });
await blocks("navn med både offentlig og privat IP afvises", "http://mix.example/", { resolve: async () => ["93.184.216.34", "127.0.0.1"] });
await blocks("ugyldig adresse afvises", "ikke et link");
try { const v = await vet("https://shop.example/produkt", { resolve: async () => ["93.184.216.34"] }); ok("offentlig adresse tillades", v.ip === "93.184.216.34" && v.port === 443); }
catch (e) { ok("offentlig adresse tillades", false, String(e)); }

/* ---------- Hentning mod lokale testservere ---------- */
const page = (body) => `<!doctype html><html><head><title>Titel A</title><meta property="og:title" content="Fin vare &amp; co"><meta property="og:image" content="/img.png">
<script type="application/ld+json">${JSON.stringify({ "@type": "Product", offers: { price: "1.299,95", priceCurrency: "DKK" } })}</script></head><body>${body}</body></html>`;
const servers = [];
const serve = (handler) => new Promise((res) => { const s = http.createServer(handler).listen(0, "127.0.0.1", () => { servers.push(s); res(s.address().port); }); });
const portStore = await serve((req, res) => {
  if (req.url === "/gzip") { res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }); return res.end(zlib.gzipSync(page("gzip"))); }
  if (req.url === "/stor") { res.writeHead(200, { "content-type": "text/html" }); res.write(page("")); for (let i = 0; i < 80; i++) res.write("x".repeat(100000)); return res.end(); }
  if (req.url === "/json") { res.writeHead(200, { "content-type": "application/json" }); return res.end("{}"); }
  if (req.url === "/404") { res.writeHead(404, { "content-type": "text/html" }); return res.end("nej"); }
  if (req.url === "/hang") return; // svarer aldrig
  if (req.url === "/til-privat") { res.writeHead(302, { location: "http://intern.example:" + portStore + "/" }); return res.end(); }
  if (req.url === "/loop") { res.writeHead(302, { location: "/loop" }); return res.end(); }
  if (req.url === "/flyt") { res.writeHead(301, { location: "/endelig" }); return res.end(); }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "x-host": req.headers.host }); res.end(page("ok"));
});
// "butik.test" findes ikke i DNS: opslaget gives til testen, og forbindelsen låses til 127.0.0.1
const resolve = async (h) => (h === "intern.example" ? ["10.0.0.9"] : ["127.0.0.1"]);
const lo = { resolve, isPrivate: (ip) => ip === "10.0.0.9", ports: [String(portStore)], timeoutMs: 600, maxBytes: 300_000 };
const url = (p) => `http://butik.test:${portStore}${p}`;

try {
  const r = await safeGet(url("/"), lo);
  ok("henter side via låst IP (DNS-rebinding-sikring)", r.html.includes("<title>Titel A</title>"));
  const meta = parseMeta(r.html, r.finalUrl);
  ok("læser titel (med &amp; afkodet)", meta.title === "Fin vare & co", meta.title);
  ok("billede gøres til fuld adresse", meta.image === `http://butik.test:${portStore}/img.png`, meta.image);
  ok("læser pris fra søgemaskin-data, afrundet til hele kr.", meta.price === "1300", meta.price);
} catch (e) { ok("henter side via låst IP", false, String(e)); }

try { const r = await safeGet(url("/gzip"), lo); ok("pakket (gzip) side læses", r.html.includes("gzip")); } catch (e) { ok("pakket (gzip) side læses", false, String(e)); }
try { const r = await safeGet(url("/flyt"), lo); ok("almindelig omdirigering følges", r.finalUrl.endsWith("/endelig"), r.finalUrl); } catch (e) { ok("almindelig omdirigering følges", false, String(e)); }

try { await safeGet(url("/til-privat"), lo); ok("omdirigering til intern adresse afvises", false, "blev fulgt"); }
catch (e) { ok("omdirigering til intern adresse afvises", e instanceof BlockedError, String(e)); }
try { await safeGet(url("/loop"), lo); ok("omdirigeringsløkke stoppes", false); }
catch (e) { ok("omdirigeringsløkke stoppes", e instanceof BlockedError && /omdirigeringer/.test(e.message), String(e)); }

try { const t0 = Date.now(); await safeGet(url("/hang"), lo); ok("side der hænger afbrydes", false); }
catch (e) { ok("side der hænger afbrydes (timeout)", /Timeout/.test(e.message), String(e)); }

try { const r = await safeGet(url("/stor"), { ...lo, maxBytes: 200_000 }); ok("meget stor side afkortes (maks. størrelse)", r.html.length <= 200_000 && r.html.includes("<title>"), String(r.html.length)); }
catch (e) { ok("meget stor side afkortes", false, String(e)); }
try { await safeGet(url("/json"), lo); ok("ikke-HTML afvises", false); } catch (e) { ok("ikke-HTML afvises", /webside/.test(e.message), String(e)); }
try { await safeGet(url("/404"), lo); ok("fejlsvar giver fejl", false); } catch (e) { ok("fejlsvar (404) giver fejl", /404/.test(e.message), String(e)); }
try { await safeGet(`http://127.0.0.1:${portStore}/`, { ports: [String(portStore)] }); ok("rigtig standardkontrol afviser lokal server", false); }
catch (e) { ok("rigtig standardkontrol afviser lokal server (uden testlempelser)", e instanceof BlockedError, String(e)); }

/* ---------- Pris-aflæsning ---------- */
const P = (h) => parseMeta(h, "https://x.dk/").price;
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
ok("pris: meta-felt", P('<meta property="product:price:amount" content="119.95"><meta property="product:price:currency" content="DKK">') === "120");
ok("pris: euro ignoreres", P(ld({ offers: { price: "198.49", priceCurrency: "EUR" } })) === "");
ok("pris: @graph og tilbudsliste", P(ld({ "@graph": [{ offers: [{ lowPrice: 599, priceCurrency: "DKK" }] }] })) === "599");
ok("pris: itemprop", P('<span itemprop="price" content="249,95">x</span>') === "250");
ok("pris: ingen", P("<html></html>") === "");
ok("pris: uden valuta antages kr.", P(ld({ offers: { price: 199 } })) === "199");

/* ---------- Titel: alt efter "|" fjernes ---------- */
ok("titel: butiksnavn efter | fjernes", cleanTitle("ON 7\" Performance Shorts | On Running") === 'ON 7" Performance Shorts');
ok("titel: flere | – kun det første stykke beholdes", cleanTitle("Vare | Kategori | Butik") === "Vare");
ok("titel: ingen | – uændret", cleanTitle("Almindelig titel - Butik") === "Almindelig titel - Butik");
ok("titel: tom før | – hele teksten beholdes", cleanTitle("| Kun butiksnavn") === "| Kun butiksnavn");
ok("titel: ekstra mellemrum og linjeskift ryddes", cleanTitle("  Fin   vare \n | Butik ") === "Fin vare");
ok("titel: fuld bredde | (｜) håndteres", cleanTitle("Vare ｜ Butik") === "Vare");
ok("titel i parseMeta renses", parseMeta('<meta property="og:title" content="Sko &amp; co | Zalando">', "https://x.dk/").title === "Sko & co");

/* ---------- Farve og størrelse til noten ---------- */
const N = (u, html = "") => buildNote(html, u);
ok("note: Le Creuset (farve og størrelse i adressen)", N("https://www.lecreuset.dk/da_DK/p/sauterpande/CI0259.html?dwvar_CI0259_color=satinBlack&dwvar_CI0259_size=28cm-l3-6") === "Farve: Satin Black · Str.: 28cm-l3-6", N("https://www.lecreuset.dk/p/x.html?dwvar_CI0259_color=satinBlack&dwvar_CI0259_size=28cm-l3-6"));
ok("note: almindelige parametre (color=, size=)", N("https://x.dk/p?color=Navy&size=XL") === "Farve: Navy · Str.: XL");
ok("note: danske parametre (farve=, str=)", N("https://x.dk/p?farve=sort&str=42") === "Farve: Sort · Str.: 42");
ok("note: farve sidst i adressen (COS)", N("https://www.cos.com/en-dk/women/jeans/product/reprise-straight-leg-jeans-black-1298075007") === "Farve: Black");
ok("note: to farveord i træk (Zalando)", N("https://www.zalando.dk/lacoste-sport-tennis-caps-navy-blue-l0644e00b-k11.html") === "Farve: Navy Blue");
ok("note: ingen farve midt i et navn (Red Bull)", N("https://x.dk/red-bull-energy-drink-250ml") === "");
ok("note: variant-id uden farveord giver ingenting", N("https://x.dk/products/aya-ida-termokop?variant=50513693671770") === "");
ok("note: tal som farve-id ignoreres", N("https://x.dk/p?color=1234") === "");
ok("note: ingen oplysninger giver tom note", N("https://x.dk/produkt/lego-technic") === "");
ok("note: produktdata med én farve og størrelse", N("https://x.dk/p", ld({ "@type": "Product", color: "Beige", size: "M" })) === "Farve: Beige · Str.: M");
ok("note: produktdata med flere farver (varianttabel) ignoreres", N("https://x.dk/p", ld({ "@graph": [{ color: "Rød" }, { color: "Blå" }] })) === "");
ok("note: adressens valg vinder over produktdata", N("https://x.dk/p?color=Black", ld({ color: "Beige" })) === "Farve: Black");
ok("note: for lang værdi afvises", N("https://x.dk/p?color=" + "a".repeat(60)) === "");
ok("parseMeta returnerer note", parseMeta("<html></html>", "https://x.dk/", "https://x.dk/p?color=Navy").note === "Farve: Navy");

/* ---------- Funktionen (login, grænser) ---------- */
const authPort = await serve((req, res) => {
  const t = (req.headers.authorization || "").replace(/^Bearer /, "");
  if (t === "gyldig") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ id: "u-1" })); }
  if (t.startsWith("bruger-")) { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ id: t })); }
  res.writeHead(401); res.end("{}");
});
process.env.SUPABASE_URL = `http://127.0.0.1:${authPort}`;
process.env.SUPABASE_PUBLISHABLE_KEY = "test";
const { default: handler } = await import("../netlify/functions/meta.mjs");
const call = (token, target) => handler(new Request("http://x/api/meta?url=" + encodeURIComponent(target || ""), { headers: token ? { authorization: "Bearer " + token } : {} }));
ok("funktion: uden login afvises (401)", (await call(null, "https://example.com")).status === 401);
ok("funktion: forkert token afvises (401)", (await call("forkert", "https://example.com")).status === 401);
const r1 = await call("gyldig", "http://169.254.169.254/latest/meta-data/");
ok("funktion: intern adresse afvises (400)", r1.status === 400, String(r1.status));
const r2 = await call("gyldig", "http://127.0.0.1:" + portStore + "/");
ok("funktion: lokal server afvises (400)", r2.status === 400, String(r2.status));
ok("funktion: kun GET", (await handler(new Request("http://x/api/meta?url=x", { method: "POST", headers: { authorization: "Bearer gyldig" } }))).status === 405);
let last;
for (let i = 0; i < 22; i++) last = await call("bruger-ratelimit", "http://10.0.0.1/");
ok("funktion: for mange forespørgsler begrænses (429)", last.status === 429, String(last.status));
ok("funktion: anden bruger rammes ikke af begrænsningen", (await call("bruger-andre", "http://10.0.0.1/")).status === 400);

servers.forEach((s) => s.close());
console.log(`\n${pass} bestået, ${fail} fejlet`);
process.exit(fail ? 1 : 0);
