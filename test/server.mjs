// KUN TIL TEST. Statisk server + /__db, der kører appens forespørgsler som en rigtig bruger
// (rolle "authenticated" med auth.uid() = enhedens id) mod en lokal Postgres, så RLS gælder.
// Kør som en bruger, der må forbinde til Postgres (fx "postgres").
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const here = path.dirname(fileURLToPath(import.meta.url));
// Som PostgREST: datoer ("date") returneres som "ÅÅÅÅ-MM-DD", ikke som tidsstempel
pg.types.setTypeParser(1082, (v) => v);
const PUBLIC = path.join(here, "..", "public");
const PORT = Number(process.env.PORT || 8765);
const pool = new pg.Pool({ host: process.env.PGHOST || "/var/run/postgresql", user: process.env.PGUSER || "postgres", database: process.env.PGDATABASE || "voeu_e2e", max: 4 });

const ID = /^[a-z_][a-z0-9_]*$/;
const checkId = (s) => { if (!ID.test(s)) throw new Error("ugyldigt navn: " + s); return s; };
const cols = (c) => c.split(",").map((x) => checkId(x.trim()));

async function asUser(uid, fn) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
    const r = await fn(c);
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally { c.release(); }
}

function where(filters, params) {
  return filters.map((f) => {
    const col = checkId(f.col);
    if (f.op === "eq") { params.push(f.val); return `"${col}" = $${params.length}`; }
    if (f.op === "in") { params.push(f.val); return `"${col}" = any($${params.length})`; }
    throw new Error("ukendt filter");
  }).join(" and ");
}

