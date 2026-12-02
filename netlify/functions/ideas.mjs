// POST /api/ideas  { family_id, age, gender, lang, titles: [...], exclude: [...] }   (Authorization: Bearer <Supabase-token>)
//
// Gaveidéer med AI. Funktionen
//   1) kontrollerer, at kalderen er logget ind,
//   2) reserverer en runde i databasen MED KALDERENS EGEN ADGANG (databasen kontrollerer, at kalderen er voksen i
//      familien, at ejeren har slået idéer til, og at månedens 10 runder ikke er brugt),
//   3) sender kun aldersgruppe, evt. køn og ønsketitler (renset for links m.m.) til Anthropic. Ingen navne, intet familienavn,
//      ingen links, ingen fødselsdato. Er person_id med, hentes de voksnes tidligere svar på forslag ("har allerede" /
//      "ikke relevant" + grund) fra databasen og sendes med, så forslagene bliver bedre,
//   4) giver runden tilbage, hvis AI-kaldet fejler, og returnerer { ideas, left }.
// Hemmelig nøgle: ANTHROPIC_API_KEY (sættes i Netlify, aldrig i koden). Valgfrit: ANTHROPIC_MODEL.
// Intet gemmes: hverken titler eller svar.

import { validateInput, SYSTEM, buildUserMessage, parseIdeas, cleanMemory } from "../lib/ideas-core.mjs";

export const config = { path: "/api/ideas" };

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

const hits = new Map();
function limited(uid) {
  const now = Date.now();
  const arr = (hits.get(uid) || []).filter((t) => now - t < 3_600_000);
  arr.push(now);
  hits.set(uid, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 20;
}

export default async (req) => {
  const SUPABASE_URL = process.env.SUPABASE_URL || "https://habxcawuvczgepbumzhy.supabase.co";
  const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_VxrNXj3gzyAglI-6_Mzf6w_N6BGmc5n";
  const API_KEY = process.env.ANTHROPIC_API_KEY || "";
  const API_URL = (process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(/\/+$/, "") + "/v1/messages";
  const MODEL = process.env.ANTHROPIC_MODEL || "claude-haiku-5-5";

  if (req.method !== "POST") return json({ error: "Kun POST" }, 405);
  const m = (req.headers.get("authorization") || "").match(/^Bearer\s+(.+)$/i);
  if (!m) return json({ error: "Ikke logget ind" }, 401);
  const token = m[1];
  const sb = { apikey: SUPABASE_KEY, authorization: `Bearer ${token}`, "content-type": "application/json" };

  let uid;
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}` } });
    if (!r.ok) return json({ error: "Ikke logget ind" }, 401);
    uid = ((await r.json().catch(() => null)) || {}).id;
  } catch { return json({ error: "Kunne ikke kontrollere login" }, 502); }
  if (!uid) return json({ error: "Ikke logget ind" }, 401);
  if (limited(uid)) return json({ error: "For mange forespørgsler" }, 429);

  if (!API_KEY) return json({ error: "Gaveidéer er ikke sat op endnu", code: "not_configured" }, 503);

  let body; try { body = await req.json(); } catch { body = null; }
  const v = validateInput(body);
  if (v.error) return json({ error: v.error }, 400);

  // 2) Reservér en runde (databasen afviser, hvis kalderen ikke må, eller grænsen er nået)
  let round;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/reserve_idea_round`, { method: "POST", headers: sb, body: JSON.stringify({ p_family_id: v.family_id }) });
    const d = await r.json().catch(() => null);
    if (!r.ok) {
      const msg = (d && d.message) || "Ikke tilladt";
      return json({ error: msg, code: (d && d.code) === "53400" ? "limit" : "denied" }, (d && d.code) === "53400" ? 429 : 403);
    }
    round = d;
  } catch { return json({ error: "Kunne ikke kontakte databasen" }, 502); }

  const refund = () => fetch(`${SUPABASE_URL}/rest/v1/rpc/refund_idea_round`, { method: "POST", headers: sb, body: JSON.stringify({ p_id: round.id }) }).catch(() => {});

  // Hukommelse: hvad de voksne tidligere har sagt om forslag til denne person (hentes med brugerens egen adgang;
  // mangler tabellen eller svarer den ikke, springes det blot over)
  let memory = [];
  if (v.person_id) {
    try {
      const r = await fetch(`${SUPABASE_URL}/rest/v1/idea_feedback?person_id=eq.${v.person_id}&select=title,verdict,reason_code,reason_text&order=created_at.desc&limit=25`,
        { headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}`, accept: "application/json" } });
      if (r.ok) memory = cleanMemory(await r.json());
    } catch {}
  }
  const known = [...v.titles, ...v.exclude, ...memory.map((m) => m.title)];

  // 3) Spørg AI'en (maks. 20 sek.)
  let ideas = [];
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20_000);
    const r = await fetch(API_URL, {
      method: "POST",
      signal: ctl.signal,
      headers: { "x-api-key": API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 900, system: SYSTEM, messages: [{ role: "user", content: buildUserMessage({ ...v, memory }) }] }),
    });
    clearTimeout(timer);
    if (!r.ok) throw new Error("ai " + r.status);
    const d = await r.json();
    const text = (d.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
    ideas = parseIdeas(text, known);
  } catch {
    await refund();
    return json({ error: "Idéerne kunne ikke hentes lige nu. Prøv igen.", code: "ai_failed" }, 502);
  }
  if (!ideas.length) { await refund(); return json({ error: "Idéerne kunne ikke hentes lige nu. Prøv igen.", code: "ai_failed" }, 502); }
  return json({ ideas, left: round.left });
};
