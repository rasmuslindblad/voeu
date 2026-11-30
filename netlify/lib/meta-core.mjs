// Kerne til "hent titel, billede og pris fra et produktlink".
// Skrevet til at kunne misbruges så lidt som muligt (SSRF): kun offentlige adresser,
// kun http/https på port 80/443, forbindelsen låses til den kontrollerede IP-adresse,
// begrænset størrelse, tid og antal omdirigeringer.
import dns from "node:dns/promises";
import net from "node:net";
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";

/* ---------- Er en IP-adresse privat/intern? ---------- */
export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||        // CGNAT
      (a === 169 && b === 254) ||                  // link-local, cloud-metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0 && c === 0) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224                                     // multicast, reserveret, broadcast
    );
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === "::" || v === "::1") return true;
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    const mappedHex = v.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
      const n = (parseInt(mappedHex[1], 16) << 16) | parseInt(mappedHex[2], 16);
      return isPrivateIp([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join("."));
    }
    return /^(fc|fd)/.test(v) || /^fe[89ab]/.test(v) || v.startsWith("64:ff9b:") || v.startsWith("ff");
  }
  return true; // ukendt format: afvis
}

export class BlockedError extends Error {
  constructor(msg) { super(msg); this.code = "BLOCKED"; }
}

async function defaultResolve(host) {
  const r = await dns.lookup(host, { all: true, verbatim: true });
  return r.map((x) => x.address);
}

/* ---------- Kontrollér og slå op ---------- */
export async function vet(urlStr, { resolve = defaultResolve, isPrivate = isPrivateIp, ports = ["80", "443"] } = {}) {
  let u;
  try { u = new URL(urlStr); } catch { throw new BlockedError("Ugyldigt link"); }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new BlockedError("Kun http/https");
  if (u.username || u.password) throw new BlockedError("Link med brugernavn er ikke tilladt");
  const port = u.port || (u.protocol === "https:" ? "443" : "80");
  if (!ports.includes(port)) throw new BlockedError("Kun port 80/443");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new BlockedError("Intern adresse");
  }
  const ips = net.isIP(host) ? [host] : await resolve(host);
  if (!ips.length) throw new BlockedError("Kunne ikke slå adressen op");
  if (ips.some((ip) => isPrivate(ip))) throw new BlockedError("Intern adresse");
  return { url: u, ip: ips[0], port: Number(port) };
}

/* ---------- Hent én side sikkert ---------- */
function getOnce({ url, ip, port }, { timeoutMs, maxBytes }) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request({
      host: url.hostname.replace(/^\[|\]$/g, ""),
      port,
      path: url.pathname + url.search,
      method: "GET",
      servername: net.isIP(url.hostname) ? undefined : url.hostname,
      // Lås forbindelsen til den kontrollerede adresse (forhindrer DNS-rebinding)
      lookup: (_h, o, cb) => {
        const family = net.isIPv6(ip) ? 6 : 4;
        // Nyere Node beder om en liste ({ all: true }), ældre om én adresse
        return o && o.all ? cb(null, [{ address: ip, family }]) : cb(null, ip, family);
      },
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; VoeuBot/1.0)",
        accept: "text/html,application/xhtml+xml",
        "accept-language": "da,en;q=0.8",
        "accept-encoding": "gzip, deflate, br",
      },
      timeout: timeoutMs,
    }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        return resolve({ redirect: new URL(res.headers.location, url).toString() });
      }
      let stream = res;
      const enc = String(res.headers["content-encoding"] || "").toLowerCase();
      if (enc === "gzip") stream = res.pipe(zlib.createGunzip());
      else if (enc === "deflate") stream = res.pipe(zlib.createInflate());
      else if (enc === "br") stream = res.pipe(zlib.createBrotliDecompress());
      const chunks = []; let size = 0;
      stream.on("data", (c) => {
        size += c.length;
        if (size > maxBytes) { chunks.push(c.subarray(0, c.length - (size - maxBytes))); req.destroy(); resolve(done()); }
        else chunks.push(c);
      });
      stream.on("end", () => resolve(done()));
      stream.on("error", reject);
      function done() { return { status, type: String(res.headers["content-type"] || ""), html: Buffer.concat(chunks).toString("utf8") }; }
    });
    req.on("timeout", () => req.destroy(new Error("Timeout")));
    req.on("error", reject);
    req.end();
  });
}

