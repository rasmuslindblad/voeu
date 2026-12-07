/* Voeu – ønskelister for familien.
 * Ingen login: hver enhed er en anonym Supabase-bruger. En enhed bliver til en person
 * i en familie via et personligt engangslink (#/join/<kode>).
 * Adgangsreglerne (hvem må se hvad) ligger i databasen (supabase/001_schema.sql). */
(() => {
  "use strict";

  const CFG = window.VOEU;
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });

  /* ---------- Små hjælpere ---------- */
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ls = {
    get(k) { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
    set(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} },
  };

  /* ---------- Sprog ---------- */
  // Danish er kildesproget: teksterne i koden er nøglerne. Engelsk og svensk ligger i i18n.js.
  const LANGS = { da: "Dansk", en: "English", sv: "Svenska" };
  const LOCALES = { da: "da-DK", en: "en-GB", sv: "sv-SE" };
  const detectLang = () => {
    const saved = ls.get("voeu_lang");
    if (LANGS[saved]) return saved;
    const prefs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]).filter(Boolean);
    for (const l of prefs) { const n = String(l).slice(0, 2).toLowerCase(); if (LANGS[n]) return n; }
    return "en";
  };
  let LANG = detectLang();
  document.documentElement.lang = LANG;
  const DICT = window.I18N || {};
  // T-kald med {pladsholder}, { pladsholder: værdi }). Kalderen escaper værdier, der indsættes i HTML.
  const T = (key, params) => {
    let out = (LANG !== "da" && DICT[LANG] && DICT[LANG][key]) || key;
    if (params) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in params ? params[k] : m));
    return out;
  };
  const num = (n) => Number(n).toLocaleString(LOCALES[LANG]);
  // Priser gemmes som hele kroner. Danmark: "1.999 kr."; ellers med valutakode, så det ikke forveksles med svenske kroner.
  const kr = (n) => (LANG === "da" ? `${num(n)} kr.` : LANG === "en" ? `DKK ${num(n)}` : `${num(n)} DKK`);
  const genitive = (name) => {
    if (LANG === "en") return /s$/i.test(name) ? name + "'" : name + "'s";
    return /[sxz]$/i.test(name) ? (LANG === "da" ? name + "'" : name) : name + "s";
  };
  const KIND_DA = { adult: "Voksen", child: "Barn", guest: "Gæst" };   // bruges kun på support-siden
  const kindLabel = (k) => T(KIND_DA[k] || k);
  const legalHref = (doc) => doc + (LANG === "da" ? "" : "-" + LANG) + ".html";
  const legalLink = (doc, label) => `<a href="${legalHref(doc)}" target="_blank" rel="noopener">${label}</a>`;
  const termsPrivacy = () => ({ terms: legalLink("vilkaar", T("vilkårene")), privacy: legalLink("privatliv", T("privatlivspolitikken")) });
  // Sprogvælger (vises ved velkomst, gæste-tilmelding og i indstillinger)
  const langSelect = () => `<label class="langsel"><span class="langface" aria-hidden="true">🌐 ${LANG.toUpperCase()}</span><select aria-label="Sprog / Language / Språk" data-change="lang">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${k === LANG ? "selected" : ""}>${v}</option>`).join("")}</select></label>`;
  // Logo: segl med navn, stjerne og udtalen /vø/ buet langs bunden. Lille mærke (V i ring) til topbjælken og app-ikonet.
  const sealHtml = (px = 150, full = true) => `<div class="seal" style="width:${px}px;height:${px}px"><svg viewBox="0 0 210 210" width="${px}" height="${px}" role="img" aria-label="Voeu">
    ${full ? `<defs><path id="sealarc" d="M 33 105 A 72 72 0 0 0 177 105"/></defs>` : ""}
    <circle cx="105" cy="105" r="98" fill="none" stroke="#a98450" stroke-width="${full ? 1.2 : 3}"/><circle cx="105" cy="105" r="90" fill="none" stroke="#1f4b3a" stroke-width="${full ? 2.2 : 6}"/>
    <text x="105" y="${full ? 52 : 62}" text-anchor="middle" font-size="${full ? 22 : 34}" fill="#a98450">✦</text>
    <text x="105" y="${full ? 118 : 136}" text-anchor="middle" font-family="Cormorant Garamond, Georgia, serif" font-weight="600" font-size="${full ? 58 : 66}" fill="#1f4b3a">Voeu</text>
    ${full ? `<text font-family="Cormorant Garamond, Georgia, serif" font-style="italic" font-size="19" fill="#6c7068" letter-spacing="3"><textPath href="#sealarc" startOffset="50%" text-anchor="middle">/vø/ · ${esc(T("et ønske"))}</textPath></text>` : ""}</svg></div>`;
  const eventName = (e) => {
    if (e.kind === "christmas" && e.name === "Jul") return T("Jul");
    const p = e.kind === "birthday" && e.person_id && S.people.find((x) => x.id === e.person_id);
    return p ? T("Fødselsdag – {name}", { name: p.name }) : e.name;
  };
  // Indstillings-ikon (tandhjul), tegnet som SVG så det ser ens ud på alle enheder
  // Ikon til "Del" (tre punkter forbundet med streger)
  const SHARE = '<svg class="shareicon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>';
  const GEAR = '<svg class="gear" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';

  let toastTimer;
  function toast(msg, bad) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "show" + (bad ? " bad" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = ""; }, bad ? 4500 : 2200);
  }

  function nice(error) {
    const m = (error && error.message) || String(error);
    if (/row-level security|permission denied/i.test(m)) return T("Det har du ikke ret til.");
    if (/duplicate key/i.test(m)) return T("Det findes allerede.");
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return T("Ingen forbindelse. Prøv igen.");
    if (/schema cache|Could not find the function|relation .* does not exist|PGRST20\d/i.test(m)) return T("Databasen er ikke sat helt op endnu. Kør SQL-filerne i supabase-mappen (se README), og prøv igen.");
    return T(m);   // databasens egne beskeder er på dansk og oversættes her
  }
  // Kør en Supabase-forespørgsel; kast fejl, returnér data
  async function q(p) {
    const { data, error } = await p;
    if (error) throw error;
    return data;
  }
  async function attempt(fn) {
    try { return await fn(); } catch (e) { toast(nice(e), true); return undefined; }
  }

  /* ---------- Tilstand ---------- */
  const S = {
    uid: null,
    memberships: [],
    fid: null,
    me: null,                 // { person_id, kind, is_owner, person_name }
    family: null,
    people: [], wishes: [], wp: [], claims: [], events: [],
    subjects: new Map(), claimBy: new Map(),
    tab: null,
  };
  let tickTimer = null;

  const personById = (id) => S.people.find((p) => p.id === id);
  const personName = (id) => (personById(id) || {}).name || T("ukendt");
  const isAdult = () => S.me && S.me.kind === "adult";

  /* ---------- Opstart og routing ---------- */
  async function boot() {
    renderLoading();
    try {
      let { data: { session } } = await sb.auth.getSession();
      if (!session) {
        const { data, error } = await sb.auth.signInAnonymously();
        if (error) throw error;
        session = data.session;
      }
      S.uid = session.user.id;
    } catch (e) {
      return renderFatal(nice(e));
    }
    window.addEventListener("hashchange", route);
    document.addEventListener("visibilitychange", () => { if (!document.hidden && S.fid && currentRoute() === "home") refresh(); });
    await route();
  }

  const currentRoute = () => {
    const h = location.hash.replace(/^#\/?/, "");
    if (h.startsWith("join/")) return "join";
    if (h.startsWith("code/")) return "code";
    if (h.startsWith("g/")) return "guest";
    if (h === "admin") return "admin";
    if (h === "settings") return "settings";
    if (h === "share") return "share";
    return "home";
  };

  async function route() {
    stopTick();
    const r = currentRoute();
    try {
      if (r === "code") return await doJoinCode(decodeURIComponent(location.hash.replace(/^#\/?code\//, "")));
      if (r === "join") return await doJoin(decodeURIComponent(location.hash.replace(/^#\/?join\//, "")));
      if (r === "guest") return await renderGuestJoin(decodeURIComponent(location.hash.replace(/^#\/?g\//, "")));
      await loadMemberships();
      if (r === "admin") return await renderAdmin();
      if (!S.memberships.length) return renderWelcome();
      await loadFamily();
      if (r === "settings") return renderSettings();
      if (r === "share") { if (!isAdult()) { location.hash = "#/"; return; } await loadGuestLink(); return renderShare(); }
      return renderHome();
    } catch (e) {
      renderFatal(nice(e));
    }
  }

  async function loadMemberships() {
    S.memberships = (await q(sb.rpc("my_memberships"))) || [];
    const saved = ls.get("voeu_fid");
    const m = S.memberships.find((x) => x.family_id === saved) || S.memberships[0];
    S.fid = m ? m.family_id : null;
    S.me = m ? { person_id: m.person_id, kind: m.kind, is_owner: m.is_owner, person_name: m.person_name } : null;
  }

  async function loadFamily() {
    const fid = S.fid;
    const [fam, people, wishes, claims, events] = await Promise.all([
      q(sb.from("families").select("id,name,ideas_enabled").eq("id", fid)).catch(() => q(sb.from("families").select("id,name").eq("id", fid))),  // virker også, før 007 er kørt
      q(sb.from("people").select("id,family_id,name,kind,is_owner,claimed_at,created_at,sees_all,countdown_event_id").eq("family_id", fid)),
      q(sb.from("wishes").select("id,family_id,title,url,image,price,note,is_favorite,created_at").eq("family_id", fid)),
      q(sb.from("claims").select("wish_id,status,by_person_id,updated_at")),
      q(sb.from("events").select("id,name,kind,event_date,person_id,recurring").eq("family_id", fid)),
    ]);
    S.family = fam[0] || { id: fid, name: "" };
    // Fødselsdatoer kan kun hentes af voksne (databasen skjuler dem for alle andre)
    const bday = new Map();
    if (S.me && S.me.kind === "adult") {
      try { for (const b of (await q(sb.rpc("get_birthdays", { p_family_id: fid }))) || []) bday.set(b.person_id, b.birthday); } catch {}
    }
    for (const p of people) p.birthday = bday.get(p.id) || null;
    S.people = people.sort((a, b) => (a.kind === "adult" ? 0 : 1) - (b.kind === "adult" ? 0 : 1) || a.created_at.localeCompare(b.created_at));
    S.wishes = wishes;
    const ids = S.people.map((p) => p.id);
    S.wp = ids.length ? await q(sb.from("wish_people").select("wish_id,person_id").in("person_id", ids)) : [];
    const wishIds = new Set(wishes.map((w) => w.id));
    S.claims = claims.filter((c) => wishIds.has(c.wish_id));
    S.events = events;
    S.subjects = new Map();
    for (const r of S.wp) { if (!S.subjects.has(r.wish_id)) S.subjects.set(r.wish_id, []); S.subjects.get(r.wish_id).push(r.person_id); }
    S.claimBy = new Map(S.claims.map((c) => [c.wish_id, c]));
    const lists = listPeople();
    if (!lists.some((p) => p.id === S.tab)) {
      const saved = ls.get("voeu_tab_" + fid);
      S.tab = (lists.find((p) => p.id === saved) || lists.find((p) => p.id === S.me.person_id) || lists[0] || {}).id || null;
    }
  }

  async function refresh() {
    try { await loadFamily(); const r = currentRoute(); if (r === "home") renderHome(true); if (r === "settings") renderSettings(); if (r === "share") { await loadGuestLink(); renderShare(); } }
    catch (e) { toast(nice(e), true); }
  }

  const listPeople = () => S.people.filter((p) => p.kind !== "guest");

  /* ---------- Visninger ---------- */
  const root = () => $("#root");
  const renderLoading = () => { root().innerHTML = `<div class="center"><div class="spinner" aria-label="${esc(T("Indlæser"))}"></div></div>`; };
  function renderFatal(msg) {
    root().innerHTML = `<div class="center"><div class="card panel">${sealHtml(100)}<p class="lead">${T("Noget gik galt.")}</p><p class="err" role="alert">${esc(msg)}</p><button class="btn primary wide" data-act="reload">${T("Prøv igen")}</button></div></div>`;
  }


  /* --- Kort introfilm (animeret, oversat) og "læg på hjemmeskærmen" --- */
  const isStandalone = () => (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  const platform = () => {
    const ua = navigator.userAgent || "";
    if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "ios";
    return /Android/.test(ua) ? "android" : "desktop";
  };
  let deferredInstall = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; });
  window.addEventListener("appinstalled", () => { deferredInstall = null; document.querySelectorAll("[data-act=install]").forEach((b) => b.remove()); });
  const installBtn = (cls = "btn small") => isStandalone() ? "" : `<button class="${cls}" type="button" data-act="install">📲 ${T("Læg på hjemmeskærmen")}</button>`;
  async function doInstall() {
    if (deferredInstall) {
      const ev = deferredInstall; deferredInstall = null;
      try { await ev.prompt(); await ev.userChoice; } catch {}
      return;
    }
    const pf = platform();
    const inApp = /FBAN|FBAV|Instagram|Line\/|Snapchat|MicroMessenger/i.test(navigator.userAgent || "");
    const steps = pf === "ios"
      ? [T("Åbn Voeu i Safari."), T("Tryk på Del-knappen (firkanten med en pil op) i bunden eller toppen."), T("Rul ned og vælg \"Føj til hjemmeskærm\"."), T("Tryk \"Tilføj\". Nu ligger Voeu som en app på din hjemmeskærm.")]
      : pf === "android"
        ? [T("Åbn Voeu i Chrome."), T("Tryk på menuen ⋮ øverst til højre."), T("Vælg \"Installér app\" eller \"Føj til startskærm\"."), T("Bekræft. Nu ligger Voeu som en app på din startskærm.")]
        : [T("Brug Chrome eller Edge."), T("Klik på installér-ikonet yderst i adresselinjen, eller åbn menuen og vælg \"Installér Voeu\"."), T("I Safari på Mac: Arkiv → Føj til Dock.")];
    $("#dlg").innerHTML = `<div class="card dlg"><h3>${T("Læg Voeu på hjemmeskærmen")}</h3>
      <p>${T("Så åbner Voeu som en almindelig app uden browser-linjer, og du behøver ikke finde linket igen.")}</p>
      ${inApp ? `<p class="err">${T("Du er i en app-browser. Åbn linket i Safari eller Chrome først.")}</p>` : ""}
      <ol class="steps">${steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
      ${pf === "ios" && S.memberships && S.memberships.length ? `<p class="hint"><b>${T("Vigtigt:")}</b> ${T("Appen på hjemmeskærmen er en ny enhed. Når den ligger der, så åbn den, og skriv en kode under \"Har du fået et link eller en kode?\". Lav koden her, når appen er klar.")}</p><div><button class="btn small" data-act="device-code">${T("Lav kode")}</button></div>` : ""}
      <div class="dlg-actions"><span class="grow"></span><button class="btn primary" data-act="close">${T("Luk")}</button></div></div>`;
    $("#dlg").showModal();
  }

  const FILM = () => [
    { icon: "🎁", title: T("Opret familien"), text: T("Skriv familiens navn og dit eget. Ingen login og ingen adgangskode."),
      mock: `<div class="m-in">${esc(T("Fx Familien Hansen"))}</div><div class="m-btn">${T("Opret familie")}</div>` },
    { icon: "🔗", title: T("Læg ønsker ind"), text: T("Indsæt et link til en vare, så henter Voeu titel, pris og billede."),
      mock: `<div class="m-in">https://butik.dk/lego-rumfaerge</div><div class="m-card"><span class="m-img">🧱</span><span><b>${esc(T("LEGO rumfærge"))}</b><br><small>${esc(kr(499))}</small></span></div>` },
    { icon: "💌", title: T("Del med familien"), text: T("Send et link til bedsteforældre og venner. De kan se listerne og reservere, uden login."),
      mock: `<div class="m-btn">${T("Del")}</div><div class="m-chips"><span>${esc(T("Mormor"))}</span><span>${esc(T("Morfar"))}</span><span>${esc(T("Onkel Jens"))}</span></div>` },
    { icon: "🤫", title: T("Overraskelsen bevares"), text: T("Alle kan se, hvad der er reserveret, undtagen den, ønsket er til. Så køber ingen det samme."),
      mock: `<div class="m-card"><span class="m-img">🧱</span><span><b>${esc(T("LEGO rumfærge"))}</b><br><small class="ok">${esc(T("Reserveret af {name}", { name: T("Mormor") }))}</small></span></div>` },
    { icon: "📲", title: T("Læg den på hjemmeskærmen"), text: T("Så åbner Voeu som en app, med ét tryk."),
      mock: `<div class="m-app"><img src="icons/icon-192.png" alt="" width="56" height="56"><small>Voeu</small></div>` },
  ];
  let filmTimer = null, filmI = 0;
  const filmHtml = () => `<div class="film" id="film" role="group" aria-label="${esc(T("Sådan virker Voeu"))}">
    <div class="film-stage" data-act="film-next" id="film-stage"></div>
    <div class="film-dots" id="film-dots"></div></div>`;
  function filmShow(i, user) {
    const box = document.getElementById("film-stage");
    if (!box) { clearInterval(filmTimer); filmTimer = null; return; }
    const sc = FILM(); filmI = ((i % sc.length) + sc.length) % sc.length; const f = sc[filmI];
    box.innerHTML = `<div class="film-scene"><div class="film-ic">${f.icon}</div><div class="film-mock">${f.mock}</div><h3>${esc(f.title)}</h3><p>${esc(f.text)}</p>${filmI === sc.length - 1 ? installBtn("btn small primary") : ""}</div>`;
    document.getElementById("film-dots").innerHTML = sc.map((_, k) => `<button type="button" data-act="film-go" data-id="${k}" aria-label="${k + 1}" class="${k === filmI ? "on" : ""}"></button>`).join("");
    if (user) { clearInterval(filmTimer); filmTimer = null; }
  }
  function filmStart() {
    clearInterval(filmTimer); filmTimer = null; filmShow(0);
    if (!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) filmTimer = setInterval(() => filmShow(filmI + 1), 5000);
  }

  /* --- Velkomst: opret familie eller brug link --- */
  function renderWelcome() {
    root().innerHTML = `
      <div class="center"><div class="langpos">${langSelect()}</div><div class="card panel">
        ${sealHtml(140)}
        <h1>${T("Velkommen")}</h1>
        <p class="lead">${T("Ønskelister for hele familien. Ingen login, ingen reklamer.")}</p>
        ${filmHtml()}
        <form data-form="create-family">
          <label>${T("Familiens navn")}<input name="family" type="text" maxlength="80" required placeholder="${esc(T("Fx Familien Hansen"))}"></label>
          <label>${T("Dit navn")}<input name="me" type="text" maxlength="60" required placeholder="${esc(T("Fx Maria"))}"></label>
          <p class="err" data-err></p>
          <button class="btn primary wide" type="submit">${T("Opret familie")}</button>
          <p class="legal">${T("Ved at oprette en familie accepterer du {terms}. Læs {privacy}.", termsPrivacy())}</p>
        </form>
        <div class="split">${T("eller")}</div>
        <form data-form="paste-link">
          <label>${T("Har du fået et link eller en kode?")}<input name="link" type="text" placeholder="${esc(T("Indsæt link eller kode her"))}" autocomplete="off"></label>
          <p class="err" data-err></p>
          <button class="btn wide" type="submit">${T("Brug linket")}</button>
          <button class="btn wide" type="button" data-act="scan">📷 ${T("Scan QR-kode")}</button>
          <p class="hint">${T("Er du allerede med på en anden enhed? Åbn Voeu der, og lav en kode under Indstillinger → Enheder.")}</p>
        </form>
        ${isStandalone() ? "" : `<div class="langrow">${installBtn()}</div>`}
      </div></div>`;
    filmStart();
  }

  async function doJoin(token) {
    root().innerHTML = `<div class="center"><div class="card panel"><div class="spinner"></div><p class="lead">${T("Åbner dit link …")}</p></div></div>`;
    try {
      const r = await q(sb.rpc("claim_invite", { p_token: token }));
      ls.set("voeu_fid", r.family_id);
      history.replaceState(null, "", location.pathname + location.search + "#/");
      toast(T("Velkommen!"));
      await route();
    } catch (e) {
      root().innerHTML = `<div class="center"><div class="langpos">${langSelect()}</div><div class="card panel">${sealHtml(100)}<h1>${T("Linket virker ikke")}</h1><p class="err" role="alert">${esc(nice(e))}</p><p class="lead">${T("Bed den, der inviterede dig, om et nyt link.")}</p><button class="btn primary wide" data-act="home">${T("Til forsiden")}</button></div></div>`;
    }
  }

  /* --- Gæstelink: skriv dit navn og bliv gæst --- */
  async function renderGuestJoin(token) {
    root().innerHTML = '<div class="center"><div class="card panel"><div class="spinner"></div></div></div>';
    let info;
    try { info = await q(sb.rpc("guest_link_info", { p_token: token })); }
    catch (e) {
      root().innerHTML = `<div class="center"><div class="langpos">${langSelect()}</div><div class="card panel">${sealHtml(100)}<h1>${T("Linket virker ikke")}</h1><p class="err" role="alert">${esc(nice(e))}</p><p class="lead">${T("Bed den, der delte det, om et nyt link.")}</p><button class="btn primary wide" data-act="home">${T("Til forsiden")}</button></div></div>`;
      return;
    }
    if (info.already_member) {
      const r = await q(sb.rpc("join_as_guest", { p_token: token, p_name: "" }));
      ls.set("voeu_fid", r.family_id);
      history.replaceState(null, "", location.pathname + location.search + "#/");
      return route();
    }
    root().innerHTML = `<div class="center"><div class="langpos">${langSelect()}</div><div class="card panel">
      ${sealHtml(140)}
      <h1>${T("Hej!")}</h1>
      <p class="lead">${info.scope_name
        ? T("Du er inviteret til {list} i familien {family}. Her kan du se listen og reservere gaver.", { list: `<b>${esc(T("{name} ønskeliste", { name: genitive(info.scope_name) }))}</b>`, family: `<b>${esc(info.family_name)}</b>` })
        : T("Du er inviteret til {family}. Her kan du se ønskelisterne og reservere gaver.", { family: `<b>${esc(info.family_name)}</b>` })}</p>
      <form data-form="guest-join" data-token="${esc(token)}">
        <label>${T("Hvad hedder du?")}<input name="name" type="text" maxlength="60" required autocomplete="given-name" placeholder="${esc(T("Fx Mormor"))}"></label>
        <p class="hint">${T("Dit navn vises, når du reserverer en gave, så de andre kan se, hvem der køber den.")}</p>
        <p class="err" data-err></p>
        <button class="btn primary wide" type="submit">${T("Åbn ønskelisterne")}</button>
        <p class="legal">${T("Du accepterer {terms}. Læs {privacy}.", termsPrivacy())}</p>
      </form></div></div>`;
  }

  async function loadGuestLink() {
    S.guestToken = null; S.shareLinks = []; S.guestLists = [];
    if (!isAdult()) return;
    try { S.guestToken = await q(sb.rpc("get_guest_link", { p_family_id: S.fid })); } catch {}
    try { S.shareLinks = (await q(sb.rpc("list_share_links", { p_family_id: S.fid }))) || []; } catch {}
    try { S.guestLists = (await q(sb.from("guest_lists").select("guest_id,list_id"))) || []; } catch {}
  }
  const shareUrl = (token) => `${location.origin}${location.pathname}#/g/${token}`;
  const guestUrl = () => `${location.origin}${location.pathname}#/g/${S.guestToken}`;

  /* --- Forside --- */
  function renderHome(keepScroll) {
    const y = keepScroll ? window.scrollY : 0;
    const lists = listPeople();
    const cur = personById(S.tab);
    const tabs = lists.map((p) => {
      const open = S.wishes.filter((w) => (S.subjects.get(w.id) || []).includes(p.id) && (S.claimBy.get(w.id) || {}).status !== "bought").length;
      return `<button class="tab" role="tab" aria-selected="${p.id === S.tab}" data-act="tab" data-id="${p.id}">${esc(p.name)}<span class="count">${open || ""}</span></button>`;
    }).join("");
    const switcher = S.memberships.length > 1
      ? `<select class="famsel" aria-label="${esc(T("Skift familie"))}" data-change="family">${S.memberships.map((m) => `<option value="${m.family_id}" ${m.family_id === S.fid ? "selected" : ""}>${esc(m.family_name)}</option>`).join("")}</select>`
      : esc(S.family.name);
    const mine = cur && cur.id === S.me.person_id;
    const wishes = cur ? sortedWishes(cur.id) : [];
    root().innerHTML = `
      <header class="top">
        <div class="topbar">
          ${sealHtml(52, false)}
          <div class="topacts">
            ${isAdult() ? `<button class="sharebtn" data-act="share-page" aria-label="${esc(T("Del ønskelisterne"))}">${SHARE}<span>${T("Del")}</span></button>` : ""}
            <button class="me" data-act="settings" aria-label="${esc(T("Indstillinger for {name}", { name: S.me.person_name }))}"><span class="who">${esc(S.me.person_name)}</span>${GEAR}</button>
            ${langSelect()}
          </div>
        </div>
        <h1 class="famtitle">${switcher}</h1>
        <div id="countdown" class="countdown"></div>
        <nav class="tabs" role="tablist" aria-label="${esc(T("Personer"))}">${tabs}</nav>
      </header>
      <section class="card sheet">
        <div class="sheet-head">
          <h2>${cur ? esc(T("{name} ønsker", { name: genitive(cur.name) })) : T("Ønsker")}</h2>
          ${isAdult() && cur ? `<button class="btn primary" data-act="new-wish">${T("+ Nyt ønske")}</button>` : ""}
        </div>
        ${mine ? `<p class="note">${T("🤫 Her skjules, hvad der er reserveret eller købt, så det kan blive en overraskelse.")}</p>` : ""}
        <ul class="wishes">${wishes.map(wishRow).join("")}</ul>
        ${wishes.length ? "" : `<p class="empty">${cur ? T("Her er endnu ingen ønsker.") : T("Her er ingen personer endnu.")}</p>`}
        ${isAdult() && cur && S.family.ideas_enabled ? `<button class="ideabtn" data-act="ideas">💡 ${esc(T("Giv mig idéer til {name}", { name: cur.name }))}</button>` : ""}
      </section>
      <div class="foot"><button class="link" data-act="feedback">${T("💡 Forslag til forbedringer")}</button>
        <p class="legal">${legalLink("privatliv", T("Privatliv"))} · ${legalLink("vilkaar", T("Vilkår"))} · <button class="link" data-act="logout">${T("Log ud")}</button></p></div>`;
    if (keepScroll) window.scrollTo(0, y);
    startTick();
  }

  function sortedWishes(pid) {
    const done = (w) => ((S.claimBy.get(w.id) || {}).status === "bought" ? 1 : 0);
    return S.wishes
      .filter((w) => (S.subjects.get(w.id) || []).includes(pid))
      .sort((a, b) => done(a) - done(b) || (b.is_favorite - a.is_favorite) || a.created_at.localeCompare(b.created_at));
  }

  function wishRow(w) {
    const subj = S.subjects.get(w.id) || [];
    const iAmSubject = subj.includes(S.me.person_id);
    const c = S.claimBy.get(w.id);
    const bought = c && c.status === "bought";
    const others = subj.filter((id) => id !== S.tab).map(personName);
    const img = w.image
      ? `<img class="thumb" src="${esc(w.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
      : '<div class="thumb ph">🎁</div>';
    const meta = [w.price ? `<span class="price">${kr(w.price)}</span>` : "", w.note ? esc(w.note) : ""].filter(Boolean).join(" · ");
    const inner = `${img}<div class="wtext">
        ${w.is_favorite ? `<div class="toptag">${T("★ Favorit")}</div>` : ""}
        <div class="wtitle">${esc(w.title)}${w.url ? '<span class="go">↗</span>' : ""}</div>
        ${meta ? `<div class="wmeta">${meta}</div>` : ""}
        ${others.length ? `<span class="shared">${T("Fælles med {names}", { names: others.map(esc).join(" &amp; ") })}</span>` : ""}
      </div>`;
    const main = w.url
      ? `<a class="main" href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
      : `<div class="main">${inner}</div>`;

    let side = "";
    if (iAmSubject) {
      side = `<div class="status-line" title="${esc(T("Status er skjult for dig, så gaven kan blive en overraskelse"))}">🤫</div>`;
    } else if (!c) {
      side = `<button class="pill" data-act="claim" data-id="${w.id}">${T("Jeg køber den")}</button>`;
    } else {
      const who = personName(c.by_person_id);
      const canChange = c.by_person_id === S.me.person_id || isAdult();
      const label = bought ? T("Købt af {name}", { name: esc(who) }) : T("Reserveret af {name}", { name: esc(who) });
      side = `<div class="status-line">${label}${canChange ? `<button class="linkbtn" data-act="unclaim" data-id="${w.id}">${T("fortryd")}</button>` : ""}</div>`;
      if (!bought && canChange) side = `<button class="pill buy" data-act="bought" data-id="${w.id}">${T("Markér købt")}</button>` + side;
    }
    const tools = isAdult()
      ? `<div class="adm"><button class="tool star ${w.is_favorite ? "on" : ""}" data-act="fav" data-id="${w.id}" title="${esc(w.is_favorite ? T("Fjern som favorit") : T("Markér som favorit"))}" aria-label="${esc(w.is_favorite ? T("Fjern som favorit") : T("Markér som favorit"))}: ${esc(w.title)}">${w.is_favorite ? "★" : "☆"}</button><button class="tool" data-act="edit-wish" data-id="${w.id}" title="${esc(T("Redigér"))}" aria-label="${esc(T("Redigér {name}", { name: w.title }))}">✎</button></div>`
      : "";
    const sq = encodeURIComponent(w.title);
    const cmp = bought ? "" : `<div class="cmp">${T("Sammenlign pris: {links}", { links: `<a href="https://www.pricerunner.dk/results?q=${sq}" target="_blank" rel="noopener noreferrer">Pricerunner</a> · <a href="https://www.google.com/search?tbm=shop&amp;hl=${LANG}&amp;gl=dk&amp;q=${sq}" target="_blank" rel="noopener noreferrer">Google</a>` })}</div>`;
    return `<li class="wish${bought ? " done" : ""}${w.is_favorite ? " fav" : ""}">${main}<div class="side">${side}${tools}</div>${cmp}</li>`;
  }

  /* ---------- Anledninger og nedtælling ---------- */
  const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  function nextOccurrence(ev) {
    const [y, m, d] = String(ev.event_date).slice(0, 10).split("-").map(Number);
    const today = startOfToday();
    if (ev.recurring) {
      let t = new Date(today.getFullYear(), m - 1, d);
      if (t < today) t = new Date(today.getFullYear() + 1, m - 1, d);
      return t;
    }
    const t = new Date(y, m - 1, d);
    return t < today ? null : t;
  }
  function upcoming() {
    return S.events.map((e) => ({ e, at: nextOccurrence(e) })).filter((x) => x.at).sort((a, b) => a.at - b.at);
  }
  // Hver liste (person) har sin egen nedtælling. Standard er jul. Voksne vælger selv.
  function defaultEvent(list) { return list.find((x) => x.e.kind === "christmas") || list[0]; }
  function chosenEvent() {
    const list = upcoming();
    if (!list.length) return null;
    const p = personById(S.tab);
    const own = p && p.countdown_event_id && list.find((x) => x.e.id === p.countdown_event_id);
    return own || defaultEvent(list);
  }
  function startTick() {
    stopTick();
    paintCountdown();
    tickTimer = setInterval(paintCountdown, 1000);
  }
  function stopTick() { clearInterval(tickTimer); tickTimer = null; }
  function paintCountdown() {
    const box = $("#countdown");
    if (!box) return stopTick();
    const ch = chosenEvent();
    if (!ch) { box.innerHTML = ""; return; }
    const list = upcoming();
    const p = personById(S.tab);
    const canPick = p && isAdult() && canEditPerson(p) && list.length > 1;
    const dflt = defaultEvent(list);
    const sel = canPick
      ? `<select aria-label="${esc(T("Vælg nedtælling for listen"))}" data-change="event"><option value="" ${p.countdown_event_id ? "" : "selected"}>${esc(T("Standard ({name})", { name: eventName(dflt.e) }))}</option>${list.map((x) => `<option value="${x.e.id}" ${x.e.id === p.countdown_event_id ? "selected" : ""}>${esc(eventName(x.e))}</option>`).join("")}</select>`
      : esc(eventName(ch.e));
    const now = new Date();
    let ms = ch.at - now;
    if (ms <= 0) { box.innerHTML = `<div class="cd-today">${esc(T("{name} er i dag 🎉", { name: eventName(ch.e) }))}</div>`; return; }
    const d = Math.floor(ms / 864e5); ms -= d * 864e5;
    const h = Math.floor(ms / 36e5); ms -= h * 36e5;
    const mi = Math.floor(ms / 6e4); ms -= mi * 6e4;
    const s = Math.floor(ms / 1e3);
    const u = (n, l) => `<div class="cd"><span class="n">${n}</span><span class="l">${l}</span></div>`;
    // Undgå at nulstille <select> mens den er åben
    const sig = `${S.tab}|${ch.e.id}|${list.length}|${canPick}|${LANG}`;
    if (box.dataset.sig !== sig) {
      box.dataset.sig = sig;
      box.innerHTML = `${u("", T("dage"))}${u("", T("timer"))}${u("", T("min"))}${u("", T("sek"))}<div class="cd-cap">${T("til")} ${sel}</div>`;
    }
    const ns = box.querySelectorAll(".n");
    [d, h, mi, s].forEach((v, i) => { ns[i].textContent = v; });
    box.querySelectorAll(".l")[0].textContent = d === 1 ? T("dag") : T("dage");
    box.querySelectorAll(".l")[1].textContent = h === 1 ? T("time") : T("timer");
  }

  /* ---------- Ønske-dialog (voksne) ---------- */

  /* --- Gaveidéer (AI) --- */
  const AGE_GROUPS = ["0-2", "3-5", "6-7", "8-10", "11-13", "14-17", "18-29", "30-49", "50-64", "65+"];
  const ageGroupOf = (birthday) => {
    if (!birthday) return "";
    const b = new Date(birthday), n = new Date();
    let a = n.getFullYear() - b.getFullYear();
    if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
    if (!(a >= 0)) return "";
    return AGE_GROUPS.find((g) => { const [lo, hi] = g.replace("+", "-200").split("-").map(Number); return a >= lo && a <= hi; }) || "";
  };
  const ideaLinks = (title) => {
    const sq = encodeURIComponent(title);
    return `<a href="https://www.pricerunner.dk/results?q=${sq}" target="_blank" rel="noopener noreferrer">Pricerunner</a> <a href="https://www.google.com/search?tbm=shop&amp;hl=${LANG}&amp;gl=dk&amp;q=${sq}" target="_blank" rel="noopener noreferrer">Google Shopping</a>`;
  };
  const IDEAS = { shown: [], items: [], left: null, fb: false, mem: 0 };
  const REASON_LABEL = () => ({ not_interested: T("Ikke interesseret"), too_expensive: T("For dyr"), wrong_age: T("Passer ikke til alderen"), similar: T("Har noget lignende") });
  async function openIdeasDialog(keep) {
    const cur = personById(S.tab);
    if (!cur) return;
    if (!keep) { IDEAS.shown = []; IDEAS.items = []; IDEAS.left = null; IDEAS.fb = false; IDEAS.mem = 0; }
    const age = (keep && IDEAS.age) || ageGroupOf(cur.birthday);
    $("#dlg").innerHTML = `<div class="card dlg ideas"><h3>${esc(T("Idéer til {name}", { name: cur.name }))}</h3>
      <p class="hint">${T("Voeu foreslår gaver ud fra personens ønsker og alder. Vælg aldersgruppen, og angiv køn, hvis det kan hjælpe.")}</p>
      <div class="row2">
        <label>${T("Aldersgruppe")}<select name="age" id="idea-age"><option value="">${T("Vælg …")}</option>${AGE_GROUPS.map((g) => `<option value="${g}" ${g === age ? "selected" : ""}>${g.replace("-", "–")} ${T("år")}</option>`).join("")}</select></label>
        <label>${T("Køn (valgfrit)")}<select name="gender" id="idea-gender"><option value="">${T("Ikke angivet")}</option><option value="male" ${keep && IDEAS.gender === "male" ? "selected" : ""}>${T("Dreng / mand")}</option><option value="female" ${keep && IDEAS.gender === "female" ? "selected" : ""}>${T("Pige / kvinde")}</option></select></label>
      </div>
      <p class="err" id="idea-err" role="alert"></p>
      <div id="idea-out"></div>
      <div id="idea-mem"></div>
      <div class="dlg-actions"><span class="grow" id="idea-left"></span><button class="btn" data-act="close">${T("Luk")}</button><button class="btn primary" id="idea-go" data-act="ideas-go">${IDEAS.items.length ? T("Flere idéer") : T("Få idéer")}</button></div>
      <p class="foot2 hint">${T("Forslagene er skabt af AI og kan være forkerte. Tjek varen i butikken, før du gemmer den. Kun titlerne på ønskerne og aldersgruppen sendes, ingen navne eller links.")}</p></div>`;
    $("#dlg").showModal();
    paintIdeas(); paintIdeasLeft();
    if (!keep) {
      try { const st = await q(sb.rpc("idea_status", { p_family_id: S.fid })); IDEAS.left = st.left; paintIdeasLeft(st.limit); } catch {}
      try { IDEAS.mem = (await q(sb.from("idea_feedback").select("id").eq("person_id", cur.id))).length; IDEAS.fb = true; paintIdeas(); } catch { IDEAS.fb = false; }
    }
  }
  function paintIdeasLeft(limit = 10) {
    const el = $("#idea-left"); if (!el) return;
    el.innerHTML = IDEAS.left == null ? "" : `<span class="hint">${esc(T("{left} af {limit} runder tilbage denne måned", { left: IDEAS.left, limit }))}</span>`;
  }
  function paintIdeas() {
    const out = $("#idea-out"); if (!out) return;
    const cur = personById(S.tab), RL = REASON_LABEL();
    out.innerHTML = IDEAS.items.length ? `<span class="tag">${T("AI-forslag")}</span>` + IDEAS.items.map((it, i) => {
      if (it.st === "done") return `<div class="done"><span><b>✓ ${T("Husket")}:</b> ${esc(it.title)} · ${esc(it.label)}</span><button class="link" data-act="idea-undo" data-id="${i}">${T("Fortryd")}</button></div>`;
      const ask = it.st === "ask" ? `<div class="chips">${Object.entries(RL).map(([c, l]) => `<button type="button" class="chip ${it.code === c ? "on" : ""}" data-act="idea-reason" data-id="${i}" data-code="${c}">${esc(l)}</button>`).join("")}</div>
        <input class="in" id="idea-text-${i}" type="text" maxlength="60" placeholder="${esc(T("Kort begrundelse (valgfrit, ingen navne) …"))}" value="${esc(it.text || "")}">
        <div class="acts"><button class="btn small primary" data-act="idea-save" data-id="${i}">${T("Gem")}</button><button class="btn small" data-act="idea-cancel" data-id="${i}">${T("Annullér")}</button></div>` : "";
      return `<div class="idea"><b>${esc(it.title)}</b><p>${esc(it.reason)}</p>
        <div class="acts"><button class="btn small primary" data-act="idea-add" data-title="${esc(it.title)}">${T("+ Tilføj")}</button>${IDEAS.fb ? `<button class="btn small" data-act="idea-has" data-id="${i}">${T("Har den allerede")}</button><button class="btn small ${it.st === "ask" ? "on" : ""}" data-act="idea-no" data-id="${i}">${T("Ikke relevant")} ▾</button>` : ""}${ideaLinks(it.title)}</div>${ask}</div>`;
    }).join("") : "";
    const mem = $("#idea-mem");
    if (mem) mem.innerHTML = IDEAS.fb && IDEAS.mem && cur ? `<div class="memnote">🧠 ${esc(T("Voeu husker {n} ting om {name} smag og undgår lignende forslag.", { n: IDEAS.mem, name: genitive(cur.name) }))} <button class="link" data-act="idea-mem">${T("Se / ryd")}</button></div>` : "";
  }
  async function saveIdeaFeedback(i, verdict, code, text) {
    const it = IDEAS.items[i], cur = personById(S.tab);
    const row = await q(sb.from("idea_feedback").insert({ family_id: S.fid, person_id: cur.id, title: it.title.slice(0, 80), verdict, reason_code: code || null, reason_text: (text || "").trim().slice(0, 60) || null }).select("id"));
    it.st = "done"; it.id = row[0].id; IDEAS.mem++;
    it.label = verdict === "has" ? T("Har den allerede") : [T("Ikke relevant"), code ? REASON_LABEL()[code] : "", (text || "").trim()].filter(Boolean).join(" · ");
    paintIdeas();
  }
  async function openIdeaMemory() {
    const cur = personById(S.tab);
    const rows = await q(sb.from("idea_feedback").select("id,title,verdict,reason_code,reason_text,created_at").eq("person_id", cur.id).order("created_at", { ascending: false }));
    IDEAS.mem = rows.length; const RL = REASON_LABEL();
    for (const it of IDEAS.items) if (it.st === "done" && !rows.some((r) => r.id === it.id)) it.st = "open";   // slettet i oversigten
    $("#dlg").innerHTML = `<div class="card dlg ideas"><h3>${esc(T("Husket om {name}", { name: cur.name }))}</h3>
      <p class="hint">${T("Bruges kun til at lave bedre idéer. Kan slettes når som helst, og forsvinder, når personen slettes.")}</p>
      <div id="mem-list">${rows.length ? rows.map((r) => `<div class="done"><span>${esc(r.title)}<br><small>${esc(r.verdict === "has" ? T("Har den allerede") : [T("Ikke relevant"), r.reason_code ? RL[r.reason_code] : "", r.reason_text || ""].filter(Boolean).join(" · "))}</small></span><button class="link" data-act="idea-mem-del" data-id="${r.id}" aria-label="${esc(T("Slet"))}">✕</button></div>`).join("") : `<p class="empty">${T("Der er ikke husket noget endnu.")}</p>`}</div>
      <div class="dlg-actions">${rows.length ? `<button class="btn small danger" data-act="idea-mem-clear">${esc(T("Ryd alt for {name}", { name: cur.name }))}</button>` : ""}<span class="grow"></span><button class="btn primary" data-act="idea-mem-back">${T("Tilbage")}</button></div>
      <p class="foot2 hint">${T("Sendes til AI'en som \"har allerede\" og \"ikke relevant\" med grund. Ingen navne.")}</p></div>`;
  }
  async function fetchIdeas() {
    const cur = personById(S.tab);
    const age = $("#idea-age").value, err = $("#idea-err"), go = $("#idea-go");
    err.textContent = "";
    if (!age) { err.textContent = T("Vælg en aldersgruppe"); return; }
    IDEAS.age = age; IDEAS.gender = $("#idea-gender").value;
    const titles = S.wishes.filter((w) => (S.subjects.get(w.id) || []).includes(cur.id)).map((w) => w.title);
    go.disabled = true; go.textContent = T("Finder idéer …");
    try {
      const { data: { session } } = await sb.auth.getSession();
      const res = await fetch("/api/ideas", { method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ family_id: S.fid, person_id: cur.id, age, gender: IDEAS.gender, lang: LANG, titles, exclude: IDEAS.shown }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "Ingen forbindelse. Prøv igen.");
      IDEAS.left = j.left; paintIdeasLeft();
      IDEAS.shown.push(...j.ideas.map((i) => i.title));
      IDEAS.items.push(...j.ideas.map((i) => ({ title: i.title, reason: i.reason, st: "open" })));
      paintIdeas();
      go.textContent = T("Flere idéer");
    } catch (e) { err.textContent = nice(e); go.textContent = IDEAS.items.length ? T("Flere idéer") : T("Få idéer"); }
    go.disabled = false;
  }

  function openWishDialog(w) {
    const subj = w ? (S.subjects.get(w.id) || []) : [S.tab];
    const people = listPeople();
    $("#dlg").innerHTML = `<form class="card dlg" data-form="wish" data-id="${w ? w.id : ""}">
        <h3>${w ? T("Redigér ønske") : T("Nyt ønske")}</h3>
        <label>${T("Link til købsside")}<input name="url" type="url" inputmode="url" placeholder="https://…" value="${esc(w ? w.url || "" : "")}"></label>
        <p class="hint" data-meta></p>
        <label>${T("Hvad ønskes?")}<input name="title" type="text" maxlength="200" required value="${esc(w ? w.title : "")}"></label>
        <div class="row2">
          <label>${T("Pris i kr. (valgfri)")}<input name="price" type="number" min="0" step="any" inputmode="numeric" placeholder="299" value="${w && w.price ? w.price : ""}"></label>
          <label>${T("Billede-link (valgfri)")}<input name="image" type="url" placeholder="https://…" value="${esc(w ? w.image || "" : "")}"></label>
        </div>
        <label>${T("Note (størrelse, farve …)")}<input name="note" type="text" maxlength="300" value="${esc(w ? w.note || "" : "")}"></label>
        <label class="chk"><input name="fav" type="checkbox" ${w && w.is_favorite ? "checked" : ""}> ${T("★ Favorit (vises øverst på listen)")}</label>
        <fieldset><legend>${T("Hvem ønsker det? (flere = fælles ønske)")}</legend>
          <div class="checks">${people.map((p) => `<label><input type="checkbox" name="who" value="${p.id}" ${subj.includes(p.id) ? "checked" : ""}> ${esc(p.name)}</label>`).join("")}</div>
        </fieldset>
        <p class="err" data-err></p>
        <div class="dlg-actions">
          ${w ? `<button type="button" class="btn danger" data-act="del-wish">${T("Slet")}</button>` : ""}
          <span class="grow"></span>
          <button type="button" class="btn" data-act="close">${T("Annullér")}</button>
          <button type="submit" class="btn primary">${T("Gem")}</button>
        </div></form>`;
    $("#dlg").showModal();
    const url = $("#dlg [name=url]");
    let last = w && w.url ? w.url : "";
    const grab = async () => {
      const u = url.value.trim();
      if (!/^https?:\/\//i.test(u) || u === last) return;
      last = u;
      const hint = $("#dlg [data-meta]");
      hint.textContent = T("Henter titel og billede …");
      try {
        const { data: { session } } = await sb.auth.getSession();
        const res = await fetch(`${CFG.metaEndpoint}?url=${encodeURIComponent(u)}`, { headers: { Authorization: `Bearer ${session.access_token}` } });
        const m = await res.json();
        if (!res.ok) throw new Error(m.error || T("Fejl"));
        const f = $("#dlg form");
        if (m.title && !f.title.value) f.title.value = m.title;
        if (m.image && !f.image.value) f.image.value = m.image;
        if (m.price && !f.price.value) f.price.value = m.price;
        if (m.note && !f.note.value) f.note.value = m.note;
        hint.textContent = m.title ? T("Fandt oplysninger – ret til, hvis noget er forkert.") : T("Kunne ikke læse siden. Skriv titlen selv.");
      } catch { hint.textContent = T("Kunne ikke læse siden. Skriv titlen selv."); }
    };
    url.addEventListener("change", grab);
    url.addEventListener("paste", () => setTimeout(grab, 50));
    if (!w) url.focus();
  }

  async function saveWish(form) {
    const id = form.dataset.id;
    const who = [...form.querySelectorAll("[name=who]:checked")].map((c) => c.value);
    const err = form.querySelector("[data-err]");
    if (!who.length) { err.textContent = T("Vælg mindst én person."); return; }
    const priceRaw = form.price.value.trim();
    const price = priceRaw === "" ? null : Math.round(parseFloat(priceRaw.replace(",", ".")));
    const row = {
      title: form.title.value.trim(),
      url: form.url.value.trim() || null,
      image: form.image.value.trim() || null,
      price: Number.isFinite(price) && price >= 0 ? price : null,
      note: form.note.value.trim() || null,
      is_favorite: form.fav.checked,
    };
    err.textContent = "";
    try {
      if (id) {
        await q(sb.from("wishes").update(row).eq("id", id).select("id"));
        const old = S.subjects.get(id) || [];
        const del = old.filter((x) => !who.includes(x));
        const add = who.filter((x) => !old.includes(x));
        if (del.length) await q(sb.from("wish_people").delete().eq("wish_id", id).in("person_id", del));
        if (add.length) await q(sb.from("wish_people").insert(add.map((p) => ({ wish_id: id, person_id: p }))));
      } else {
        const w = await q(sb.from("wishes").insert({ family_id: S.fid, ...row }).select("id").single());
        try { await q(sb.from("wish_people").insert(who.map((p) => ({ wish_id: w.id, person_id: p })))); }
        catch (e) { await sb.from("wishes").delete().eq("id", w.id); throw e; }
      }
      $("#dlg").close();
      await refresh();
    } catch (e) { err.textContent = nice(e); }
  }

  /* ---------- Reservation / køb ---------- */
  const setClaim = (fn) => attempt(async () => { await fn(); await refresh(); });

  /* ---------- Del (kun voksne) ---------- */
  const guestScope = (p) => (p.sees_all
    ? T("ser alle lister")
    : T("ser kun {names}", { names: S.guestLists.filter((g) => g.guest_id === p.id).map((g) => personName(g.list_id)).join(", ") || T("ingen lister") }));
  function renderShare() {
    const owner = S.me.is_owner;
    if (!S.guestToken) {
      root().innerHTML = `<div class="center"><div class="card panel">${sealHtml(100)}<p class="err" role="alert">${T("Kunne ikke hente delelinkene. Prøv igen.")}</p><button class="btn primary wide" data-act="home">${T("Til forsiden")}</button></div></div>`;
      return;
    }
    const guests = S.people.filter((p) => p.kind === "guest").map((p) => {
      const scope = guestScope(p);
      return `<div class="prow"><div class="who"><b>${esc(p.name)}</b><div class="sub">${esc(T("Gæst"))} · ${esc(scope)}</div></div><div class="acts">
        ${owner ? `<button class="btn small danger" data-act="del-person" data-id="${p.id}" data-name="${esc(p.name)}">${T("Fjern")}</button>` : ""}</div></div>`;
    }).join("");
    root().innerHTML = `
      <div class="page">
        <div class="pagehead"><button class="iconbtn" data-act="home" aria-label="${esc(T("Tilbage"))}">←</button><h1>${T("Del")}</h1><span class="grow"></span>${sealHtml(44, false)}</div>
        <p class="lead" style="color:var(--ink-soft)">${T("Del ønskelisterne med familie og venner. Gæster kan se og reservere, men ikke redigere.")}</p>
        <section class="card section"><h2>${T("Del med gæster")}</h2>
          <h3 style="font-size:1.2rem">${T("Hele familien")}</h3>
          <p>${T("Gæsten kan se alle lister og reservere gaver. De kan ikke redigere noget.")}</p>
          <div class="mono">${esc(guestUrl())}</div>
          <div class="dlg-actions">
            <button class="btn primary" data-act="copy" data-text="${esc(guestUrl())}">${T("Kopiér link")}</button>
            ${navigator.share ? `<button class="btn" data-act="share" data-text="${esc(guestUrl())}">${T("Del …")}</button>` : ""}
            <span class="grow"></span>
            ${owner ? `<button class="btn small" data-act="rotate-guest">${T("Lav nyt link")}</button>` : ""}
          </div>
          <h3 style="font-size:1.2rem;margin-top:8px">${T("Kun én liste")}</h3>
          <p>${T("Giv en gæst adgang til kun én persons ønskeliste. Gæsten ser ikke de andre lister.")}</p>
          <div class="rows">${S.shareLinks.map((l) => `<div class="prow"><div class="who"><b>${esc(T("{name} liste", { name: genitive(personName(l.scope_person_id)) }))}</b></div><div class="acts">
              <button class="btn small" data-act="copy" data-text="${esc(shareUrl(l.token))}">${T("Kopiér link")}</button>
              ${navigator.share ? `<button class="btn small" data-act="share" data-text="${esc(shareUrl(l.token))}">${T("Del …")}</button>` : ""}
              <button class="btn small danger" data-act="del-share" data-id="${l.id}">${T("Slet")}</button></div></div>`).join("") || `<p class="hint">${T("Ingen links til enkelte lister endnu.")}</p>`}</div>
          <form data-form="new-share">
            <label>${T("Lav et link til")}<select class="field" name="person">${listPeople().map((p) => `<option value="${p.id}">${esc(T("{name} liste", { name: genitive(p.name) }))}</option>`).join("")}</select></label>
            <p class="err" data-err></p>
            <div><button class="btn primary" type="submit">${T("Opret link")}</button></div>
          </form>
          <p class="hint">${T("Kommer et link på afveje, kan det slettes. De, der allerede er med, beholder deres adgang og kan fjernes herunder under \"Hvem har adgang\".")}</p>
        </section>

        <section class="card section"><h2>${T("Hvem har adgang")}</h2>
          <div class="rows">${guests || `<p class="hint">${T("Ingen gæster endnu. Del et link ovenfor, så dukker de op her.")}</p>`}</div>
          ${owner ? `<p class="hint">${T("Som ejer kan du fjerne en gæst. Så mister vedkommende adgangen.")}</p>` : ""}
        </section>

        <div style="text-align:center"><button class="link" data-act="home">${T("Tilbage til ønskelisterne")}</button></div>
      </div>`;
  }

  /* ---------- Indstillinger ---------- */
  function renderSettings() {
    const owner = S.me.is_owner, adult = isAdult();
    const people = S.people.filter((p) => p.kind !== "guest").map((p) => {
      const canInvite = owner && p.kind !== "child";
      const sub = esc(`${kindLabel(p.kind)}${p.is_owner ? " · " + T("ejer") : ""}${p.kind === "child" ? "" : p.claimed_at ? " · " + T("har enhed") : " · " + T("ikke inviteret endnu")}${p.birthday ? " · " + T("født {date}", { date: fmtDate(p.birthday) }) : ""}`);
      return `<div class="prow"><div class="who"><b>${esc(p.name)}</b><div class="sub">${sub}</div></div><div class="acts">
        ${canEditPerson(p) && p.id !== S.me.person_id ? `<button class="btn small" data-act="edit-person" data-id="${p.id}">${T("Redigér")}</button>` : ""}
        ${canInvite ? `<button class="btn small" data-act="invite" data-id="${p.id}">${p.claimed_at ? T("Nyt link") : T("Invitér")}</button>` : ""}
        ${owner && !p.is_owner ? `<button class="btn small danger" data-act="del-person" data-id="${p.id}" data-name="${esc(p.name)}">${T("Fjern")}</button>` : ""}</div></div>`;
    }).join("");
    const events = S.events.slice().sort((a, b) => a.event_date.localeCompare(b.event_date)).map((e) =>
      `<div class="prow"><div class="who"><b>${esc(eventName(e))}</b><div class="sub">${esc(fmtDate(e.event_date))}${e.recurring ? esc(" · " + T("gentages hvert år")) : ""}</div></div>
       <div class="acts">${adult ? `<button class="btn small danger" data-act="del-event" data-id="${e.id}">${T("Fjern")}</button>` : ""}</div></div>`).join("");
    root().innerHTML = `
      <div class="page">
        <div class="pagehead"><button class="iconbtn" data-act="home" aria-label="${esc(T("Tilbage"))}">←</button><h1>${T("Indstillinger")}</h1><span class="grow"></span>${langSelect()}${sealHtml(44, false)}</div>

        <section class="card section"><h2>${T("Mig")}</h2>
          <p>${T("Du er {name} i {family} ({role}).", { name: `<b>${esc(S.me.person_name)}</b>`, family: `<b>${esc(S.family.name)}</b>`, role: esc(kindLabel(S.me.kind).toLowerCase() + (owner ? T(", ejer") : "")) })}</p>
          <form data-form="my-profile">
            <div class="row2">
              <label>${T("Dit navn")}<input name="name" type="text" maxlength="60" required value="${esc(S.me.person_name)}"></label>
              ${S.me.kind !== "guest" ? `<label>${T("Din fødselsdag")}<input name="birthday" type="date" value="${esc((personById(S.me.person_id) || {}).birthday ? String(personById(S.me.person_id).birthday).slice(0, 10) : "")}"></label>` : ""}
            </div>
            <p class="err" data-err></p>
            <div><button class="btn" type="submit">${T("Gem")}</button></div>
          </form>
          ${isStandalone() ? "" : `<div>${installBtn()}</div>`}
          <p class="hint">${T("Enheds-id (giv det kun til support, hvis du bliver bedt om det):")}</p>
          <div class="mono">${esc(S.uid)}</div>
          <div><button class="btn small" data-act="copy" data-text="${esc(S.uid)}">${T("Kopiér enheds-id")}</button></div>
          <div><button class="btn small danger" data-act="logout">${T("Log ud af denne enhed")}</button></div>
        </section>

        <section class="card section"><h2>${T("Enheder")}</h2>
          <p class="hint">${T("Brug Voeu på flere enheder, fx telefon, tablet og computer. En app på hjemmeskærmen på en iPhone regnes som en ny enhed.")}</p>
          <div id="devlist"></div>
          <div><button class="btn" data-act="device-code">${T("Log ind på en anden enhed")}</button></div>
          <p class="hint">${T("Mister du en enhed? Lav et nyt gendannelseslink, så mister alle andre enheder adgangen.")}</p>
        </section>



        ${S.me.kind !== "guest" ? `<section class="card section"><h2>${T("Personer")}</h2>
          <div class="rows">${people}</div>
          ${adult ? `<form data-form="add-person" class="rows">
            <h3 style="font-size:1.2rem">${T("Tilføj person")}</h3>
            <label>${T("Navn")}<input name="name" type="text" maxlength="60" required></label>
            <div class="row2">
              <label>${T("Rolle")}<select class="field" name="kind"><option value="child">${T("Barn (ingen enhed)")}</option>${owner ? `<option value="adult">${T("Voksen (får eget link)")}</option>` : ""}</select></label>
              <label>${T("Fødselsdag (valgfri)")}<input name="birthday" type="date"></label>
            </div>
            <p class="err" data-err></p>
            <button class="btn primary" type="submit">${T("Tilføj")}</button>
          </form>` : ""}
        </section>

        <section class="card section"><h2>${T("Anledninger")}</h2>
          <div class="rows">${events || `<p class="hint">${T("Ingen anledninger.")}</p>`}</div>
          ${adult ? `<form data-form="add-event">
            <h3 style="font-size:1.2rem">${T("Tilføj anledning")}</h3>
            <div class="row2"><label>${T("Navn")}<input name="name" type="text" maxlength="80" required placeholder="${esc(T("Fx Bryllupsdag"))}"></label>
            <label>${T("Dato")}<input name="date" type="date" required></label></div>
            <label class="chk"><input name="rec" type="checkbox" checked> ${T("Gentages hvert år")}</label>
            <p class="err" data-err></p>
            <button class="btn primary" type="submit">${T("Tilføj")}</button>
          </form>` : ""}
        </section>` : ""}

        ${owner ? `<section class="card section"><h2>${T("Familie")}</h2>
          <form data-form="rename-family"><label>${T("Familiens navn")}<input name="name" type="text" maxlength="80" required value="${esc(S.family.name)}"></label>
            <p class="err" data-err></p><div><button class="btn" type="submit">${T("Gem navn")}</button></div></form>
          <label class="check"><input type="checkbox" data-change="ideas-toggle" ${S.family.ideas_enabled ? "checked" : ""}><span><b>${T("Gaveidéer med AI")}</b><br><small>${T("Voksne kan få forslag til gaver ud fra en listes ønsker og personens alder. Der sendes kun en aldersgruppe, evt. køn og titlerne på ønskerne (ingen navne, familienavn, links eller fødselsdato) til en AI-udbyder i USA. Kan slås fra når som helst.")}</small></span></label>
          <div><button class="btn small" data-act="invite" data-id="${S.me.person_id}">${T("Gendannelseslink til mig selv")}</button>
            <p class="hint" style="margin-top:6px">${T("Gem linket et sikkert sted. Mister du din telefon, kan du åbne det på en ny enhed. Det virker kun én gang.")}</p></div>
          <div><button class="btn small danger" data-act="delete-family">${T("Slet familien og alle data")}</button></div>
        </section>` : ""}

        <section class="card section"><h2>${T("Privatliv og mine data")}</h2>
          <p>${owner ? T("Du kan altid hente en kopi af de oplysninger, Voeu har om dig.") : T("Du kan altid hente en kopi af de oplysninger, Voeu har om dig, eller forlade familien og få dem slettet.")}</p>
          <div class="dlg-actions">
            <button class="btn" data-act="export-data">${T("Hent mine data")}</button>
            ${owner ? "" : `<button class="btn danger" data-act="leave-family">${T("Forlad familien og slet mine data")}</button>`}
          </div>
          ${owner ? `<p class="hint">${T("Som ejer kan du slette hele familien og alle data under \"Familie\" ovenfor.")}</p>` : `<p class="hint">${T("Når du forlader familien, fjernes dit navn, dine egne ønsker og dine forslag. Dine reservationer bliver stående som \"ukendt\", så andre ikke køber det samme.")}</p>`}
          <p class="hint">${legalLink("privatliv", T("Privatlivspolitik"))} · ${legalLink("vilkaar", T("Vilkår"))}</p>
        </section>

        <section class="card section"><h2>${T("Forslag til forbedringer")}</h2>
          <p>${T("Mangler du noget, eller er noget besværligt? Skriv det her, så kommer det med på listen over idéer.")}</p>
          <div><button class="btn" data-act="feedback">${T("💡 Send et forslag")}</button></div>
        </section>

        <div style="text-align:center"><button class="link" data-act="home">${T("Tilbage til ønskelisterne")}</button></div>
      </div>`;
    loadDevices();
  }

  /* ---------- Profil: navn og fødselsdag ---------- */
  const fmtDate = (d) => {
    const [y, m, day] = String(d).slice(0, 10).split("-").map(Number);
    return new Date(y > 1900 ? y : 2000, m - 1, day).toLocaleDateString(LOCALES[LANG], y > 1900 ? { day: "numeric", month: "long", year: "numeric" } : { day: "numeric", month: "long" });
  };
  // Gemmer navn/fødselsdag og holder fødselsdags-anledningen i takt (voksne og børn har en)
  async function saveProfile(pid, name, birthday) {
    const p = personById(pid);
    await q(sb.from("people").update({ name, birthday: birthday || null }).eq("id", pid).select("id"));
    if (p.kind !== "guest" && isAdult()) {
      const ev = S.events.find((e) => e.person_id === pid && e.kind === "birthday");
      if (birthday) {
        const row = { name: `Fødselsdag – ${name}`, event_date: birthday, recurring: true };
        if (ev) await q(sb.from("events").update(row).eq("id", ev.id).select("id"));
        else await q(sb.from("events").insert({ family_id: S.fid, kind: "birthday", person_id: pid, ...row }));
      } else if (ev) {
        await q(sb.from("events").delete().eq("id", ev.id));
      }
    }
  }
  const canEditPerson = (p) => p.id === S.me.person_id || S.me.is_owner || (isAdult() && p.kind !== "adult");
  function openProfileDialog(pid) {
    const p = personById(pid);
    $("#dlg").innerHTML = `<form class="card dlg" data-form="profile" data-id="${p.id}">
      <h3>${esc(T("Redigér {name}", { name: p.name }))}</h3>
      <label>${T("Navn")}<input name="name" type="text" maxlength="60" required value="${esc(p.name)}"></label>
      ${p.kind !== "guest" ? `<label>${T("Fødselsdag")}<input name="birthday" type="date" value="${esc(p.birthday ? String(p.birthday).slice(0, 10) : "")}"></label>
      <p class="hint">${T("Fødselsdagen bliver til en anledning med nedtælling.")}</p>` : ""}
      <p class="err" data-err></p>
      <div class="dlg-actions"><span class="grow"></span><button type="button" class="btn" data-act="close">${T("Annullér")}</button><button type="submit" class="btn primary">${T("Gem")}</button></div>
    </form>`;
    $("#dlg").showModal();
  }

  /* ---------- Log ud ---------- */
  // Der er ingen adgangskode: efter log ud er enheden ny og ukendt og kan kun komme ind igen med et link.
  function openLogoutDialog() {
    const owner = S.me && S.me.is_owner;
    const kind = S.me && S.me.kind;
    const msg = owner
      ? T("Når du logger ud, har denne enhed ikke længere adgang. Du kommer kun ind igen med et personligt <b>gendannelseslink</b>. Lav og gem det først.")
      : kind === "adult"
        ? T("Når du logger ud, har denne enhed ikke længere adgang. Du skal bruge et <b>nyt personligt link fra ejeren</b> for at komme ind igen.")
        : T("Når du logger ud, kan du komme ind igen med gæstelinket, men som en ny gæst. Vil du i stedet slette dine oplysninger, så vælg <i>Forlad familien</i> under Indstillinger.");
    $("#dlg").innerHTML = `<div class="card dlg"><h3>${T("Log ud?")}</h3>
      <p>${msg}</p>
      ${owner ? `<div id="logout-link"><button class="btn" data-act="recovery-link">${T("Lav gendannelseslink")}</button></div>` : ""}
      <div class="dlg-actions"><span class="grow"></span><button class="btn" data-act="close">${T("Annullér")}</button><button class="btn danger" data-act="logout-confirm">${T("Log ud")}</button></div></div>`;
    $("#dlg").showModal();
  }
  async function doLogout() {
    try { await sb.rpc("forget_this_device"); } catch {}
    try { await sb.auth.signOut(); } catch {}
    try { Object.keys(localStorage).filter((k) => k.startsWith("voeu_")).forEach((k) => localStorage.removeItem(k)); } catch {}
    location.hash = "#/";
    location.reload();
  }


  /* ---------- Flere enheder: log ind på en anden enhed ---------- */
  const deviceLabel = () => {
    const ua = navigator.userAgent || "";
    const os = /iPhone/.test(ua) ? "iPhone" : (/iPad/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : T("Enhed");
    const br = isStandalone() ? T("app") : /Edg\//.test(ua) ? "Edge" : /(Chrome|CriOS)/.test(ua) ? "Chrome" : /(Firefox|FxiOS)/.test(ua) ? "Firefox" : /Safari/.test(ua) ? "Safari" : "";
    return [os, br].filter(Boolean).join(" · ").slice(0, 40);
  };
  let devTimer = null;
  async function openDeviceDialog(intro) {
    const r = await q(sb.rpc("create_device_code"));
    const code = r.code, pretty = `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`;
    const url = `${location.origin}${location.pathname}#/code/${code}`;
    let qr = "";
    try { const qq = qrcode(0, "M"); qq.addData(url); qq.make(); qr = qq.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch {}
    $("#dlg").innerHTML = `<div class="card dlg"><h3>${T("Log ind på en anden enhed")}</h3>
      <p>${intro || T("Åbn Voeu på den nye enhed, og skriv koden under \"Har du fået et link eller en kode?\". Koden virker kun én gang og i 10 minutter.")}</p>
      <div class="devcode" id="devcode" aria-label="${esc(T("Kode"))}">${esc(pretty)}</div>
      <p class="hint" id="devleft" role="status"></p>
      ${qr ? `<div class="qrbox" aria-hidden="true">${qr}</div><p class="hint">${T("Eller tryk på \"Scan QR-kode\" på den nye enheds velkomstside, og hold kameraet mod koden her. Det virker også i en app på hjemmeskærmen.")}</p>` : ""}
      <div class="dlg-actions"><button class="btn" data-act="close">${T("Luk")}</button><span class="grow"></span>
        <button class="btn" data-act="copy" data-text="${esc(url)}">${T("Kopiér link")}</button>
        <button class="btn" data-act="device-code">${T("Ny kode")}</button>
        <button class="btn primary" data-act="copy" data-text="${esc(code)}">${T("Kopiér kode")}</button></div></div>`;
    if (!$("#dlg").open) $("#dlg").showModal();
    clearInterval(devTimer);
    const end = Date.now() + (r.expires_in || 600) * 1000;
    const tick = () => {
      const el = $("#devleft"); if (!el || !$("#devcode")) { clearInterval(devTimer); return; }
      const left = Math.max(0, Math.round((end - Date.now()) / 1000));
      el.textContent = left ? T("Gælder i {t}", { t: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` }) : T("Koden er udløbet. Tryk på Ny kode.");
      if (!left) clearInterval(devTimer);
    };
    tick(); devTimer = setInterval(tick, 1000);
  }
  async function loadDevices() {
    const box = $("#devlist"); if (!box) return;
    try {
      const rows = await q(sb.rpc("my_devices"));
      box.innerHTML = rows.map((d) => `<div class="prow"><div class="who"><b>${esc(d.is_main ? T("Første enhed") : d.label || T("Enhed"))}</b>${d.is_this ? ` <span class="tag">${T("denne enhed")}</span>` : ""}<div class="sub">${d.created_at ? esc(T("tilføjet {date}", { date: fmtDate(d.created_at) })) : ""}</div></div>
        <div class="acts">${d.is_main ? "" : `<button class="btn small danger" data-act="remove-device" data-id="${d.id}">${T("Fjern")}</button>`}</div></div>`).join("");
    } catch { box.innerHTML = ""; }
  }
  async function doJoinCode(code) {
    root().innerHTML = `<div class="center"><div class="card panel"><div class="spinner"></div><p class="lead">${T("Åbner din kode …")}</p></div></div>`;
    try {
      const r = await q(sb.rpc("redeem_device_code", { p_code: code, p_label: deviceLabel() }));
      if (!r.ok) throw new Error(r.error || "Koden er ugyldig eller udløbet");
      history.replaceState(null, "", location.pathname + location.search + "#/");
      toast(T("Velkommen!"));
      await route();
    } catch (e) {
      root().innerHTML = `<div class="center"><div class="langpos">${langSelect()}</div><div class="card panel">${sealHtml(100)}<h1>${T("Koden virker ikke")}</h1><p class="err" role="alert">${esc(nice(e))}</p><p class="lead">${T("Lav en ny kode på den enhed, hvor du allerede er logget ind (Indstillinger → Enheder).")}</p><button class="btn primary wide" data-act="home">${T("Til forsiden")}</button></div></div>`;
    }
  }


  // Tolk et indsat eller scannet link/en kode og gå videre. Returnerer false, hvis det ikke ligner noget fra Voeu.
  function goFromText(raw) {
    raw = String(raw || "").trim();
    const cm = raw.match(/#\/code\/([A-Za-z0-9]+)/);
    if (cm) { location.hash = "#/code/" + cm[1]; return true; }
    if (/^[A-Za-z0-9][A-Za-z0-9\s-]{7,15}$/.test(raw) && !/^[0-9a-f]{32,}$/i.test(raw)) { location.hash = "#/code/" + raw.replace(/[^A-Za-z0-9]/g, ""); return true; }
    const g = raw.match(/#\/g\/([^\s?#/]+)/);
    if (g) { location.hash = "#/g/" + encodeURIComponent(g[1]); return true; }
    const m = raw.match(/#\/join\/([^\s?#/]+)/) || raw.match(/([0-9a-f]{32,})/i);
    if (!m) return false;
    location.hash = "#/join/" + encodeURIComponent(m[1]);
    return true;
  }

  /* --- Scan QR-kode med kameraet --- */
  let scanStream = null, scanRaf = 0;
  const stopScan = () => {
    cancelAnimationFrame(scanRaf); scanRaf = 0;
    if (scanStream) { scanStream.getTracks().forEach((t) => t.stop()); scanStream = null; }
  };
  const loadScript = (src) => new Promise((res, rej) => { const el = document.createElement("script"); el.src = src; el.onload = res; el.onerror = rej; document.head.appendChild(el); });
  async function openScanner() {
    $("#dlg").innerHTML = `<div class="card dlg"><h3>${T("Scan QR-kode")}</h3>
      <p class="hint">${T("Hold kameraet mod QR-koden på den anden enhed. Den laver du under Indstillinger → Enheder.")}</p>
      <div class="scanbox"><video id="scan-video" playsinline muted autoplay></video><div class="scanframe"></div></div>
      <p class="err" id="scan-err" role="alert"></p>
      <div class="dlg-actions"><span class="grow"></span><button class="btn" data-act="close">${T("Annullér")}</button></div></div>`;
    $("#dlg").showModal();
    const err = $("#scan-err");
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("nocam");
      if (!window.jsQR) await loadScript("vendor/jsqr.js");
      scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
    } catch { err.textContent = T("Kameraet kan ikke bruges. Tillad kamera i indstillingerne, eller skriv koden i stedet."); return; }
    const video = $("#scan-video");
    video.srcObject = scanStream;
    try { await video.play(); } catch {}
    const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
    let last = 0;
    const tick = (t) => {
      if (!scanStream) return;
      scanRaf = requestAnimationFrame(tick);
      if (t - last < 100 || video.readyState < 2 || !video.videoWidth) return;
      last = t;
      const k = Math.min(1, 480 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * k); canvas.height = Math.round(video.videoHeight * k);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const hit = window.jsQR(img.data, img.width, img.height);
      if (!hit || !hit.data) return;
      const text = hit.data;
      if (/#\/(code|join|g)\//.test(text)) {
        stopScan(); $("#dlg").close();
        goFromText(text);
      } else { err.textContent = T("Det er ikke en QR-kode fra Voeu."); }
    };
    scanRaf = requestAnimationFrame(tick);
  }

  /* ---------- Mine data (indsigt og portabilitet) ---------- */
  async function exportMyData() {
    const me = personById(S.me.person_id) || {};
    let fb = [];
    try { fb = (await q(sb.from("feedback").select("message,status,created_at"))) || []; } catch {}
    const titleOf = (id) => (S.wishes.find((w) => w.id === id) || {}).title || "";
    const k = (x) => T(x);   // nøglerne i filen følger sproget
    const data = {
      [k("eksporteret")]: new Date().toISOString(),
      [k("familie")]: S.family.name,
      [k("person")]: { [k("navn")]: me.name || S.me.person_name, [k("rolle")]: kindLabel(S.me.kind), [k("ejer")]: !!S.me.is_owner, [k("foedselsdag")]: me.birthday || null },
      [k("enheds_id")]: S.uid,
      [k("mine_oensker")]: S.wishes.filter((w) => (S.subjects.get(w.id) || []).includes(S.me.person_id))
        .map((w) => ({ [k("titel")]: w.title, [k("link")]: w.url, [k("billede")]: w.image, [k("pris_kr")]: w.price, [k("note")]: w.note, [k("favorit")]: w.is_favorite, [k("oprettet")]: w.created_at })),
      [k("mine_reservationer")]: S.claims.filter((c) => c.by_person_id === S.me.person_id)
        .map((c) => ({ [k("oenske")]: titleOf(c.wish_id), [k("status")]: c.status === "bought" ? T("købt") : T("reserveret"), [k("opdateret")]: c.updated_at })),
      [k("mine_forslag")]: fb.map((f) => ({ [k("tekst")]: f.message, [k("status")]: f.status, [k("sendt")]: f.created_at })),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = T("voeu-mine-data.json");
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(T("Dine data er hentet ✓"));
  }

  /* ---------- Forslag til forbedringer ---------- */
  function openFeedback() {
    $("#dlg").innerHTML = `<form class="card dlg" data-form="feedback">
      <h3>${T("Forslag til forbedringer")}</h3>
      <p>${T("Hvad kunne gøre Voeu bedre? Skriv frit: en idé, noget der driller, eller noget du savner.")}</p>
      <label>${T("Dit forslag")}<textarea name="message" rows="6" maxlength="2000" required minlength="3" placeholder="${esc(T("Fx: Det ville være fedt, hvis …"))}"></textarea></label>
      <p class="hint">${T("Dit navn og din familie sendes med, så vi kan spørge ind, hvis noget er uklart.")}</p>
      <p class="err" data-err></p>
      <div class="dlg-actions"><span class="grow"></span><button type="button" class="btn" data-act="close">${T("Annullér")}</button><button type="submit" class="btn primary">${T("Send")}</button></div>
    </form>`;
    $("#dlg").showModal();
    $("#dlg [name=message]").focus();
  }
  async function sendFeedback(form) {
    const message = form.message.value.trim();
    const row = await q(sb.from("feedback").insert({ message, family_id: S.fid || null }).select("id").single());
    $("#dlg").close();
    toast(T("Tak for dit forslag! 🙏"));
    // Giv besked til ejeren af appen (valgfrit; virker kun hvis den er sat op på serveren)
    try {
      const { data: { session } } = await sb.auth.getSession();
      fetch("/api/feedback-notify", { method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ id: row.id }) }).catch(() => {});
    } catch {}
  }

  function showLink(title, token, who, self) {
    const url = `${location.origin}${location.pathname}#/join/${token}`;
    $("#dlg").innerHTML = `<div class="card dlg"><h3>${esc(title)}</h3>
      <p>${self ? T("Gem dette link et sikkert sted, hvor kun du kan komme til det. Det virker <b>kun én gang</b>, men udløber ikke. Åbner du det på en ny enhed, bliver den enhed dig.")
        : T("Send dette link til {who}. Det virker <b>kun én gang</b> og udløber om 14 dage. Den, der åbner det, bliver {who2} på sin enhed.", { who: `<b>${esc(who)}</b>`, who2: esc(who) })}</p>
      <div class="mono" id="linkbox">${esc(url)}</div>
      <div class="dlg-actions"><button class="btn" data-act="close">${T("Luk")}</button><span class="grow"></span>
        ${navigator.share ? `<button class="btn" data-act="share" data-text="${esc(url)}">${T("Del …")}</button>` : ""}
        <button class="btn primary" data-act="copy" data-text="${esc(url)}">${T("Kopiér link")}</button></div></div>`;
    $("#dlg").showModal();
  }

  /* ---------- Super admin (support) ---------- */
  async function renderAdmin() {
    const isAdmin = await q(sb.rpc("is_platform_admin"));
    S.feedback = isAdmin ? ((await q(sb.rpc("admin_list_feedback"))) || []) : [];
    if (!isAdmin) {
      root().innerHTML = `<div class="center"><div class="card panel">${sealHtml(100)}<h1>Ingen adgang</h1><button class="btn primary wide" data-act="home">Til forsiden</button></div></div>`;
      return;
    }
    root().innerHTML = `<div class="page"><div class="pagehead"><button class="iconbtn" data-act="home" aria-label="Tilbage">←</button><h1>Support</h1><span class="grow"></span>${sealHtml(44, false)}</div>
      <section class="card section"><h2>Find person</h2>
        <form data-form="admin-find"><label>Familie- eller personnavn<input name="q" type="text" minlength="2" required></label><p class="err" data-err></p><button class="btn primary" type="submit">Søg</button></form>
        <div id="admin-results" class="rows"></div>
        <p class="hint">Alle søgninger og nye links logges.</p>
      </section>
      <section class="card section" id="fb-section"><h2>Forslag fra brugerne</h2><div id="fb-body">${feedbackHtml()}</div></section></div>`;
  }

  function feedbackHtml() {
    const rows = S.feedback || [];
    return `<div class="rows">${rows.map((r) => `<div class="prow" style="align-items:flex-start"><div class="who"><b>${esc(r.person_name || "Ukendt")}</b> <span class="sub">· ${esc(r.family_name || "ingen familie")} · ${esc(String(r.created_at).slice(0, 10))}</span>
          <div style="white-space:pre-wrap;margin-top:4px">${esc(r.message)}</div></div>
          <div class="acts" style="flex-direction:column">${["ny", "laest", "faerdig"].map((st) => `<button class="btn small ${r.status === st ? "primary" : ""}" data-act="fb-status" data-id="${r.id}" data-status="${st}">${{ ny: "Ny", laest: "Læst", faerdig: "Færdig" }[st]}</button>`).join("")}</div></div>`).join("") || '<p class="hint">Ingen forslag endnu.</p>'}</div>
      ${rows.length ? '<div><button class="btn small" data-act="fb-copy">Kopiér alle forslag</button></div>' : ""}`;
  }

  /* ---------- Hændelser ---------- */
  document.addEventListener("error", (e) => {
    const t = e.target;
    if (t && t.tagName === "IMG" && t.classList.contains("thumb")) {
      const ph = document.createElement("div");
      ph.className = "thumb ph"; ph.textContent = "🎁";
      t.replaceWith(ph);
    }
  }, true);

  $("#dlg").addEventListener("close", stopScan);

  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const act = el.dataset.act, id = el.dataset.id;
    switch (act) {
      case "reload": return location.reload();
      case "home": if ($("#dlg").open) $("#dlg").close(); if (location.hash && location.hash !== "#/") location.hash = "#/"; else route(); return;
      case "settings": location.hash = "#/settings"; return;
      case "share-page": location.hash = "#/share"; return;
      case "close": return $("#dlg").close();
      case "tab": S.tab = id; ls.set("voeu_tab_" + S.fid, id); return renderHome();
      case "new-wish": return openWishDialog(null);
      case "edit-wish": return openWishDialog(S.wishes.find((w) => w.id === id));
      case "del-wish": {
        const w = S.wishes.find((x) => x.id === $("#dlg form").dataset.id);
        if (!w || !confirm(T('Slet "{title}"?', { title: w.title }))) return;
        await attempt(async () => { await q(sb.from("wishes").delete().eq("id", w.id)); $("#dlg").close(); await refresh(); });
        return;
      }
      case "fav": {
        const w = S.wishes.find((x) => x.id === id);
        return setClaim(async () => { await q(sb.from("wishes").update({ is_favorite: !w.is_favorite }).eq("id", id).select("id")); });
      }
      case "claim": return setClaim(() => q(sb.from("claims").insert({ wish_id: id, status: "reserved" })));
      case "bought": return setClaim(() => q(sb.from("claims").update({ status: "bought" }).eq("wish_id", id).select("wish_id")));
      case "unclaim": return setClaim(() => q(sb.from("claims").delete().eq("wish_id", id)));
      case "copy":
        try { await navigator.clipboard.writeText(el.dataset.text); toast(T("Kopieret ✓")); }
        catch { prompt(T("Kopiér herfra:"), el.dataset.text); }
        return;
      case "share": try { await navigator.share({ url: el.dataset.text, title: "Voeu" }); } catch {} return;
      case "invite": {
        const p = personById(id);
        const token = await attempt(() => q(sb.rpc("create_invite", { p_person_id: id })));
        if (token) showLink(id === S.me.person_id ? T("Gendannelseslink") : T("Invitationslink"), token, id === S.me.person_id ? T("dig") : p.name, id === S.me.person_id);
        return;
      }
      case "admin-invite": {
        const token = await attempt(() => q(sb.rpc("admin_create_invite", { p_person_id: id })));
        if (token) showLink("Nyt magisk link", token, el.dataset.name);
        return;
      }
      case "del-person":
        if (!confirm(T("Fjern {name}? Alle deres ønsker og reservationer slettes også.", { name: el.dataset.name }))) return;
        return setClaim(() => q(sb.from("people").delete().eq("id", id)));
      case "edit-person": return openProfileDialog(id);
      case "export-data": return attempt(exportMyData);
      case "logout": return openLogoutDialog();
      case "install": return doInstall();
      case "scan": return openScanner();
      case "device-code": return attempt(() => openDeviceDialog());
      case "remove-device": { if (!confirm(T("Fjern enheden? Den mister adgangen."))) return; await attempt(() => q(sb.rpc("remove_device", { p_id: id }))); return loadDevices(); }
      case "ideas": return openIdeasDialog();
      case "idea-has": return attempt(() => saveIdeaFeedback(Number(id), "has"));
      case "idea-no": { const it = IDEAS.items[Number(id)]; it.st = it.st === "ask" ? "open" : "ask"; return paintIdeas(); }
      case "idea-reason": { const it = IDEAS.items[Number(id)]; const t = $(`#idea-text-${id}`); if (t) it.text = t.value; it.code = it.code === el.dataset.code ? null : el.dataset.code; return paintIdeas(); }
      case "idea-cancel": { const it = IDEAS.items[Number(id)]; it.st = "open"; it.code = null; it.text = ""; return paintIdeas(); }
      case "idea-save": { const it = IDEAS.items[Number(id)]; const t = $(`#idea-text-${id}`); return attempt(() => saveIdeaFeedback(Number(id), "irrelevant", it.code, t ? t.value : "")); }
      case "idea-undo": {
        const it = IDEAS.items[Number(id)];
        const ok = await attempt(() => q(sb.from("idea_feedback").delete().eq("id", it.id)).then(() => true));
        if (ok) { it.st = "open"; it.code = null; it.text = ""; IDEAS.mem = Math.max(0, IDEAS.mem - 1); paintIdeas(); }
        return;
      }
      case "idea-mem": return attempt(openIdeaMemory);
      case "idea-mem-del": { await attempt(() => q(sb.from("idea_feedback").delete().eq("id", id))); return attempt(openIdeaMemory); }
      case "idea-mem-clear": {
        const cur = personById(S.tab);
        if (!confirm(T("Ryd alt for {name}", { name: cur.name }) + "?")) return;
        await attempt(() => q(sb.from("idea_feedback").delete().eq("person_id", cur.id)));
        return attempt(openIdeaMemory);
      }
      case "idea-mem-back": return openIdeasDialog(true);
      case "ideas-go": return fetchIdeas();
      case "idea-add": { const title = el.dataset.title; openWishDialog(null); $("#dlg [name=title]").value = title; return; }
      case "film-next": return filmShow(filmI + 1, true);
      case "film-go": return filmShow(Number(id), true);
      case "logout-confirm": return doLogout();
      case "recovery-link": {
        const token = await attempt(() => q(sb.rpc("create_invite", { p_person_id: S.me.person_id })));
        if (token) {
          const url = `${location.origin}${location.pathname}#/join/${token}`;
          $("#logout-link").innerHTML = `<div class="mono" id="recovery-url">${esc(url)}</div>
            <div class="dlg-actions" style="margin-top:8px"><button class="btn primary" data-act="copy" data-text="${esc(url)}">${T("Kopiér link")}</button></div>
            <p class="hint">${T("Gem linket et sikkert sted. Det virker kun én gang, og et nyt link erstatter dette.")}</p>`;
        }
        return;
      }
      case "leave-family":
        if (!confirm(T("Forlad familien og slet dine oplysninger? Det kan ikke fortrydes. Du skal have et nyt link for at komme tilbage."))) return;
        await attempt(async () => { await q(sb.rpc("leave_family", { p_family_id: S.fid })); ls.set("voeu_fid", ""); S.fid = null; location.hash = "#/"; toast(T("Du har forladt familien")); await route(); });
        return;
      case "feedback": return openFeedback();
      case "del-share":
        if (!confirm(T("Slet linket? Nye gæster kan ikke bruge det. Dem, der allerede er med, beholder deres adgang."))) return;
        await attempt(async () => { await q(sb.rpc("delete_share_link", { p_id: id })); await loadGuestLink(); renderShare(); toast(T("Linket er slettet")); });
        return;
      case "fb-status": {
        await attempt(async () => {
          await q(sb.rpc("admin_set_feedback_status", { p_id: id, p_status: el.dataset.status }));
          S.feedback = (await q(sb.rpc("admin_list_feedback"))) || [];
          const body = $("#fb-body"); if (body) body.innerHTML = feedbackHtml();   // kun listen opdateres, så søgeresultater bliver stående
        });
        return;
      }
      case "fb-copy": {
        const rows = S.feedback || [];
        const text = rows.map((r) => `- [${r.status}] ${r.person_name || "?"} (${r.family_name || "?"}), ${String(r.created_at).slice(0, 10)}: ${r.message}`).join("\n");
        try { await navigator.clipboard.writeText(text); toast("Alle forslag er kopieret ✓"); } catch { prompt("Kopiér herfra:", text); }
        return;
      }
      case "rotate-guest":
        if (!confirm(T("Lav et nyt gæstelink? Det gamle virker ikke mere til nye gæster. De, der allerede er med, beholder adgangen."))) return;
        await attempt(async () => { S.guestToken = await q(sb.rpc("rotate_guest_link", { p_family_id: S.fid })); renderShare(); toast(T("Nyt link lavet ✓")); });
        return;
      case "del-event": return setClaim(() => q(sb.from("events").delete().eq("id", id)));
      case "delete-family": {
        const name = prompt(T("Skriv familiens navn ({name}) for at slette ALT. Det kan ikke fortrydes.", { name: S.family.name }));
        if (name === null) return;
        if (name.trim() !== S.family.name) return toast(T("Navnet passede ikke. Intet er slettet."), true);
        await attempt(async () => { await q(sb.rpc("delete_family", { p_family_id: S.fid })); ls.set("voeu_fid", ""); location.hash = "#/"; await route(); });
        return;
      }
    }
  });

  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.change === "lang") {
      if (!LANGS[t.value]) return;
      ls.set("voeu_lang", t.value); LANG = t.value; document.documentElement.lang = LANG;
      route();
      return;
    }
    if (t.dataset.change === "ideas-toggle") {
      const on = t.checked;
      attempt(() => q(sb.from("families").update({ ideas_enabled: on }).eq("id", S.fid).select("id")))
        .then((ok) => { if (ok === undefined) t.checked = !on; else S.family.ideas_enabled = on; });
      return;
    }
    if (t.dataset.change === "family") { ls.set("voeu_fid", t.value); S.fid = t.value; S.tab = null; route(); }
    if (t.dataset.change === "event") {
      const p = personById(S.tab);
      if (!p) return;
      const prev = p.countdown_event_id;
      p.countdown_event_id = t.value || null;
      const b = $("#countdown"); if (b) { b.dataset.sig = ""; paintCountdown(); }
      attempt(() => q(sb.from("people").update({ countdown_event_id: t.value || null }).eq("id", p.id).select("id")))
        .then((ok) => { if (ok === undefined) { p.countdown_event_id = prev; const bb = $("#countdown"); if (bb) { bb.dataset.sig = ""; paintCountdown(); } } });
    }
  });

  document.addEventListener("submit", async (e) => {
    const f = e.target.closest("[data-form]");
    if (!f) return;
    e.preventDefault();
    const err = f.querySelector("[data-err]");
    const fail = (m) => { if (err) err.textContent = m; };
    if (err) err.textContent = "";
    const kind = f.dataset.form;
    try {
      if (kind === "create-family") {
        const fid = await q(sb.rpc("create_family", { p_family_name: f.family.value, p_my_name: f.me.value }));
        ls.set("voeu_fid", fid);
        return route();
      }
      if (kind === "my-profile" || kind === "profile") {
        const pid = kind === "profile" ? f.dataset.id : S.me.person_id;
        await saveProfile(pid, f.name.value.trim(), f.birthday ? f.birthday.value : "");
        if (kind === "profile") $("#dlg").close();
        await loadMemberships(); await loadFamily();
        toast(T("Gemt ✓"));
        return renderSettings();
      }
      if (kind === "feedback") return sendFeedback(f);
      if (kind === "new-share") {
        await q(sb.rpc("create_share_link", { p_family_id: S.fid, p_scope_person_id: f.person.value }));
        await loadGuestLink(); renderShare(); toast(T("Linket er oprettet ✓"));
        return;
      }
      if (kind === "guest-join") {
        const r = await q(sb.rpc("join_as_guest", { p_token: f.dataset.token, p_name: f.name.value }));
        ls.set("voeu_fid", r.family_id);
        history.replaceState(null, "", location.pathname + location.search + "#/");
        toast(T("Velkommen!"));
        return route();
      }
      if (kind === "paste-link") {
        if (!goFromText(f.link.value.trim())) return fail(T("Det ligner ikke et link fra Voeu."));
        return;
      }
      if (kind === "wish") return saveWish(f);
      if (kind === "add-person") {
        const p = await q(sb.from("people").insert({ family_id: S.fid, name: f.name.value.trim(), kind: f.kind.value, birthday: f.birthday.value || null }).select("id").single());
        if (f.birthday.value && f.kind.value !== "guest") {
          await sb.from("events").insert({ family_id: S.fid, name: `Fødselsdag – ${f.name.value.trim()}`, kind: "birthday", event_date: f.birthday.value, person_id: p.id, recurring: true });
        }
        await loadFamily(); return renderSettings();
      }
      if (kind === "add-event") {
        await q(sb.from("events").insert({ family_id: S.fid, name: f.name.value.trim(), kind: "custom", event_date: f.date.value, recurring: f.rec.checked }));
        await loadFamily(); return renderSettings();
      }
      if (kind === "rename-family") {
        await q(sb.from("families").update({ name: f.name.value.trim() }).eq("id", S.fid).select("id"));
        await loadFamily(); toast(T("Gemt ✓")); return renderSettings();
      }
      if (kind === "admin-find") {
        const rows = await q(sb.rpc("admin_find", { p_query: f.q.value }));
        $("#admin-results").innerHTML = rows.length ? rows.map((r) =>
          `<div class="prow"><div class="who"><b>${esc(r.person_name)}</b><div class="sub">${esc(r.family_name)} · ${KIND_DA[r.kind]}${r.is_owner ? " · ejer" : ""}${r.kind === "child" ? "" : r.claimed ? " · har enhed" : " · ingen enhed"}</div></div>
           <div class="acts">${r.kind !== "child" ? `<button class="btn small" data-act="admin-invite" data-id="${r.person_id}" data-name="${esc(r.person_name)}">Nyt magisk link</button>` : ""}</div></div>`).join("")
          : '<p class="hint">Ingen fundet.</p>';
      }
    } catch (e2) { fail(nice(e2)); }
  });

  boot();
})();
