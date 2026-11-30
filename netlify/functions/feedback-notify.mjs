// POST /api/feedback-notify   { "id": "<forslagets id>" }   (Authorization: Bearer <Supabase-token>)
//
// Giver besked til ejeren af appen, når en bruger har sendt et forslag til forbedringer.
// Forslaget ligger allerede i databasen (indsat af brugeren selv). Funktionen
//   1) kontrollerer, at kalderen er logget ind,
//   2) henter forslaget med KALDERENS egen adgang (så man kun kan udløse beskeder om sine egne forslag),
//   3) sender en kort besked til FEEDBACK_NOTIFY_URL (fx et ntfy.sh-emne, der sender push til telefonen).
// Er FEEDBACK_NOTIFY_URL ikke sat, sker der ikke noget (forslaget kan stadig læses på support-siden).
// Ingen hemmelige nøgler er nødvendige.

export const config = { path: "/api/feedback-notify" };

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

const hits = new Map();     // begrænsning pr. bruger
const notified = new Set(); // hvert forslag giver kun én besked (bedste forsøg pr. instans)

function limited(uid) {
  const now = Date.now();
  const arr = (hits.get(uid) || []).filter((t) => now - t < 3_600_000);
  arr.push(now);
  hits.set(uid, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 10;
}

export default async (req) => {
  // Offentlige værdier (samme som i appens config.js). Læses ved hvert kald, så de kan overskrives i Netlify.
  const SUPABASE_URL = process.env.SUPABASE_URL || "https://habxcawuvczgepbumzhy.supabase.co";
  const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_VxrNXj3gzyAglI-6_Mzf6w_N6BGmc5n";
  const NOTIFY_URL = process.env.FEEDBACK_NOTIFY_URL || "";

  if (req.method !== "POST") return json({ error: "Kun POST" }, 405);
  const m = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!m) return json({ error: "Ikke logget ind" }, 401);
  const token = m[1];

  let uid;
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}` } });
    if (!r.ok) return json({ error: "Ikke logget ind" }, 401);
    uid = ((await r.json().catch(() => null)) || {}).id;
  } catch { return json({ error: "Kunne ikke kontrollere login" }, 502); }
  if (!uid) return json({ error: "Ikke logget ind" }, 401);
  if (limited(uid)) return json({ error: "For mange forespørgsler" }, 429);

  let id = "";
  try { id = String((await req.json()).id || ""); } catch {}
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return json({ error: "Ugyldigt id" }, 400);

  // Hent forslaget som brugeren selv (databasens regler sikrer, at kun egne forslag kan ses)
  let row;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/feedback?id=eq.${id}&select=message,created_at,families(name)`, {
      headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}`, accept: "application/json" },
    });
    if (!r.ok) return json({ error: "Forslaget kunne ikke hentes" }, 404);
    row = (await r.json())[0];
  } catch { return json({ error: "Forslaget kunne ikke hentes" }, 502); }
  if (!row) return json({ error: "Forslaget findes ikke" }, 404);

  if (!NOTIFY_URL || !/^https?:\/\//i.test(NOTIFY_URL)) return new Response(null, { status: 204 });
  if (notified.has(id)) return new Response(null, { status: 204 });
  notified.add(id);
  if (notified.size > 1000) notified.clear();

  const fam = row.families && row.families.name ? `${row.families.name}: ` : "";
  try {
    const r = await fetch(NOTIFY_URL, {
      method: "POST",
      headers: { "content-type": "text/plain; charset=utf-8", Title: "Nyt forslag i Voeu", Tags: "bulb" },
      body: `${fam}${String(row.message)}`.slice(0, 500),
    });
    if (!r.ok) return json({ error: "Beskeden kunne ikke sendes" }, 502);
  } catch { return json({ error: "Beskeden kunne ikke sendes" }, 502); }
  return new Response(null, { status: 204 });
};
