// GET /api/meta?url=...   (Authorization: Bearer <Supabase-adgangstoken>)
// Henter titel, billede og pris fra et produktlink. Kun for brugere, der er logget ind
// (også anonyme enheder). Selve hentningen er låst ned i ../lib/meta-core.mjs.
import { safeGet, parseMeta, buildNote, BlockedError } from "../lib/meta-core.mjs";

export const config = { path: "/api/meta" };

// Offentlige værdier (samme som i appens config.js). Kan overskrives med miljøvariabler.
const SUPABASE_URL = process.env.SUPABASE_URL || "https://habxcawuvczgepbumzhy.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_VxrNXj3gzyAglI-6_Mzf6w_N6BGmc5n";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

// Enkel begrænsning pr. bruger (pr. kørende instans; bedste forsøg)
const hits = new Map();
function limited(uid) {
  const now = Date.now();
  const arr = (hits.get(uid) || []).filter((t) => now - t < 60_000);
  arr.push(now);
  hits.set(uid, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 20;
}

async function whoIs(token) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const u = await res.json().catch(() => null);
  return u && u.id ? u.id : null;
}

export default async (req) => {
  if (req.method !== "GET") return json({ error: "Kun GET" }, 405);
  const m = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!m) return json({ error: "Ikke logget ind" }, 401);
  let uid;
  try { uid = await whoIs(m[1]); } catch { return json({ error: "Kunne ikke kontrollere login" }, 502); }
  if (!uid) return json({ error: "Ikke logget ind" }, 401);
  if (limited(uid)) return json({ error: "For mange forespørgsler. Prøv igen om lidt." }, 429);

  const target = new URL(req.url).searchParams.get("url") || "";
  try {
    const { finalUrl, html } = await safeGet(target);
    return json(parseMeta(html, finalUrl, target)); // target: linket som brugeren indsatte (med valgt farve/størrelse)
  } catch (e) {
    if (e instanceof BlockedError) return json({ error: "Det link kan ikke bruges" }, 400);
    // Siden kunne ikke læses: brugeren skriver selv, men farve/størrelse kan stadig stå i selve linket
    return json({ title: "", image: "", price: "", note: buildNote("", target) });
  }
};
