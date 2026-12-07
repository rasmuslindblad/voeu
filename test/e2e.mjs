// KUN TIL TEST. Ende-til-ende: flere "enheder" bruger appen i en rigtig browser mod lokal Postgres.
// Forudsætter test/server.mjs kører (se test/run-e2e.sh).
import { execFileSync } from "node:child_process";
import { chromium } from "/opt/node22/lib/node_modules/playwright/index.mjs";

const BASE = process.env.BASE || "http://localhost:8765";
const DB = process.env.PGDATABASE || "voeu_e2e";
let fails = 0, passes = 0;
const check = (label, ok, extra = "") => { ok ? passes++ : fails++; console.log((ok ? "PASS  " : "FAIL  ") + label + (ok ? "" : "   <- " + extra)); };
const sql = (q) => execFileSync("su", ["postgres", "-c", `psql -d ${DB} -tA -c "${q.replace(/"/g, '\\"')}"`], { encoding: "utf8" }).trim();

const browser = await chromium.launch();
async function device(name) {
  const ctx = await browser.newContext({ locale: "da-DK", viewport: { width: 430, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { fails++; console.log(`FAIL  JS-fejl på ${name}: ${e.message}`); });
  page.on("dialog", (d) => d.accept(d.defaultValue()));
  page.on("console", (m) => { if (/Content Security Policy|violates/i.test(m.text())) { fails++; console.log(`FAIL  CSP-brud på ${name}: ${m.text().slice(0, 160)}`); } });
  return { ctx, page, name };
}
const txt = async (page, sel) => (await page.locator(sel).first().textContent().catch(() => "")) || "";
const has = async (page, text, scope = "body") => (await page.locator(scope).first().innerText()).includes(text);
const tabs = (page) => page.locator(".tab").allInnerTexts().then((a) => a.map((t) => t.replace(/\d+$/, "").trim()));
const home = async (page) => { await page.evaluate(() => { location.hash = "#/"; }); await page.waitForSelector(".tabs"); };
const SHOTS = process.env.SHOTS || "";
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false }); };
const rowOf = (page, title) => page.locator(".wish").filter({ hasText: title });

/* ---------------- Maria opretter familien ---------------- */
const A = await device("Maria");
await A.page.goto(BASE);
await A.page.waitForSelector("form[data-form=create-family]");
check("første besøg viser velkomst uden login", await has(A.page, "Velkommen"));
check("logoet er et segl med udtalen /vø/", (await A.page.locator(".seal textPath").textContent()).includes("/vø/") && (await A.page.locator(".seal").count()) === 1);
await shot(A.page, "1-velkomst");
await A.page.fill("[name=family]", "Familien Hansen");
await A.page.fill("[name=me]", "Maria");
await A.page.click("form[data-form=create-family] button[type=submit]");
await A.page.waitForSelector(".tabs");
check("familie oprettet, Maria har sin fane", (await tabs(A.page)).join() === "Maria", (await tabs(A.page)).join());
check("topbjælken har det lille segl (ring, stjerne og navn)", (await A.page.locator(".topbar .seal svg").count()) === 1 && (await txt(A.page, ".topbar .seal text:nth-of-type(2)")).trim() === "Voeu");
await A.page.waitForSelector("#countdown .cd");
check("nedtælling til Jul vises (4 enheder)", (await A.page.locator("#countdown .cd").count()) === 4);
const nums = await A.page.locator("#countdown .n").allInnerTexts();
check("nedtællingen viser rigtige tal (ikke NaN)", nums.length === 4 && nums.every((n) => /^\d+$/.test(n.trim())) && Number(nums[0]) <= 366, nums.join(","));
check("indloggede persons navn vises ved indstillinger", (await txt(A.page, ".me .who")).trim() === "Maria");
const gear = await A.page.locator(".me .gear").boundingBox();
check("indstillings-ikonet er stort (mindst 26 px)", !!gear && gear.width >= 26 && gear.height >= 26, JSON.stringify(gear));
const ft = A.page.locator(".famtitle");
const ftBox = await ft.boundingBox();
const ftSize = parseFloat(await ft.evaluate((e) => getComputedStyle(e).fontSize));
check("familienavnet er stort (mindst 32 px)", ftSize >= 32, String(ftSize));
check("familienavnet står centreret", Math.abs(ftBox.x + ftBox.width / 2 - 215) < 25, JSON.stringify(ftBox));
check("familienavnet står over nedtællingen", (await ft.innerText()).trim() === "Familien Hansen" && ftBox.y < (await A.page.locator("#countdown").boundingBox()).y);
check("nedtællingen hedder Jul", (await txt(A.page, ".cd-cap")).includes("Jul"));

// Indstillinger: tilføj personer
await A.page.click("[data-act=settings]");
await A.page.waitForSelector("form[data-form=add-person]");
const addPerson = async (name, kind, birthday) => {
  const f = A.page.locator("form[data-form=add-person]");
  await f.locator("[name=name]").fill(name);
  await f.locator("[name=kind]").selectOption(kind);
  if (birthday) await f.locator("[name=birthday]").fill(birthday);
  await f.locator("button[type=submit]").click();
  await A.page.waitForFunction((n) => document.querySelector(".page").innerText.includes(n), name);
};
await addPerson("Vincent", "child", "2017-03-15");
await addPerson("Rasmus", "adult");
await shot(A.page, "4-indstillinger");
check("personer tilføjet", (await A.page.locator(".page").first().innerText()).includes("Vincent") && (await has(A.page, "Rasmus", ".page")));
const roller = await A.page.locator("form[data-form=add-person] [name=kind] option").allInnerTexts();
check("man kan ikke længere oprette gæster manuelt (kun barn og voksen)", roller.length === 2 && !roller.some((r) => /Gæst/.test(r)), roller.join(" | "));
check("fødselsdag blev til anledning automatisk", await has(A.page, "Fødselsdag – Vincent", ".page"));
// Ejeren kan tilføje sin egen fødselsdag
await A.page.fill("form[data-form=my-profile] [name=birthday]", "1985-06-20");
await A.page.click("form[data-form=my-profile] button[type=submit]");
await A.page.waitForFunction(() => document.querySelector(".page").innerText.includes("Fødselsdag – Maria"));
check("ejeren kan tilføje sin egen fødselsdag (bliver til anledning)", await has(A.page, "Fødselsdag – Maria", ".page"));
check("fødselsdagen vises på personen", await has(A.page, "født 20. juni 1985", ".page"));
// Redigér et barn (voksen)
await A.page.locator(".prow", { hasText: "Vincent" }).locator("[data-act=edit-person]").click();
await A.page.fill("form[data-form=profile] [name=birthday]", "2017-04-01");
await A.page.click("form[data-form=profile] button[type=submit]");
await A.page.waitForFunction(() => document.querySelector(".page").innerText.includes("1. april 2017"));
check("voksen kan ændre barnets fødselsdag (anledningen følger med)", await has(A.page, "1. april 2017", ".page"));
await A.page.locator(".prow", { hasText: "Vincent" }).locator("[data-act=edit-person]").click();
await A.page.fill("form[data-form=profile] [name=birthday]", "");
await A.page.click("form[data-form=profile] button[type=submit]");
await A.page.waitForFunction(() => !document.querySelector(".page").innerText.includes("Fødselsdag – Vincent"));
check("tom fødselsdag fjerner anledningen", !(await has(A.page, "Fødselsdag – Vincent", ".page")));
await A.page.locator(".prow", { hasText: "Vincent" }).locator("[data-act=edit-person]").click();
await A.page.fill("form[data-form=profile] [name=birthday]", "2017-03-15");
await A.page.click("form[data-form=profile] button[type=submit]");
await A.page.waitForFunction(() => document.querySelector(".page").innerText.includes("15. marts 2017"));
check("barnets fødselsdag kan sættes igen", true);
check("barn har ingen invitér-knap", (await A.page.locator(".prow", { hasText: "Vincent" }).locator("[data-act=invite]").count()) === 0);

