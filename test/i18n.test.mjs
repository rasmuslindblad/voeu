// Tjekker at alle tekster i app.js findes på engelsk og svensk, med samme pladsholdere og HTML.
import fs from "node:fs";
import vm from "node:vm";
const src = fs.readFileSync("public/app.js", "utf8");
const win = {}; vm.runInNewContext(fs.readFileSync("public/i18n.js", "utf8"), { window: win });
const D = win.I18N;
const keys = new Set();
const re = /\b(?:T|k)\(\s*("(?:[^"\\]|\\.)*"|`(?:[^`\\$]|\\.)*`)/g;
let m;
while ((m = re.exec(src))) { try { keys.add(m[1][0] === "`" ? m[1].slice(1, -1) : JSON.parse(m[1])); } catch {} }
let bad = 0, n = 0;
const fail = (s) => { bad++; console.log("FEJL:", s); };
const sig = (s) => (s.match(/\{\w+\}|<\/?\w+>/g) || []).sort().join("|");
for (const lang of ["en", "sv"]) {
  for (const key of keys) {
    n++;
    const v = D[lang][key];
    if (typeof v !== "string" || !v.trim()) { fail(`${lang} mangler: ${key}`); continue; }
    if (sig(v) !== sig(key)) fail(`${lang} pladsholdere/HTML afviger: ${key}`);
  }
  for (const key of Object.keys(D[lang])) if (!(key in D[lang === "en" ? "sv" : "en"])) fail(`${lang} har nøgle uden modstykke: ${key}`);
}
console.log(`${keys.size} tekster, ${n} opslag, ${bad} fejl`);
process.exit(bad ? 1 : 0);