export async function safeGet(urlStr, opts = {}) {
  const o = { timeoutMs: 7000, maxBytes: 600_000, maxHops: 4, ...opts };
  let next = urlStr;
  for (let hop = 0; hop <= o.maxHops; hop++) {
    const target = await vet(next, o);
    const r = await getOnce(target, o);
    if (r.redirect) { next = r.redirect; continue; }
    if (r.status < 200 || r.status >= 300) throw new Error("Siden svarede " + r.status);
    if (r.type && !/html|xml/i.test(r.type)) throw new Error("Ikke en webside");
    return { finalUrl: target.url.toString(), html: r.html };
  }
  throw new BlockedError("For mange omdirigeringer");
}

/* ---------- Læs titel, billede og pris ud af siden ---------- */
const decode = (s) => s
  .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));

function parseNum(v) {
  let s = String(v).replace(/[^\d.,]/g, "").replace(/^[.,]+|[.,]+$/g, "");
  if (!s) return NaN;
  const lc = s.lastIndexOf(","), ld = s.lastIndexOf(".");
  if (lc > -1 && ld > -1) s = lc > ld ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (lc > -1) s = /,\d{1,2}$/.test(s) ? s.replace(",", ".") : s.replace(/,/g, "");
  else if (ld > -1 && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  return parseFloat(s);
}
const wholeKr = (n) => (isFinite(n) && n > 0 && n < 1e6 ? String(Math.round(n)) : "");

function jsonLdPrices(html) {
  const out = [];
  const walk = (o, depth = 0) => {
    if (!o || typeof o !== "object" || depth > 8) return;
    if (Array.isArray(o)) return o.forEach((x) => walk(x, depth + 1));
    const cur = o.priceCurrency || (o.priceSpecification && o.priceSpecification.priceCurrency) || "";
    for (const k of ["price", "lowPrice"]) if (o[k] != null && typeof o[k] !== "object") out.push({ v: o[k], cur: String(cur).toUpperCase() });
    if (o.priceSpecification) walk(o.priceSpecification, depth + 1);
    for (const k of Object.keys(o)) if (typeof o[k] === "object") walk(o[k], depth + 1);
  };
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) { try { walk(JSON.parse(m[1].trim())); } catch {} }
  return out;
}

/* ---------- Pæn titel: alt efter en lodret streg ("|") fjernes ---------- */
export function cleanTitle(t) {
  const clean = String(t || "").replace(/\s+/g, " ").trim();
  const first = clean.split(/\s*[|\uFF5C]\s*/)[0].trim();
  return (first || clean).slice(0, 200);
}

/* ---------- Farve og størrelse ud fra linket og produktdata ---------- */
const COLOR_WORDS = new Set(["black", "white", "navy", "blue", "red", "green", "grey", "gray", "beige", "brown", "pink", "yellow", "orange", "purple", "cream", "silver", "gold", "khaki", "olive", "burgundy", "ivory", "turquoise", "sort", "hvid", "blå", "rød", "grøn", "grå", "brun", "lyserød", "gul", "lilla", "creme", "sølv", "guld"]);

const decodeParam = (v) => { try { return decodeURIComponent(String(v).replace(/\+/g, " ")); } catch { return String(v); } };
const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
const prettyColor = (v) =>
  decodeParam(v).replace(/([a-zæøå])([A-ZÆØÅ])/g, "$1 $2").replace(/[_\-]+/g, " ").replace(/\s+/g, " ").trim().split(" ").map(cap).join(" ");
const prettySize = (v) => decodeParam(v).replace(/_+/g, " ").replace(/\s+/g, " ").trim();