async function table(uid, b) {
  const t = checkId(b.table), params = [];
  return asUser(uid, async (c) => {
    let sql, rows;
    if (b.action === "select") {
      if (!b.cols || b.cols.trim() === "*") { const e = new Error("permission denied for table " + t + " (select * er ikke tilladt)"); e.code = "42501"; throw e; }
      sql = `select ${cols(b.cols).map((x) => `"${x}"`).join(", ")} from public."${t}"`;
      if (b.filters.length) sql += " where " + where(b.filters, params);
      if (b.orderBy) sql += ` order by "${checkId(b.orderBy.col)}" ${b.orderBy.asc ? "asc" : "desc"}`;
      rows = (await c.query(sql, params)).rows;
    } else if (b.action === "insert") {
      const list = Array.isArray(b.values) ? b.values : [b.values];
      const keys = Object.keys(list[0]).map(checkId);
      const vals = [];
      const tuples = list.map((r) => "(" + keys.map((k) => { vals.push(r[k]); return `$${vals.length}`; }).join(", ") + ")");
      sql = `insert into public."${t}" (${keys.map((k) => `"${k}"`).join(", ")}) values ${tuples.join(", ")}`;
      if (b.ret) sql += ` returning ${cols(b.ret).map((x) => `"${x}"`).join(", ")}`;
      rows = (await c.query(sql, vals)).rows;
    } else if (b.action === "update") {
      const keys = Object.keys(b.values).map(checkId);
      keys.forEach((k) => params.push(b.values[k]));
      sql = `update public."${t}" set ${keys.map((k, i) => `"${k}" = $${i + 1}`).join(", ")}`;
      if (b.filters.length) sql += " where " + where(b.filters, params);
      if (b.ret) sql += ` returning ${cols(b.ret).map((x) => `"${x}"`).join(", ")}`;
      rows = (await c.query(sql, params)).rows;
    } else if (b.action === "delete") {
      sql = `delete from public."${t}"`;
      if (b.filters.length) sql += " where " + where(b.filters, params);
      rows = (await c.query(sql, params)).rows;
    }
    // Som PostgREST: ingen data uden "returning"/select
    const returning = b.action === "select" || b.ret;
    if (!returning) return { data: null, error: null };
    if (b.one) {
      if (rows.length !== 1) return { data: null, error: { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116" } };
      return { data: rows[0], error: null };
    }
    return { data: rows, error: null };
  });
}

async function rpc(uid, b) {
  const name = checkId(b.name);
  return asUser(uid, async (c) => {
    const meta = (await c.query("select proretset, prorettype::regtype::text as t from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and proname = $1", [name])).rows[0];
    if (!meta) { const e = new Error("Could not find the function public." + name); e.code = "PGRST202"; throw e; }
    const keys = Object.keys(b.args || {}).map(checkId);
    const args = keys.map((k, i) => `${k} => $${i + 1}`).join(", ");
    const vals = keys.map((k) => b.args[k]);
    if (meta.proretset || /^record$/.test(meta.t)) return { data: (await c.query(`select * from public.${name}(${args})`, vals)).rows, error: null };
    const r = (await c.query(`select public.${name}(${args}) as v`, vals)).rows[0].v;
    return { data: r, error: null };
  });
}

// Samme sikkerhedsregler som på Netlify (fra netlify.toml), så brud opdages i testen
let CSP = "";
if (process.env.CSP) {
  const toml = fs.readFileSync(path.join(here, "..", "netlify.toml"), "utf8");
  CSP = (toml.match(/Content-Security-Policy\s*=\s*"([^"]+)"/) || [])[1] || "";
  console.log("CSP aktiv:", CSP ? "ja" : "NEJ (ikke fundet)");
}
const NOTIFIED = [];
const IDEA_CALLS = [];
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".json": "application/json" };

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/__db" && req.method === "POST") {
      const chunks = []; for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      const uid = req.headers["x-uid"];
      if (!uid) { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ data: null, error: { message: "JWT mangler", code: "401" } })); }
      let out;
      try { out = body.kind === "rpc" ? await rpc(uid, body) : await table(uid, body); }
      catch (e) { out = { data: null, error: { message: e.message, code: e.code } }; }
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify(out));
    }
    // Test-erstatning for beskedfunktionen: husker kaldene, så testen kan se dem
    if (url.pathname === "/api/feedback-notify" && req.method === "POST") {
      const chunks = []; for await (const c of req) chunks.push(c);
      NOTIFIED.push({ auth: !!req.headers.authorization, body: Buffer.concat(chunks).toString() });
      res.writeHead(204); return res.end();
    }
    // Test-erstatning for gaveidéer: bruger de rigtige databaseregler (runder), men falske AI-svar
    if (url.pathname === "/api/ideas" && req.method === "POST") {
      const chunks = []; for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      const uid = (req.headers.authorization || "").replace(/^Bearer shim-/, "");
      IDEA_CALLS.push(body);
      let r;
      try { r = await rpc(uid, { name: "reserve_idea_round", args: { p_family_id: body.family_id } }); }
      catch (e) { res.writeHead(e.code === "53400" ? 429 : 403, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: e.message })); }
      const n = IDEA_CALLS.length;
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ ideas: [{ title: `Idé ${n}A`, reason: "Begrundelse A" }, { title: `Idé ${n}B`, reason: "Begrundelse B" }], left: r.data.left }));
    }
    if (url.pathname === "/__ideas") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(IDEA_CALLS)); }
    if (url.pathname === "/__notified") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify(NOTIFIED)); }
    if (url.pathname === "/api/meta") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ title: "Hentet titel", image: "", price: "249", note: "Farve: Sort · Str.: 42" }));
    }
    let p = url.pathname === "/" ? "/index.html" : url.pathname;
    if (p === "/vendor/supabase.js") p = "/__shim";
    const file = p === "/__shim" ? path.join(here, "shim.js") : path.join(PUBLIC, path.normalize(p).replace(/^(\.\.[/\\])+/, ""));
    const data = fs.readFileSync(file);
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", ...(CSP ? { "content-security-policy": CSP } : {}) });
    res.end(data);
  } catch (e) { res.writeHead(404); res.end("ikke fundet"); }
}).listen(PORT, () => console.log("test-server på " + PORT));