const invite = async (name) => {
  await A.page.locator(".prow", { hasText: name }).locator("[data-act=invite]").click();
  await A.page.waitForSelector("#linkbox");
  const link = (await txt(A.page, "#linkbox")).trim();
  await A.page.click("[data-act=close]");
  return link;
};
const linkRasmus = await invite("Rasmus");
check("voksne ser personer og anledninger under indstillinger", (await has(A.page, "Personer", ".page")) && (await has(A.page, "Anledninger", ".page")));
check("indstillinger indeholder ikke længere delelinks", !(await has(A.page, "Del med gæster", ".page")));
await home(A.page);
// "Del" har sin egen, tydelige knap ved siden af indstillinger
const delBox = await A.page.locator("[data-act=share-page]").boundingBox();
const setBox = await A.page.locator("[data-act=settings]").boundingBox();
check("Del-knappen står ved siden af indstillinger (samme række, til venstre for dem)", !!delBox && !!setBox && Math.abs(delBox.y + delBox.height / 2 - (setBox.y + setBox.height / 2)) < 12 && delBox.x + delBox.width <= setBox.x + 2, JSON.stringify([delBox, setBox]));
check("Del-knappen er tydelig (ikon og teksten 'Del')", (await A.page.locator("[data-act=share-page] svg").count()) === 1 && (await txt(A.page, "[data-act=share-page]")).trim() === "Del");
await A.page.click("[data-act=share-page]");
const gaesteBox = A.page.locator("section", { has: A.page.locator("h2", { hasText: "Del med gæster" }) });
await gaesteBox.waitFor();
const linkMormor = (await gaesteBox.locator(".mono").innerText()).trim();   // delelink til gæster
await shot(A.page, "6-gaestelink");
check("gæstelink og personligt link oprettet", /#\/g\/[0-9a-f]{64}$/.test(linkMormor) && /#\/join\/[0-9a-f]{64}$/.test(linkRasmus), linkMormor);

// Ønsker
await A.page.click("[data-act=home]");
await A.page.waitForSelector(".tabs");
const addWish = async (tab, fields, who = []) => {
  await A.page.locator(".tab", { hasText: tab }).click();
  await A.page.click("[data-act=new-wish]");
  await A.page.waitForSelector("form[data-form=wish]");
  const f = A.page.locator("form[data-form=wish]");
  for (const [k, v] of Object.entries(fields)) { if (k === "fav") { if (v) await f.locator("[name=fav]").check(); } else await f.locator(`[name=${k}]`).fill(String(v)); }
  for (const w of who) await f.locator("[name=who]").evaluateAll((els, name) => els.find((e) => e.parentElement.innerText.includes(name)).click(), w);
  await f.locator("button[type=submit]").click();
  await A.page.waitForSelector("form[data-form=wish]", { state: "hidden" });
};
await addWish("Vincent", { title: "Hot Wheels baner" });
await addWish("Vincent", { title: "LEGO bil", price: 599, fav: true, url: "https://example.com/lego" });
await addWish("Maria", { title: "Kaffemaskine", price: 1999 });
await addWish("Maria", { title: "Lampe (fælles)" }, ["Rasmus"]);
await A.page.locator(".tab", { hasText: "Vincent" }).click();
const order = await A.page.locator(".wtitle").allInnerTexts();
await shot(A.page, "2-forside-voksen");
check("favorit ligger øverst", order[0].startsWith("LEGO bil"), order.join(" | "));
const cmpHrefs = await A.page.locator(".wish .cmp a").evaluateAll((a) => a.map((x) => x.href));
check("sammenlign-links til Pricerunner og Google findes", cmpHrefs.some((h) => h.startsWith("https://www.pricerunner.dk/results?q=")) && cmpHrefs.some((h) => h.startsWith("https://www.google.com/search?tbm=shop")), cmpHrefs.slice(0, 2).join(" "));
check("sammenlign-link bruger ønskets titel", cmpHrefs.some((h) => h.includes("q=LEGO%20bil")), cmpHrefs.join(" "));
check("pris vises i hele kroner", (await txt(A.page, ".wmeta .price")).trim() === "599 kr.");
check("hele rækken er et link, der åbner i ny fane", (await A.page.locator("a.main").first().getAttribute("target")) === "_blank");
await A.page.locator(".tab", { hasText: "Maria" }).click();
check("tusindtalspunktum i pris (1.999 kr.)", await has(A.page, "1.999 kr.", ".wishes"));
check("fælles ønske viser mærke", await has(A.page, "Fælles med Rasmus", ".wishes"));

// Autoudfyld fra link
await A.page.click("[data-act=new-wish]");
await A.page.fill("form[data-form=wish] [name=url]", "https://example.com/produkt");
await A.page.press("form[data-form=wish] [name=url]", "Tab");
await A.page.waitForFunction(() => document.querySelector("form[data-form=wish] [name=title]").value === "Hentet titel");
check("titel og pris udfyldes fra link", (await A.page.inputValue("form[data-form=wish] [name=price]")) === "249");
check("farve og størrelse sættes automatisk i noten", (await A.page.inputValue("form[data-form=wish] [name=note]")) === "Farve: Sort · Str.: 42");
await A.page.fill("form[data-form=wish] [name=note]", "");
await A.page.fill("form[data-form=wish] [name=url]", "");
await A.page.fill("form[data-form=wish] [name=note]", "Min egen note");
await A.page.fill("form[data-form=wish] [name=url]", "https://example.com/andet");
await A.page.press("form[data-form=wish] [name=url]", "Tab");
await A.page.waitForTimeout(500);
check("egen note overskrives ikke af automatik", (await A.page.inputValue("form[data-form=wish] [name=note]")) === "Min egen note");
await A.page.click("[data-act=close]");

/* ---------------- Mormor (gæst) ---------------- */
const B = await device("Mormor");
await B.page.goto(linkMormor);
await B.page.waitForSelector("form[data-form=guest-join]");
check("gæstelinket viser familiens navn og spørger om navn", (await has(B.page, "Familien Hansen")) && (await has(B.page, "Hvad hedder du?")));
await B.page.fill("form[data-form=guest-join] [name=name]", "Mormor");
await B.page.click("form[data-form=guest-join] button[type=submit]");
await B.page.waitForSelector(".tabs");
check("gæst kommer ind via delelinket uden login", true);
check("gæst har ingen egen liste (faner: Maria, Rasmus, Vincent)", (await tabs(B.page)).join() === "Maria,Rasmus,Vincent", (await tabs(B.page)).join());
check("gæst kan ikke oprette ønsker", (await B.page.locator("[data-act=new-wish]").count()) === 0);
check("gæst har ingen Del-knap", (await B.page.locator("[data-act=share-page]").count()) === 0);
await B.page.evaluate(() => { location.hash = "#/share"; });
await B.page.waitForSelector(".tabs");
check("gæst kan ikke åbne Del-siden (sendes til forsiden)", !(await has(B.page, "Del med gæster")));
check("gæst kan ikke redigere eller stjernemarkere", (await B.page.locator(".tool").count()) === 0);
await B.page.locator(".tab", { hasText: "Vincent" }).click();
await rowOf(B.page, "LEGO bil").locator("[data-act=claim]").click();
await B.page.waitForFunction(() => document.body.innerText.includes("Reserveret af Mormor"));
check("gæst kan reservere", true);
check("reserverer ser 'Markér købt' og 'fortryd'", (await rowOf(B.page, "LEGO bil").locator("[data-act=bought]").count()) === 1 && (await rowOf(B.page, "LEGO bil").locator("[data-act=unclaim]").count()) === 1);
await B.page.locator(".tab", { hasText: "Maria" }).click();
await rowOf(B.page, "Kaffemaskine").locator("[data-act=claim]").click();
await rowOf(B.page, "Lampe").locator("[data-act=claim]").click();
await B.page.waitForFunction(() => (document.body.innerText.match(/Reserveret af Mormor/g) || []).length === 2);
await B.page.locator(".tab", { hasText: "Vincent" }).click();
await shot(B.page, "3-forside-gaest");
await B.page.click("[data-act=settings]");
await B.page.waitForSelector(".page");
check("gæst ser ingen 'tilføj person' i indstillinger", (await B.page.locator("form[data-form=add-person]").count()) === 0);
check("gæst ser ingen invitér-knapper", (await B.page.locator("[data-act=invite]").count()) === 0);
check("gæst kan rette sit navn men har ingen fødselsdag", (await B.page.locator("form[data-form=my-profile] [name=name]").count()) === 1 && (await B.page.locator("form[data-form=my-profile] [name=birthday]").count()) === 0);
check("gæst ser ikke gæstelinket", !(await has(B.page, "Del med gæster")));
const bSide = await B.page.locator(".page").innerText();
check("gæst ser hverken personer eller anledninger under indstillinger", !/Personer|Anledninger|Rasmus|Vincent|Jul/.test(bSide), bSide.replace(/\n/g, " ").slice(0, 160));
check("...men kan stadig rette sit navn og sende forslag", bSide.includes("Dit navn") && bSide.includes("Forslag til forbedringer"));

/* ---------------- Skjult status ---------------- */
await A.page.goto(BASE);
await A.page.waitForSelector(".tabs");
check("Maria åbner på sin egen fane", (await txt(A.page, ".tab[aria-selected=true]")).startsWith("Maria"));
await shot(A.page, "5-egen-liste-skjult");
check("Maria får besked om overraskelse på egen liste", await A.page.locator(".note").isVisible());
const mariaText = await A.page.locator(".wishes").innerText();
check("Maria ser IKKE reservationer på egne ønsker", !/Reserveret|Købt|Jeg køber/.test(mariaText), mariaText.replace(/\n/g, " "));
check("...heller ikke på det fælles ønske", (await rowOf(A.page, "Lampe").locator("[data-act=claim]").count()) === 0);
await A.page.locator(".tab", { hasText: "Vincent" }).click();
check("Maria ser Mormors reservation på Vincents ønske", (await rowOf(A.page, "LEGO bil").innerText()).includes("Reserveret af Mormor"));
await rowOf(A.page, "LEGO bil").locator("[data-act=bought]").click();
await A.page.waitForFunction(() => document.body.innerText.includes("Købt af Mormor"));
check("forælder kan markere købt på barnets liste", true);
check("købte ønsker viser ikke sammenlign-links", (await A.page.locator(".wish.done .cmp").count()) === 0);
check("købt ønske rykker nederst", (await A.page.locator(".wtitle").allInnerTexts()).at(-1).startsWith("LEGO bil"));

/* ---------------- Rasmus (voksen) ---------------- */
const C = await device("Rasmus");
await C.page.goto(linkRasmus);
await C.page.waitForSelector(".tabs");
check("Rasmus kommer ind som voksen", (await C.page.locator("[data-act=new-wish]").count()) === 1);
check("Rasmus åbner på sin egen fane", (await txt(C.page, ".tab[aria-selected=true]")).startsWith("Rasmus"));
check("Rasmus ser IKKE status på det fælles ønske", (await rowOf(C.page, "Lampe").locator("[data-act=claim]").count()) === 0 && !(await rowOf(C.page, "Lampe").innerText()).includes("Reserveret"));
await C.page.locator(".tab", { hasText: "Maria" }).click();
check("Rasmus SER status på Marias ønske (han er ikke modtager)", (await rowOf(C.page, "Kaffemaskine").innerText()).includes("Reserveret af Mormor"));
check("voksen kan stjernemarkere", (await C.page.locator(".tool.star").count()) >= 1);
await rowOf(C.page, "Kaffemaskine").locator(".tool.star").click();
await C.page.waitForFunction(() => document.querySelector(".toptag"));
check("favorit-mærke vises", (await C.page.locator(".toptag").count()) === 1);

/* ---------------- Linkets egenskaber ---------------- */
const D = await device("Fremmed");
await D.page.goto(linkRasmus);
await D.page.waitForFunction(() => document.body.innerText.includes("Linket virker ikke"));
check("personligt link virker kun én gang", await has(D.page, "ugyldigt eller udløbet"));
await D.page.goto(linkMormor);
await D.page.waitForSelector("form[data-form=guest-join]");
check("gæstelinket kan bruges af flere", true);

// Voksen (Rasmus) ser gæstelinket, men kan ikke skifte det; ejeren kan
await C.page.click("[data-act=settings]");
await C.page.waitForSelector(".page");
check("voksen ser ikke gæstelinket under indstillinger", !(await has(C.page, "Del med gæster")));
check("voksen kan redigere børn", (await C.page.locator(".prow", { hasText: "Vincent" }).locator("[data-act=edit-person]").count()) === 1);
check("voksen kan ikke redigere en anden voksen (ejeren)", (await C.page.locator(".prow", { hasText: "Maria" }).locator("[data-act=edit-person]").count()) === 0);
await C.page.click("[data-act=home]");
await C.page.click("[data-act=share-page]");
await C.page.waitForSelector("form[data-form=new-share]");
check("voksen ser gæstelinket på Del-siden", await has(C.page, "Del med gæster"));
check("kun ejeren kan lave nyt gæstelink", (await C.page.locator("[data-act=rotate-guest]").count()) === 0);
check("kun ejeren kan fjerne gæster", (await C.page.locator("[data-act=del-person]").count()) === 0);
await C.page.click("[data-act=home]");
await home(A.page);
await A.page.click("[data-act=share-page]");
await A.page.waitForSelector("[data-act=rotate-guest]");
await A.page.click("[data-act=rotate-guest]");
await A.page.waitForFunction((old) => !document.body.innerText.includes(old), linkMormor.split("/").pop());
const nytGaesteLink = (await gaesteBox.locator(".mono").innerText()).trim();
check("ejeren kan lave nyt gæstelink", nytGaesteLink !== linkMormor && /#\/g\//.test(nytGaesteLink));
await A.page.click("[data-act=home]");
await D.page.goto(BASE + "/#/");
await D.page.goto(linkMormor);
await D.page.waitForFunction(() => document.body.innerText.includes("Linket virker ikke"));
check("det gamle gæstelink virker ikke mere til nye", await has(D.page, "skiftet ud"));
await B.page.goto(BASE);
await B.page.waitForSelector(".tabs");
check("eksisterende gæst beholder adgangen efter nyt link", true);
await D.page.goto(BASE + "/#/admin");
await D.page.waitForFunction(() => document.body.innerText.includes("Ingen adgang") || document.body.innerText.includes("Velkommen"));
check("almindelig bruger har ikke adgang til support", await has(D.page, "Ingen adgang") || await has(D.page, "Velkommen"));

/* ---------------- Delelink til kun én liste ---------------- */
await home(A.page);
await A.page.click("[data-act=share-page]");
await A.page.waitForSelector("form[data-form=new-share]");
await A.page.locator("form[data-form=new-share] [name=person]").selectOption({ label: "Vincents liste" });
await A.page.click("form[data-form=new-share] button[type=submit]");
await A.page.locator(".prow", { hasText: "Vincents liste" }).first().waitFor();
const listeLink = await A.page.locator(".prow", { hasText: "Vincents liste" }).locator("[data-act=copy]").first().getAttribute("data-text");
await A.page.locator("section", { has: A.page.locator("h2", { hasText: "Del med gæster" }) }).scrollIntoViewIfNeeded();
await shot(A.page, "7-delelinks");
check("voksen kan lave et link til kun én liste", /#\/g\/[0-9a-f]{64}$/.test(listeLink), String(listeLink));

const G = await device("Onkel Hans");
await G.page.goto(listeLink);
await G.page.waitForSelector("form[data-form=guest-join]");
check("listelinket nævner listen og familien", (await has(G.page, "Vincents ønskeliste")) && (await has(G.page, "Familien Hansen")));
await G.page.fill("form[data-form=guest-join] [name=name]", "Onkel Hans");
await G.page.click("form[data-form=guest-join] button[type=submit]");
await G.page.waitForSelector(".tabs");
check("gæst med listelink har kun én fane (Vincent)", (await tabs(G.page)).join() === "Vincent", (await tabs(G.page)).join());
check("...og ser Vincents ønsker", await has(G.page, "LEGO bil"));
check("...men ingen af de andre listers ønsker", !(await has(G.page, "Kaffemaskine")) && !(await has(G.page, "Lampe")));
await rowOf(G.page, "Hot Wheels").locator("[data-act=claim]").click();
await G.page.waitForFunction(() => document.body.innerText.includes("Reserveret af Onkel Hans"));
check("begrænset gæst kan reservere på den liste", true);
await G.page.click("[data-act=settings]");
await G.page.waitForSelector(".page");
const gSide = await G.page.locator(".page").innerText();
check("begrænset gæst ser hverken Maria eller Rasmus", !/Maria|Rasmus/.test(gSide), gSide.replace(/\n/g, " ").slice(0, 200));
check("...og ikke Marias fødselsdag", !gSide.includes("Fødselsdag – Maria"));
check("begrænset gæst ser heller ikke personer og anledninger", !/Personer|Anledninger/.test(gSide));
check("...og ikke delelinkene", !gSide.includes("Del med gæster"));
await G.page.click("[data-act=home]");

// Maria ser, hvem der ser hvad
await home(A.page);
await A.page.click("[data-act=share-page]");
await A.page.waitForSelector(".page");
check("voksen ser at gæsten kun ser Vincents liste (Hvem har adgang)", await has(A.page, "ser kun Vincent", ".page"));
check("...og at Mormor ser alle lister", (await A.page.locator(".prow", { hasText: "Mormor" }).innerText()).includes("ser alle lister"));
check("ejeren kan fjerne en gæst", (await A.page.locator(".prow", { hasText: "Onkel Hans" }).locator("[data-act=del-person]").count()) === 1);

/* ---------------- Nedtælling pr. liste ---------------- */
await home(A.page);
await A.page.locator(".tab", { hasText: "Vincent" }).click();
const valg = await A.page.locator("[data-change=event] option").allInnerTexts();
check("voksen kan vælge nedtælling for listen", valg.includes("Standard (Jul)") && valg.includes("Fødselsdag – Vincent"), valg.join(" | "));
await A.page.locator("[data-change=event]").selectOption({ label: "Fødselsdag – Vincent" });
await A.page.waitForTimeout(500);
const valgt = (p) => p.locator("[data-change=event]").evaluate((e) => e.options[e.selectedIndex].text);
await A.page.evaluate(() => window.scrollTo(0, 0));
await shot(A.page, "8-nedtaelling-valg");
check("Vincents liste tæller ned til hans fødselsdag", (await valgt(A.page)) === "Fødselsdag – Vincent");
await A.page.locator(".tab", { hasText: "Maria" }).click();
check("Marias liste har stadig standard (Jul)", (await valgt(A.page)) === "Standard (Jul)");
await A.page.goto(BASE);
await A.page.waitForSelector(".tabs");
await A.page.locator(".tab", { hasText: "Vincent" }).click();
check("valget huskes (gemt i databasen)", (await valgt(A.page)) === "Fødselsdag – Vincent");
await G.page.goto(BASE);
await G.page.waitForSelector(".cd-cap");
check("gæsten ser listens nedtælling (Vincents fødselsdag)", (await txt(G.page, ".cd-cap")).includes("Fødselsdag – Vincent"), await txt(G.page, ".cd-cap"));
check("gæsten kan ikke ændre nedtællingen", (await G.page.locator("[data-change=event]").count()) === 0);
await C.page.goto(BASE);
await C.page.waitForSelector(".tabs");
await C.page.locator(".tab", { hasText: "Maria" }).click();
check("voksen (ikke ejer) kan ikke ændre en anden voksens liste", (await C.page.locator("[data-change=event]").count()) === 0);
await C.page.locator(".tab", { hasText: "Vincent" }).click();
check("...men kan ændre et barns liste", (await C.page.locator("[data-change=event]").count()) === 1);

// Slet linket: nye kan ikke bruge det, eksisterende beholder adgangen
await A.page.evaluate(() => { location.hash = "#/share"; });
await A.page.waitForSelector("[data-act=del-share]");
await A.page.locator(".prow", { hasText: "Vincents liste" }).locator("[data-act=del-share]").first().click();
await A.page.waitForFunction(() => !document.querySelector("[data-act=del-share]"));
const H = await device("Ny gæst");
await H.page.goto(listeLink);
await H.page.waitForFunction(() => document.body.innerText.includes("Linket virker ikke"));
check("slettet listelink virker ikke til nye", await has(H.page, "skiftet ud"));
await G.page.goto(BASE);
await G.page.waitForSelector(".tabs");
check("gæst, der allerede er med, beholder adgangen", true);

/* ---------------- Forslag til forbedringer ---------------- */
await B.page.goto(BASE);
await B.page.waitForSelector(".tabs");
await B.page.click(".foot [data-act=feedback]");
await shot(B.page, "9-forslag-dialog");
await B.page.fill("form[data-form=feedback] [name=message]", "Mørk tilstand ville være lækkert");
await B.page.click("form[data-form=feedback] button[type=submit]");
await B.page.waitForFunction(() => document.getElementById("toast").innerText.includes("Tak"));
check("gæst kan sende et forslag", true);
await B.page.waitForTimeout(400);
const bes = await (await fetch(BASE + "/__notified")).json();
check("serveren får besked om forslaget (med login)", bes.length === 1 && bes[0].auth && /"id":"[0-9a-f-]{36}"/.test(bes[0].body), JSON.stringify(bes));
await B.page.click("[data-act=settings]");
await B.page.waitForSelector(".page");
check("forslag kan også sendes fra indstillinger", (await B.page.locator(".page [data-act=feedback]").count()) === 1);

/* ---------------- Super admin ---------------- */
const E = await device("Super admin");
await E.page.goto(BASE);
await E.page.waitForSelector("form[data-form=create-family]");
const adminUid = await E.page.evaluate(() => localStorage.getItem("shim_uid"));
sql(`insert into public.platform_admins (user_id, note) values ('${adminUid}', 'test')`);
await E.page.goto(BASE + "/#/admin");
await E.page.waitForSelector("form[data-form=admin-find]");
check("super admin får supportsiden", await has(E.page, "Support"));
await E.page.fill("form[data-form=admin-find] [name=q]", "Mormor");
await E.page.click("form[data-form=admin-find] button[type=submit]");
await E.page.waitForSelector("[data-act=admin-invite]");
check("super admin ser forslaget med afsender og familie", (await has(E.page, "Mørk tilstand ville være lækkert")) && (await has(E.page, "Mormor")) && (await has(E.page, "Familien Hansen")));
await E.page.locator("[data-act=fb-status][data-status=laest]").first().click();
await E.page.waitForFunction(() => document.querySelector("[data-act=fb-status][data-status=laest]").classList.contains("primary"));
check("super admin kan ændre forslagets status", true);
await E.page.click("[data-act=fb-copy]");
const kopi = await E.page.evaluate(() => navigator.clipboard.readText());
check("alle forslag kan kopieres (til at give videre)", kopi.includes("Mørk tilstand ville være lækkert") && kopi.includes("[laest]"), kopi);
check("super admin finder personen", await has(E.page, "Familien Hansen", "#admin-results"));
await E.page.click("[data-act=admin-invite]");
await E.page.waitForSelector("#linkbox");
const adminLink = (await txt(E.page, "#linkbox")).trim();
check("super admin får et NYT link (ikke det gamle)", adminLink !== linkMormor && /#\/join\//.test(adminLink));
const F = await device("Mormors nye telefon");
await F.page.goto(adminLink);
await F.page.waitForSelector(".tabs");
check("nyt link flytter Mormor til den nye enhed", (await tabs(F.page)).join() === "Maria,Rasmus,Vincent");
await B.page.goto(BASE);
await B.page.waitForSelector("form[data-form=create-family]");
check("Mormors gamle telefon har mistet adgangen", true);
check("handlinger er logget (søgning + link)", sql("select count(*) from public.audit_log") === "2", sql("select count(*) from public.audit_log"));
check("gamle link kan ikke findes frem (kun hash gemmes)", sql(`select count(*) from public.people where invite_hash like '%${linkMormor.split("/").pop().slice(0, 12)}%'`) === "0");

/* ---------------- Privatliv ---------------- */
for (const [fil, ord] of [["privatliv.html", "Privatlivspolitik"], ["vilkaar.html", "Vilkår"]]) {
  const r = await fetch(`${BASE}/${fil}`);
  const t = await r.text();
  check(`siden ${fil} findes og har indhold`, r.status === 200 && t.includes(ord) && t.includes("Voeu"), String(r.status));
}
const PV = await device("Læser af privatlivspolitik");
await PV.page.goto(BASE + "/privatliv.html");
check("privatlivspolitikken kan læses i browseren (uden CSP-brud)", (await has(PV.page, "Hvilke oplysninger behandler vi")) && (await has(PV.page, "Dine rettigheder")));
await PV.page.goto(BASE + "/vilkaar.html");
check("vilkårene kan læses i browseren", await has(PV.page, "Ejerens og de voksnes ansvar"));

// En ny gæst (Leif) henter sine data, sender et forslag og forlader familien
const L = await device("Gæst Leif");
await L.page.goto(nytGaesteLink);
await L.page.waitForSelector("form[data-form=guest-join]");
check("gæste-siden henviser til vilkår og privatliv", (await L.page.locator("form[data-form=guest-join] a[href='privatliv.html']").count()) === 1 && (await L.page.locator("form[data-form=guest-join] a[href='vilkaar.html']").count()) === 1);
await L.page.fill("form[data-form=guest-join] [name=name]", "Gæst Leif");
await L.page.click("form[data-form=guest-join] button[type=submit]");
await L.page.waitForSelector(".tabs");
check("forsiden har links til privatliv og vilkår", (await L.page.locator(".foot a[href='privatliv.html']").count()) === 1 && (await L.page.locator(".foot a[href='vilkaar.html']").count()) === 1);
await L.page.click(".foot [data-act=feedback]");
await L.page.fill("form[data-form=feedback] [name=message]", "Forslag fra Leif");
await L.page.click("form[data-form=feedback] button[type=submit]");
await L.page.waitForFunction(() => document.getElementById("toast").innerText.includes("Tak"));
check("Leifs forslag ligger i databasen", sql("select count(*) from public.feedback where message = 'Forslag fra Leif'") === "1");
await L.page.click("[data-act=settings]");
await L.page.waitForSelector("[data-act=export-data]");
const [dl] = await Promise.all([L.page.waitForEvent("download"), L.page.click("[data-act=export-data]")]);
const mine = JSON.parse((await import("node:fs")).readFileSync(await dl.path(), "utf8"));
check("'Hent mine data' giver en fil med navn, rolle og familie", mine.person.navn === "Gæst Leif" && mine.person.rolle === "Gæst" && mine.familie === "Familien Hansen", JSON.stringify(mine.person));
check("...og med eget forslag", mine.mine_forslag.length === 1 && mine.mine_forslag[0].tekst === "Forslag fra Leif");
check("...men ingen andre personers oplysninger", !JSON.stringify(mine).includes("Rasmus") && !JSON.stringify(mine).includes("Maria"));
check("indstillinger henviser til privatlivspolitik og vilkår", (await L.page.locator(".page a[href='privatliv.html']").count()) === 1);
await L.page.click("[data-act=leave-family]");
await L.page.waitForSelector("form[data-form=create-family]");
check("gæsten kan forlade familien og er derefter uden adgang", true);
check("personen er slettet fra databasen", sql("select count(*) from public.people where name = 'Gæst Leif'") === "0");
check("...og forslaget fra den, der forlod familien, er slettet", sql("select count(*) from public.feedback where message = 'Forslag fra Leif'") === "0");

// Ejeren: kan hente sine data, men ikke "forlade" (kun slette familien)
await home(A.page);
await A.page.click("[data-act=settings]");
await A.page.waitForSelector("[data-act=export-data]");
check("ejeren kan hente sine data", true);
check("ejeren har ikke 'forlad familien' (kun slet familien)", (await A.page.locator("[data-act=leave-family]").count()) === 0);

/* ---------------- Log ud ---------------- */
// Advarslen afhænger af rollen
await C.page.goto(BASE);
await C.page.waitForSelector(".tabs");
await C.page.click(".foot [data-act=logout]");
check("voksen advares: kræver nyt personligt link fra ejeren", await has(C.page, "nyt personligt link fra ejeren", "#dlg"));
check("voksen (ikke ejer) kan ikke lave gendannelseslink selv", (await C.page.locator("#dlg [data-act=recovery-link]").count()) === 0);
await C.page.click("#dlg [data-act=close]");
check("annullér logger ikke ud", await C.page.locator(".tabs").isVisible());
await G.page.goto(BASE);
await G.page.waitForSelector(".tabs");
await G.page.click("[data-act=settings]");
await G.page.waitForSelector("[data-act=logout]");
await G.page.click("[data-act=logout]");
check("gæst får besked om, at gæstelinket giver adgang igen", await has(G.page, "gæstelinket", "#dlg"));
await G.page.click("#dlg [data-act=close]");

// Ejeren: lav gendannelseslink, log ud, kom ind igen med linket
await home(A.page);
const uidFoer = await A.page.evaluate(() => localStorage.getItem("shim_uid"));
await shot(A.page, "12-forside-bund");
await A.page.click(".foot [data-act=logout]");
check("ejeren tilbydes et gendannelseslink før log ud", await has(A.page, "gendannelseslink", "#dlg"));
await A.page.click("#dlg [data-act=recovery-link]");
await A.page.waitForSelector("#recovery-url");
const gendan = (await txt(A.page, "#recovery-url")).trim();
await shot(A.page, "11-logud-dialog");
check("gendannelseslink oprettet", /#\/join\/[0-9a-f]{64}$/.test(gendan), gendan);
await A.page.click("#dlg [data-act=logout-confirm]");
await A.page.waitForSelector("form[data-form=create-family]");
check("efter log ud er enheden ny og uden adgang (velkomstskærm)", true);
check("lokale valg er ryddet ved log ud", (await A.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("voeu_")).length)) === 0);
check("enheden har fået et nyt, anonymt id", (await A.page.evaluate(() => localStorage.getItem("shim_uid"))) !== uidFoer);
await A.page.goto(gendan);
await A.page.waitForSelector(".tabs");
check("gendannelseslinket giver ejeren adgang igen", (await txt(A.page, ".me .who")).trim() === "Maria" && (await A.page.locator("[data-act=share-page]").count()) === 1);
check("...som ejer (kan se alle lister og Del-knappen)", (await tabs(A.page)).join() === "Maria,Rasmus,Vincent", (await tabs(A.page)).join());

/* ---------------- Gendannelseslink udløber ikke; sprogvælger til højre for navnet ---------------- */
await home(A.page);
{
  const me = await A.page.locator(".me").boundingBox(), ls2 = await A.page.locator(".topacts .langsel").boundingBox();
  check("sprogvælgeren står til højre for brugerens navn", !!me && !!ls2 && ls2.x >= me.x + me.width - 1 && ls2.x + ls2.width > 380, JSON.stringify({ me, ls2 }));
}
await A.page.click("[data-act=settings]");
await A.page.waitForSelector("[data-act=invite]");
await A.page.click("[data-act=invite]");
await A.page.waitForSelector("#linkbox");
check("gendannelseslinket siger, at det ikke udløber", await has(A.page, "udløber ikke", "#dlg") && !(await has(A.page, "14 dage", "#dlg")));
check("gendannelseslinket har ingen udløbsdato i databasen", sql("select count(*) from public.people where invite_hash is not null and invite_expires is null") === "1");
await A.page.click("#dlg [data-act=close]");

/* ---------------- Flere enheder: log ind på en anden enhed ---------------- */
await home(A.page);
await A.page.click("[data-act=settings]");
await A.page.waitForSelector("#devlist .prow");
check("Enheder: oversigten viser kun den første enhed", await has(A.page, "Første enhed", "#devlist") && (await A.page.locator("#devlist .prow").count()) === 1 && (await A.page.locator("#devlist .tag").textContent()).includes("denne enhed"));
await A.page.click("[data-act=device-code]");
await A.page.waitForSelector("#devcode");
const dcode = (await A.page.locator("#devcode").innerText()).trim();
check("engangskode vises (ABCD-EFGH-JK) med QR og nedtælling", /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{2}$/.test(dcode) && (await A.page.locator(".qrbox svg").count()) === 1 && /Gælder i \d+:\d\d/.test(await txt(A.page, "#devleft")), dcode);
await shot(A.page, "17-enhedskode");
const M2 = await device("Marias computer");
await M2.page.goto(BASE);
await M2.page.waitForSelector("form[data-form=paste-link]");
await M2.page.fill("[name=link]", "abcdefghjk");
await M2.page.click("form[data-form=paste-link] button[type=submit]");
await M2.page.waitForSelector("text=Koden virker ikke");
check("forkert kode giver en tydelig fejl", await has(M2.page, "Koden virker ikke"));
await M2.page.goto(BASE + "#/");
await M2.page.reload();
await M2.page.waitForSelector("form[data-form=paste-link]");
await M2.page.fill("[name=link]", dcode.toLowerCase());
await M2.page.click("form[data-form=paste-link] button[type=submit]");
await M2.page.waitForSelector(".tabs");
check("koden giver adgang på den nye enhed (som Maria, ejer)", (await txt(M2.page, ".me .who")).trim() === "Maria" && (await M2.page.locator("[data-act=share-page]").count()) === 1);
await A.page.click("#dlg [data-act=close]");
check("den første enhed har stadig adgang (flere enheder)", await (async () => { await home(A.page); return (await txt(A.page, ".me .who")).trim() === "Maria"; })());
check("én ekstra enhed er registreret", sql("select count(*) from public.device_links") === "1");
const M3 = await browser.newContext({ locale: "da-DK", viewport: { width: 430, height: 900 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" });
const m3 = await M3.newPage();
m3.on("pageerror", (e) => { fails++; console.log(`FAIL  JS-fejl (iPhone): ${e.message}`); });
await M2.page.click("[data-act=settings]");
await M2.page.waitForSelector("[data-act=device-code]");
await M2.page.click("[data-act=device-code]");
await M2.page.waitForSelector("#devcode");
const code2 = (await M2.page.locator("#devcode").innerText()).trim();
await m3.goto(BASE + "#/code/" + code2.replace(/-/g, ""));
await m3.waitForSelector(".tabs");
check("en ekstra enhed kan selv lave en kode, og link med #/code/… logger ind automatisk", (await txt(m3, ".me .who")).trim() === "Maria");
await m3.click("[data-act=settings]");
await m3.waitForSelector("#devlist .prow");
await m3.waitForFunction(() => document.querySelectorAll("#devlist .prow").length === 3);
check("oversigt: 3 enheder, med navne efter enhedstype", (await m3.locator("#devlist .prow").count()) === 3 && await has(m3, "iPhone", "#devlist") && await has(m3, "Første enhed", "#devlist"), await m3.locator("#devlist").innerText());
await m3.click("[data-act=install]");
await m3.waitForSelector("#dlg[open]");
check("iPhone: installationsvejledningen advarer om ny enhed og tilbyder en kode", await has(m3, "ny enhed", "#dlg") && (await m3.locator("#dlg [data-act=device-code]").count()) === 1);
await shot(m3, "18-installer-enhedskode");
await m3.click("#dlg [data-act=close]");
// fjern en enhed fra den første
await A.page.click("[data-act=settings]");
await A.page.waitForFunction(() => document.querySelectorAll("#devlist .prow").length === 3);
await A.page.locator("#devlist [data-act=remove-device]").first().click();
await A.page.waitForFunction(() => document.querySelectorAll("#devlist .prow").length === 2);
check("en enhed kan fjernes", sql("select count(*) from public.device_links") === "1");
await M2.page.reload();
await M2.page.waitForSelector("form[data-form=paste-link], #devlist");
await m3.reload();
await m3.waitForSelector("form[data-form=paste-link], #devlist");
const stillIn = [(await M2.page.locator("form[data-form=paste-link]").count()) === 0, (await m3.locator("form[data-form=paste-link]").count()) === 0];
check("den fjernede enhed har mistet adgangen, den anden beholder den", stillIn.filter(Boolean).length === 1, JSON.stringify(stillIn));
// log ud på en ekstra enhed fjerner dens alias
const keep = stillIn[0] ? M2.page : m3;
await keep.waitForSelector("[data-act=logout]");
await keep.click("[data-act=logout]");
await keep.waitForSelector("#dlg [data-act=logout-confirm]");
await keep.click("#dlg [data-act=logout-confirm]");
await keep.waitForSelector("form[data-form=create-family]");
check("log ud på en ekstra enhed fjerner den fra oversigten", sql("select count(*) from public.device_links") === "0");
await M2.ctx.close(); await M3.close();
await home(A.page);

// Scan QR-koden med kameraet (kameraet er erstattet af en canvas, der viser den rigtige QR-kode)
await A.page.click("[data-act=settings]");
await A.page.waitForSelector("[data-act=device-code]");
await A.page.click("[data-act=device-code]");
await A.page.waitForSelector(".qrbox svg");
const qrSvg = (await A.page.locator(".qrbox svg").evaluate((e) => e.outerHTML)).replace("<svg ", '<svg width="400" height="400" ');
const M4 = await device("Scanner");
await M4.page.addInitScript((svg) => {
  navigator.mediaDevices.getUserMedia = async () => {
    const c = document.createElement("canvas"); c.width = 480; c.height = 480;
    const x = c.getContext("2d"), img = new Image();
    img.src = "data:image/svg+xml;base64," + btoa(svg); await img.decode();
    x.fillStyle = "#fff"; x.fillRect(0, 0, 480, 480); x.drawImage(img, 40, 40, 400, 400);
    setInterval(() => x.drawImage(img, 40, 40, 400, 400), 100);
    return c.captureStream(10);
  };
}, qrSvg);
await M4.page.goto(BASE);
await M4.page.waitForSelector("[data-act=scan]");
await M4.page.click("[data-act=scan]");
await M4.page.waitForSelector(".scanbox video");
check("scanneren åbner med kamerabillede og ramme", (await M4.page.locator(".scanframe").count()) === 1);
await M4.page.waitForSelector(".tabs", { timeout: 15000 });
check("QR-koden scannes, og enheden er logget ind som Maria", (await txt(M4.page, ".me .who")).trim() === "Maria");
check("scanner-dialogen er lukket efter scanningen", await M4.page.evaluate(() => !document.querySelector("#dlg").open));
await A.page.click("#dlg [data-act=close]");
await M4.ctx.close();
sql("delete from public.device_links");
await home(A.page);

/* ---------------- Gaveidéer (AI) ---------------- */
await home(A.page);
check("idéknappen vises ikke, før ejeren har slået funktionen til", (await A.page.locator("[data-act=ideas]").count()) === 0);
await A.page.click("[data-act=settings]");
await A.page.waitForSelector("[data-change=ideas-toggle]");
check("indstillingen er slået fra som standard", !(await A.page.locator("[data-change=ideas-toggle]").isChecked()));
await shot(A.page, "14-idee-indstilling");
await A.page.check("[data-change=ideas-toggle]");
await A.page.waitForFunction(() => document.querySelector("[data-change=ideas-toggle]").checked);
check("ejeren slår gaveidéer til (gemt i databasen)", sql("select ideas_enabled from public.families limit 1") === "t");
await home(A.page);
await A.page.click(".tab:has-text('Vincent')");
check("idéknappen vises nu for voksne", (await A.page.locator("[data-act=ideas]").count()) === 1 && await has(A.page, "Giv mig idéer til Vincent"));
await A.page.click("[data-act=ideas]");
await A.page.waitForSelector("#idea-age");
await A.page.waitForFunction(() => document.querySelector("#idea-left").textContent.includes("10 af 10"));
check("viser 10 af 10 runder", await has(A.page, "10 af 10 runder tilbage denne måned", "#dlg"));
check("aldersgruppen er forudfyldt ud fra barnets fødselsdato", (await A.page.inputValue("#idea-age")) !== "");
await A.page.selectOption("#idea-age", "");
await A.page.click("#idea-go");
check("uden aldersgruppe: besked og ingen runde brugt", await has(A.page, "Vælg en aldersgruppe", "#dlg") && JSON.parse(await (await A.page.request.get(BASE + "/__ideas")).text()).length === 0);
await A.page.selectOption("#idea-age", "8-10");
await A.page.selectOption("#idea-gender", "male");
await A.page.click("#idea-go");
await A.page.waitForSelector(".idea");
check("idéer vises med AI-mærkat og knapper", (await A.page.locator(".idea").count()) === 2 && (await A.page.locator("#dlg .tag").textContent()).includes("AI-forslag") && (await A.page.locator(".idea a[href*=pricerunner]").count()) === 2);
await shot(A.page, "13-ideer");
const ic = JSON.parse(await (await A.page.request.get(BASE + "/__ideas")).text());
const sent = JSON.stringify(ic[0]);
check("sendt: aldersgruppe, køn og ønsketitler", ic[0].age === "8-10" && ic[0].gender === "male" && ic[0].titles.length >= 1, sent);
check("sendt: hverken personnavne eller familienavn", !/Vincent|Maria|Rasmus|Mormor|Familien Hansen/.test(JSON.stringify({ ...ic[0], family_id: "" })) , sent);
check("runde talt: 9 af 10 tilbage", await has(A.page, "9 af 10 runder tilbage", "#dlg"));
await A.page.click("#idea-go");
await A.page.waitForFunction(() => document.querySelectorAll(".idea").length === 4);
check("Flere idéer tilføjer nye og sender de viste med som 'exclude'", JSON.parse(await (await A.page.request.get(BASE + "/__ideas")).text())[1].exclude.length === 2);
check("hvert forslag har 'Har den allerede' og 'Ikke relevant'", (await A.page.locator(".idea [data-act=idea-has]").count()) === 4 && (await A.page.locator(".idea [data-act=idea-no]").count()) === 4);
await A.page.locator("[data-act=idea-has]").first().click();
await A.page.waitForSelector(".ideas .done");
check("'Har den allerede' gemmes i databasen og vises som husket", sql("select count(*) from public.idea_feedback where verdict = 'has' and title = 'Idé 1A'") === "1" && await has(A.page, "Husket", "#idea-out"));
await A.page.locator("[data-act=idea-undo]").first().click();
await A.page.waitForFunction(() => document.querySelectorAll(".ideas .done").length === 0);
check("'Fortryd' sletter noten igen", sql("select count(*) from public.idea_feedback") === "0");
await A.page.locator("[data-act=idea-no]").first().click();
await A.page.waitForSelector("[data-act=idea-reason]");
check("'Ikke relevant' viser faste grunde og et kort tekstfelt", (await A.page.locator("[data-act=idea-reason]").count()) === 4 && (await A.page.locator("input.in").count()) === 1);
await shot(A.page, "15-idee-feedback");
await A.page.click("[data-act=idea-reason][data-code=too_expensive]");
await A.page.fill("input.in", "Har allerede én");
await A.page.click("[data-act=idea-save]");
await A.page.waitForSelector(".ideas .done");
check("'Ikke relevant' gemmes med grund og tekst", sql("select reason_code || '|' || reason_text from public.idea_feedback where verdict = 'irrelevant'") === "too_expensive|Har allerede én");
check("oversigt: Voeu husker 1 ting", await has(A.page, "husker 1 ting", "#idea-mem"));
await A.page.click("[data-act=idea-mem]");
await A.page.waitForSelector("#mem-list");
check("oversigten viser noten med grund og tekst", await has(A.page, "For dyr", "#mem-list") && await has(A.page, "Har allerede én", "#mem-list"));
await shot(A.page, "16-idee-husket");
await A.page.click("[data-act=idea-mem-del]");
await A.page.waitForSelector("#mem-list .empty");
check("noter kan slettes enkeltvis", sql("select count(*) from public.idea_feedback") === "0");
await A.page.click("[data-act=idea-mem-back]");
await A.page.waitForSelector(".ideas .idea");
check("tilbage fra oversigten: forslagene er der stadig og den slettede note er åben igen", (await A.page.locator(".ideas .idea").count()) === 4);
// anden forespørgsel sender personen med, så serveren kan hente hukommelsen
await A.page.locator("[data-act=idea-has]").first().click();
await A.page.waitForSelector(".ideas .done");
check("forespørgslen indeholder person_id (men intet navn)", !!JSON.parse(await (await A.page.request.get(BASE + "/__ideas")).text())[1].person_id);
await A.page.locator("[data-act=idea-undo]").first().click();
await A.page.waitForFunction(() => document.querySelectorAll(".ideas .done").length === 0);
await A.page.locator(".idea").first().locator("[data-act=idea-add]").click();
await A.page.waitForSelector("form[data-form=wish]");
check("'+ Tilføj' åbner nyt ønske med titlen udfyldt", (await A.page.inputValue("#dlg [name=title]")) === "Idé 1A");
await A.page.click("#dlg [data-act=close]");
// Grænsen: brug resten af månedens runder
sql("insert into public.idea_rounds (family_id) select id from public.families, generate_series(1, 8)");
await A.page.click("[data-act=ideas]");
await A.page.waitForSelector("#idea-age");
await A.page.selectOption("#idea-age", "8-10");
await A.page.click("#idea-go");
await A.page.waitForFunction(() => document.querySelector("#idea-err").textContent.length > 0);
check("når månedens runder er brugt, vises en besked", await has(A.page, "Månedens idéer er brugt", "#dlg"));
await A.page.click("#dlg [data-act=close]");
check("gæster ser aldrig idéknappen", (await B.page.locator("[data-act=ideas]").count()) === 0);
sql("delete from public.idea_rounds");

/* ---------------- Sletning ---------------- */
A.page.removeAllListeners("dialog");
A.page.on("dialog", (d) => d.accept("Familien Hansen"));
await home(A.page);
await A.page.click("[data-act=settings]");
await A.page.waitForSelector("[data-act=delete-family]");
await A.page.click("[data-act=delete-family]");
await A.page.waitForSelector("form[data-form=create-family]");
check("ejeren kan slette familien og alle data", sql("select (select count(*) from public.wishes) + (select count(*) from public.people) + (select count(*) from public.families)") === "0");

/* ---------------- Sprog ---------------- */
{
  const mk = async (locale) => {
    const ctx = await browser.newContext({ locale, viewport: { width: 430, height: 900 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => { fails++; console.log(`FAIL  JS-fejl (${locale}): ${e.message}`); });
    return { ctx, page };
  };
  const en = await mk("en-GB");
  await en.page.goto(BASE);
  await en.page.waitForSelector("form[data-form=create-family]");
  check("engelsk browser giver engelsk velkomst", await has(en.page, "Welcome") && await has(en.page, "Create family"));
  check("html lang = en", (await en.page.evaluate(() => document.documentElement.lang)) === "en");
  check("vilkår-link peger på engelsk side", (await en.page.locator("a[href='vilkaar-en.html']").count()) === 1);
  await en.page.fill("[name=family]", "The Smiths");
  await en.page.fill("[name=me]", "James");
  await en.page.click("form[data-form=create-family] button[type=submit]");
  await en.page.waitForSelector(".tabs");
  check("engelsk: nedtælling hedder Christmas", (await txt(en.page, ".cd-cap")).includes("Christmas"));
  await en.page.click("[data-act=settings]");
  await en.page.waitForSelector("form[data-form=add-person]");
  check("engelsk: indstillinger er oversat", await has(en.page, "Add person"));
  await en.page.selectOption("select[data-change=lang]", "sv");
  await en.page.waitForSelector("text=Inställningar");
  check("skift til svensk virker uden genindlæsning", await has(en.page, "Lägg till person"));
  check("html lang = sv", (await en.page.evaluate(() => document.documentElement.lang)) === "sv");
  await en.page.reload();
  await en.page.waitForSelector("text=Inställningar");
  check("sprogvalget huskes efter genindlæsning", (await en.page.evaluate(() => localStorage.getItem("voeu_lang"))) === "sv");
  await en.page.selectOption("select[data-change=lang]", "da");
  await en.page.waitForSelector("text=Tilføj person");
  check("tilbage til dansk virker", await has(en.page, "Tilføj person"));
  await en.ctx.close();

  const sv = await mk("sv-SE");
  await sv.page.goto(BASE);
  await sv.page.waitForSelector("form[data-form=create-family]");
  check("svensk browser giver svensk velkomst", await has(sv.page, "Välkommen") && await has(sv.page, "Skapa familj"));
  await sv.ctx.close();

  const xx = await mk("fr-FR");
  await xx.page.goto(BASE);
  await xx.page.waitForSelector("form[data-form=create-family]");
  check("ukendt browsersprog falder tilbage til engelsk", await has(xx.page, "Create family") && (await xx.page.evaluate(() => document.documentElement.lang)) === "en");
  const pos = await xx.page.locator(".langpos").boundingBox();
  check("sprogvælgeren sidder i øverste højre hjørne", !!pos && pos.y < 30 && pos.x + pos.width > 380, JSON.stringify(pos));
  await xx.ctx.close();

  // Flere foretrukne sprog: første understøttede vinder (fransk findes ikke, så svensk)
  const ml = await browser.newContext({ locale: "fr-FR", viewport: { width: 430, height: 900 } });
  const pm = await ml.newPage();
  await pm.addInitScript(() => Object.defineProperty(navigator, "languages", { get: () => ["fr-FR", "sv-SE", "en-US"] }));
  await pm.goto(BASE);
  await pm.waitForSelector("form[data-form=create-family]");
  check("første understøttede browsersprog vælges (fr, sv, en giver svensk)", await has(pm, "Skapa familj"));
  await pm.selectOption("select[data-change=lang]", "da");
  await pm.waitForSelector("text=Opret familie");
  check("vælgeren i hjørnet skifter sprog", await has(pm, "Opret familie"));
  await ml.close();
}


/* ---------------- Introfilm og hjemmeskærm ---------------- */
{
  const ctx = await browser.newContext({ locale: "da-DK", viewport: { width: 430, height: 900 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { fails++; console.log(`FAIL  JS-fejl (film): ${e.message}`); });
  await page.goto(BASE);
  await page.waitForSelector("#film .film-scene");
  check("introfilmen ligger øverst på velkomstsiden (før formularen)", await page.evaluate(() => document.querySelector("#film").getBoundingClientRect().top < document.querySelector("form[data-form=create-family]").getBoundingClientRect().top));
  check("film: scene 1 vises, 5 prikker", (await page.locator(".film-dots button").count()) === 5 && await has(page, "Opret familien", "#film"));
  await page.click("#film-stage");
  check("tryk på filmen går til næste scene", await has(page, "Læg ønsker ind", "#film") && await has(page, "499 kr.", "#film"));
  await page.click(".film-dots button:nth-child(5)");
  check("film: sidste scene har installér-knap", (await page.locator("#film [data-act=install]").count()) === 1);
  await page.click("#film [data-act=install]");
  await page.waitForSelector("#dlg[open]");
  check("iPhone: vejledning nævner Del-knappen og Føj til hjemmeskærm", await has(page, "Del-knappen", "#dlg") && await has(page, "Føj til hjemmeskærm", "#dlg"));
  await shot(page, "12-installer-ios");
  await page.click("#dlg [data-act=close]");
  check("installér-knap også under formularen", (await page.locator("button[data-act=install]").count()) >= 2);
  await ctx.close();
  const sa = await browser.newContext({ locale: "da-DK", viewport: { width: 430, height: 900 } });
  const p2 = await sa.newPage();
  await p2.addInitScript(() => { const mm = window.matchMedia.bind(window); window.matchMedia = (q) => /standalone/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q); });
  await p2.goto(BASE);
  await p2.waitForSelector("#film");
  check("installeret som app: ingen installér-knap", (await p2.locator("[data-act=install]").count()) === 0);
  await sa.close();
}

await browser.close();
console.log(`\n${passes} bestået, ${fails} fejlet`);
process.exit(fails ? 1 : 0);
