// Tester funktionen, der giver besked om nye forslag. Kør:  node test/notify.test.mjs
import http from "node:http";

let pass = 0, fail = 0;
const ok = (label, cond, extra = "") => { cond ? pass++ : fail++; console.log((cond ? "PASS  " : "FAIL  ") + label + (cond ? "" : "   <- " + extra)); };

const A = "11111111-1111-4111-8111-111111111111"; // Marias forslag
const B = "22222222-2222-4222-8222-222222222222"; // Andres forslag
const rows = { [A]: { token: "tok-maria", message: "Mørk tilstand, tak", created_at: "2026-11-30", families: { name: "Familien Hansen" } },
               [B]: { token: "tok-andre", message: "Hemmeligt", created_at: "2026-11-30", families: null } };
const sent = [];
const serve = (h) => new Promise((res) => { const s = http.createServer(h).listen(0, "127.0.0.1", () => res(s)); });

// Falsk Supabase: login og forslag (databasens regel: man ser kun sine egne)
const supa = await serve((req, res) => {
  const t = (req.headers.authorization || "").replace(/^Bearer /, "");
  const u = new URL(req.url, "http://x");
  const json = (code, o) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (u.pathname === "/auth/v1/user") return t.startsWith("tok-") ? json(200, { id: "user-" + t }) : json(401, {});
  if (u.pathname === "/rest/v1/feedback") {
    const id = (u.searchParams.get("id") || "").replace("eq.", "");
    const r = rows[id];
    return json(200, r && r.token === t ? [{ message: r.message, created_at: r.created_at, families: r.families }] : []);
  }
  json(404, {});
});
// Falsk besked-modtager (som ntfy.sh)
const ntfy = await serve((req, res) => {
  const chunks = []; req.on("data", (c) => chunks.push(c)); req.on("end", () => { sent.push({ headers: req.headers, body: Buffer.concat(chunks).toString() }); res.writeHead(200); res.end("{}"); });
});

process.env.SUPABASE_URL = `http://127.0.0.1:${supa.address().port}`;
process.env.SUPABASE_PUBLISHABLE_KEY = "test";
const { default: handler } = await import("../netlify/functions/feedback-notify.mjs");
const call = (token, body, method = "POST") =>
  handler(new Request("http://x/api/feedback-notify", { method, headers: { ...(token ? { authorization: "Bearer " + token } : {}), "content-type": "application/json" }, body: method === "POST" ? JSON.stringify(body) : undefined }));

/* Uden modtager sat: ingen besked, men heller ingen fejl */
delete process.env.FEEDBACK_NOTIFY_URL;
let r = await call("tok-maria", { id: A });
ok("uden FEEDBACK_NOTIFY_URL gøres intet (204)", r.status === 204 && sent.length === 0, String(r.status));

process.env.FEEDBACK_NOTIFY_URL = `http://127.0.0.1:${ntfy.address().port}/voeu-hemmeligt-emne`;

/* Login og validering */
ok("kun POST (405)", (await call("tok-maria", {}, "GET")).status === 405);
ok("uden login afvises (401)", (await call(null, { id: A })).status === 401);
ok("forkert token afvises (401)", (await call("forkert", { id: A })).status === 401);
ok("ugyldigt id afvises (400)", (await call("tok-maria", { id: "ikke-et-uuid" })).status === 400);
ok("manglende id afvises (400)", (await call("tok-maria", {})).status === 400);
ok("SQL-lignende id afvises (400)", (await call("tok-maria", { id: A + "&select=*" })).status === 400);

/* Kun egne forslag */
r = await call("tok-maria", { id: B });
ok("kan ikke udløse besked om andres forslag (404)", r.status === 404 && sent.length === 0, String(r.status));
r = await call("tok-maria", { id: "33333333-3333-4333-8333-333333333333" });
ok("forslag der ikke findes giver 404", r.status === 404);

/* Besked sendes */
r = await call("tok-maria", { id: A });
ok("besked sendt (204)", r.status === 204 && sent.length === 1, String(r.status));
ok("beskeden indeholder familie og forslag", sent[0] && sent[0].body === "Familien Hansen: Mørk tilstand, tak", sent[0] && sent[0].body);
ok("beskeden har titel og ikon", sent[0] && sent[0].headers.title === "Nyt forslag i Voeu" && sent[0].headers.tags === "bulb");
r = await call("tok-maria", { id: A });
ok("samme forslag giver kun én besked", r.status === 204 && sent.length === 1, String(sent.length));

/* Begrænsning */
rows["44444444-4444-4444-8444-444444444444"] = { token: "tok-spam", message: "spam", created_at: "x", families: null };
let last;
for (let i = 0; i < 12; i++) last = await call("tok-spam", { id: "44444444-4444-4444-8444-444444444444" });
ok("for mange forespørgsler begrænses (429)", last.status === 429, String(last.status));

/* Modtager er nede */
process.env.FEEDBACK_NOTIFY_URL = "http://127.0.0.1:1/nede";
rows["55555555-5555-4555-8555-555555555555"] = { token: "tok-nede", message: "x", created_at: "x", families: null };
r = await call("tok-nede", { id: "55555555-5555-4555-8555-555555555555" });
ok("modtager der er nede giver 502 (men ingen nedbrud)", r.status === 502, String(r.status));
process.env.FEEDBACK_NOTIFY_URL = "ikke-en-adresse";
rows["66666666-6666-4666-8666-666666666666"] = { token: "tok-ugyldig", message: "x", created_at: "x", families: null };
r = await call("tok-ugyldig", { id: "66666666-6666-4666-8666-666666666666" });
ok("ugyldig modtager-adresse ignoreres (204)", r.status === 204);

supa.close(); ntfy.close();
console.log(`\n${pass} bestået, ${fail} fejlet`);
process.exit(fail ? 1 : 0);