function fromUrl(srcUrl) {
  const out = { color: "", size: "" };
  let u;
  try { u = new URL(srcUrl); } catch { return out; }
  for (const [k, v] of u.searchParams) {
    const key = k.toLowerCase();
    const val = String(v).trim();
    if (!val || val.length > 40) continue;
    if (!out.color && /(^|[^a-z])(colou?r|farve)([^a-z]|$)/.test(key) && !/^\d+$/.test(val)) out.color = prettyColor(val);
    else if (!out.size && /(^|[^a-z])(size|str|størrelse|stoerrelse)([^a-z]|$)/.test(key)) out.size = prettySize(val);
  }
  // Farve sidst i selve adressen, fx ".../reprise-straight-leg-jeans-black-1298075007"
  if (!out.color) {
    const seg = u.pathname.split("/").filter(Boolean).pop() || "";
    const tokens = seg.replace(/\.[a-z0-9]{2,5}$/i, "").toLowerCase().split(/[^a-z0-9æøå]+/).filter(Boolean);
    while (tokens.length && /\d/.test(tokens[tokens.length - 1])) tokens.pop(); // fjern id-koder bagerst
    const run = [];
    for (let i = tokens.length - 1; i >= 0 && COLOR_WORDS.has(tokens[i]); i--) run.unshift(tokens[i]);
    if (run.length && run.length <= 3) out.color = run.map(cap).join(" ");
  }
  return out;
}

function fromProductData(html) {
  const colors = new Set(), sizes = new Set();
  const walk = (o, depth = 0) => {
    if (!o || typeof o !== "object" || depth > 8) return;
    if (Array.isArray(o)) return o.forEach((x) => walk(x, depth + 1));
    if (typeof o.color === "string" && o.color.trim() && o.color.length <= 40) colors.add(prettyColor(o.color));
    if (typeof o.size === "string" && o.size.trim() && o.size.length <= 40) sizes.add(prettySize(o.size));
    for (const k of Object.keys(o)) if (typeof o[k] === "object") walk(o[k], depth + 1);
  };
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) { try { walk(JSON.parse(m[1].trim())); } catch {} }
  // Kun hvis siden entydigt nævner én farve/størrelse (ellers kan det være en hel varianttabel)
  return { color: colors.size === 1 ? [...colors][0] : "", size: sizes.size === 1 ? [...sizes][0] : "" };
}

export function buildNote(html, srcUrl) {
  const u = fromUrl(srcUrl || "");
  const d = fromProductData(html || "");
  const color = u.color || d.color;
  const size = u.size || d.size;
  return [color && `Farve: ${color}`, size && `Str.: ${size}`].filter(Boolean).join(" · ");
}

export function parseMeta(html, base, srcUrl) {
  const get = (...names) => {
    for (const n of names) {
      const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${n}["'][^>]*content=["']([^"']*)["']`, "i");
      const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${n}["']`, "i");
      const m = html.match(re1) || html.match(re2);
      if (m && m[1]) return decode(m[1]);
    }
    return "";
  };
  let title = get("og:title", "twitter:title");
  if (!title) { const t = html.match(/<title[^>]*>([^<]*)<\/title>/i); if (t) title = decode(t[1]); }
  let image = get("og:image", "twitter:image");
  if (image) { try { const u = new URL(image, base); image = /^https?:$/.test(u.protocol) ? u.toString() : ""; } catch { image = ""; } }

  const cands = [...jsonLdPrices(html)];
  const metaV = get("product:price:amount", "og:price:amount", "product:sale_price:amount");
  if (metaV) cands.push({ v: metaV, cur: (get("product:price:currency", "og:price:currency") || "").toUpperCase() });
  const ip = html.match(/itemprop=["']price["'][^>]*content=["']([^"']+)["']/i) || html.match(/content=["']([^"']+)["'][^>]*itemprop=["']price["']/i);
  if (ip) { const ic = html.match(/itemprop=["']priceCurrency["'][^>]*content=["']([^"']+)["']/i); cands.push({ v: ip[1], cur: ic ? ic[1].toUpperCase() : "" }); }
  let price = "";
  for (const c of cands) { if (c.cur && c.cur !== "DKK") continue; const p = wholeKr(parseNum(c.v)); if (p) { price = p; break; } }

  return { title: cleanTitle(title), image, price, note: buildNote(html, srcUrl || base) };
}
