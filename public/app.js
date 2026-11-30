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
  const kr = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " kr.";
  const genitive = (name) => (/[sxz]$/i.test(name) ? name + "'" : name + "s");
  const KIND = { adult: "Voksen", child: "Barn", guest: "Gæst" };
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
    if (/row-level security|permission denied/i.test(m)) return "Det har du ikke ret til.";
    if (/duplicate key/i.test(m)) return "Det findes allerede.";
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "Ingen forbindelse. Prøv igen.";
    if (/schema cache|Could not find the function|relation .* does not exist|PGRST20\d/i.test(m)) return "Databasen er ikke sat helt op endnu. Kør SQL-filerne i supabase-mappen (se README), og prøv igen.";
    return m;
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
  const personName = (id) => (personById(id) || {}).name || "ukendt";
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
      q(sb.from("families").select("id,name").eq("id", fid)),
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
  const renderLoading = () => { root().innerHTML = '<div class="center"><div class="spinner" aria-label="Indlæser"></div></div>'; };
  function renderFatal(msg) {
    root().innerHTML = `<div class="center"><div class="card panel"><div class="brand" style="text-align:center">Voeu</div><p class="lead">Noget gik galt.</p><p class="err" role="alert">${esc(msg)}</p><button class="btn primary wide" data-act="reload">Prøv igen</button></div></div>`;
  }

  /* --- Velkomst: opret familie eller brug link --- */
  function renderWelcome() {
    root().innerHTML = `
      <div class="center"><div class="card panel">
        <div class="brand" style="text-align:center">Voeu<i>✦</i></div>
        <h1>Velkommen</h1>
        <p class="lead">Ønskelister for hele familien. Ingen login, ingen reklamer.</p>
        <form data-form="create-family">
          <label>Familiens navn<input name="family" type="text" maxlength="80" required placeholder="Fx Familien Hansen"></label>
          <label>Dit navn<input name="me" type="text" maxlength="60" required placeholder="Fx Maria"></label>
          <p class="err" data-err></p>
          <button class="btn primary wide" type="submit">Opret familie</button>
          <p class="legal">Ved at oprette en familie accepterer du <a href="vilkaar.html" target="_blank" rel="noopener">vilkårene</a>. Læs <a href="privatliv.html" target="_blank" rel="noopener">privatlivspolitikken</a>.</p>
        </form>
        <div class="split">eller</div>
        <form data-form="paste-link">
          <label>Har du fået et link?<input name="link" type="text" placeholder="Indsæt linket her" autocomplete="off"></label>
          <p class="err" data-err></p>
          <button class="btn wide" type="submit">Brug linket</button>
        </form>
      </div></div>`;
  }

  async function doJoin(token) {
    root().innerHTML = '<div class="center"><div class="card panel"><div class="spinner"></div><p class="lead">Åbner dit link …</p></div></div>';
    try {
      const r = await q(sb.rpc("claim_invite", { p_token: token }));
      ls.set("voeu_fid", r.family_id);
      history.replaceState(null, "", location.pathname + location.search + "#/");
      toast("Velkommen!");
      await route();
    } catch (e) {
      root().innerHTML = `<div class="center"><div class="card panel"><div class="brand" style="text-align:center">Voeu</div><h1>Linket virker ikke</h1><p class="err" role="alert">${esc(nice(e))}</p><p class="lead">Bed den, der inviterede dig, om et nyt link.</p><button class="btn primary wide" data-act="home">Til forsiden</button></div></div>`;
    }
  }

  /* --- Gæstelink: skriv dit navn og bliv gæst --- */
  async function renderGuestJoin(token) {
    root().innerHTML = '<div class="center"><div class="card panel"><div class="spinner"></div></div></div>';
    let info;
    try { info = await q(sb.rpc("guest_link_info", { p_token: token })); }
    catch (e) {
      root().innerHTML = `<div class="center"><div class="card panel"><div class="brand" style="text-align:center">Voeu</div><h1>Linket virker ikke</h1><p class="err" role="alert">${esc(nice(e))}</p><p class="lead">Bed den, der delte det, om et nyt link.</p><button class="btn primary wide" data-act="home">Til forsiden</button></div></div>`;
      return;
    }
    if (info.already_member) {
      const r = await q(sb.rpc("join_as_guest", { p_token: token, p_name: "" }));
      ls.set("voeu_fid", r.family_id);
      history.replaceState(null, "", location.pathname + location.search + "#/");
      return route();
    }
    root().innerHTML = `<div class="center"><div class="card panel">
      <div class="brand" style="text-align:center">Voeu<i>✦</i></div>
      <h1>Hej!</h1>
      <p class="lead">${info.scope_name
        ? `Du er inviteret til <b>${esc(genitive(info.scope_name))} ønskeliste</b> i familien <b>${esc(info.family_name)}</b>. Her kan du se listen og reservere gaver.`
        : `Du er inviteret til <b>${esc(info.family_name)}</b>. Her kan du se ønskelisterne og reservere gaver.`}</p>
      <form data-form="guest-join" data-token="${esc(token)}">
        <label>Hvad hedder du?<input name="name" type="text" maxlength="60" required autocomplete="given-name" placeholder="Fx Mormor"></label>
        <p class="hint">Dit navn vises, når du reserverer en gave, så de andre kan se, hvem der køber den.</p>
        <p class="err" data-err></p>
        <button class="btn primary wide" type="submit">Åbn ønskelisterne</button>
        <p class="legal">Du accepterer <a href="vilkaar.html" target="_blank" rel="noopener">vilkårene</a>. Læs <a href="privatliv.html" target="_blank" rel="noopener">privatlivspolitikken</a>.</p>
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
      ? `<select class="famsel" aria-label="Skift familie" data-change="family">${S.memberships.map((m) => `<option value="${m.family_id}" ${m.family_id === S.fid ? "selected" : ""}>${esc(m.family_name)}</option>`).join("")}</select>`
      : esc(S.family.name);
    const mine = cur && cur.id === S.me.person_id;
    const wishes = cur ? sortedWishes(cur.id) : [];
    root().innerHTML = `
      <header class="top">
        <div class="topbar">
          <span class="brand">Voeu<i>✦</i></span>
          <div class="topacts">
            ${isAdult() ? `<button class="sharebtn" data-act="share-page" aria-label="Del ønskelisterne">${SHARE}<span>Del</span></button>` : ""}
            <button class="me" data-act="settings" aria-label="Indstillinger for ${esc(S.me.person_name)}"><span class="who">${esc(S.me.person_name)}</span>${GEAR}</button>
          </div>
        </div>
        <h1 class="famtitle">${switcher}</h1>
        <div id="countdown" class="countdown"></div>
        <nav class="tabs" role="tablist" aria-label="Personer">${tabs}</nav>
      </header>
      <section class="card sheet">
        <div class="sheet-head">
          <h2>${cur ? esc(genitive(cur.name)) + " ønsker" : "Ønsker"}</h2>
          ${isAdult() && cur ? '<button class="btn primary" data-act="new-wish">+ Nyt ønske</button>' : ""}
        </div>
        ${mine ? '<p class="note">🤫 Her skjules, hvad der er reserveret eller købt, så det kan blive en overraskelse.</p>' : ""}
        <ul class="wishes">${wishes.map(wishRow).join("")}</ul>
        ${wishes.length ? "" : `<p class="empty">${cur ? "Her er endnu ingen ønsker." : "Her er ingen personer endnu."}</p>`}
      </section>
      <div class="foot"><button class="link" data-act="feedback">💡 Forslag til forbedringer</button>
        <p class="legal"><a href="privatliv.html" target="_blank" rel="noopener">Privatliv</a> · <a href="vilkaar.html" target="_blank" rel="noopener">Vilkår</a> · <button class="link" data-act="logout">Log ud</button></p></div>`;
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
        ${w.is_favorite ? '<div class="toptag">★ Favorit</div>' : ""}
        <div class="wtitle">${esc(w.title)}${w.url ? '<span class="go">↗</span>' : ""}</div>
        ${meta ? `<div class="wmeta">${meta}</div>` : ""}
        ${others.length ? `<span class="shared">Fælles med ${others.map(esc).join(" &amp; ")}</span>` : ""}
      </div>`;
    const main = w.url
      ? `<a class="main" href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
      : `<div class="main">${inner}</div>`;

    let side = "";
    if (iAmSubject) {
      side = '<div class="status-line" title="Status er skjult for dig, så gaven kan blive en overraskelse">🤫</div>';
    } else if (!c) {
      side = `<button class="pill" data-act="claim" data-id="${w.id}">Jeg køber den</button>`;
    } else {
      const who = personName(c.by_person_id);
      const canChange = c.by_person_id === S.me.person_id || isAdult();
      const label = bought ? "Købt" : "Reserveret";
      side = `<div class="status-line">${label} af ${esc(who)}${canChange ? `<button class="linkbtn" data-act="unclaim" data-id="${w.id}">fortryd</button>` : ""}</div>`;
      if (!bought && canChange) side = `<button class="pill buy" data-act="bought" data-id="${w.id}">Markér købt</button>` + side;
    }
    const tools = isAdult()
      ? `<div class="adm"><button class="tool star ${w.is_favorite ? "on" : ""}" data-act="fav" data-id="${w.id}" title="${w.is_favorite ? "Fjern som favorit" : "Markér som favorit"}" aria-label="${w.is_favorite ? "Fjern som favorit" : "Markér som favorit"}: ${esc(w.title)}">${w.is_favorite ? "★" : "☆"}</button><button class="tool" data-act="edit-wish" data-id="${w.id}" title="Redigér" aria-label="Redigér ${esc(w.title)}">✎</button></div>`
      : "";
    const sq = encodeURIComponent(w.title);
    const cmp = bought ? "" : `<div class="cmp">Sammenlign pris: <a href="https://www.pricerunner.dk/results?q=${sq}" target="_blank" rel="noopener noreferrer">Pricerunner</a> · <a href="https://www.google.com/search?tbm=shop&amp;hl=da&amp;gl=dk&amp;q=${sq}" target="_blank" rel="noopener noreferrer">Google</a></div>`;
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
      ? `<select aria-label="Vælg nedtælling for listen" data-change="event"><option value="" ${p.countdown_event_id ? "" : "selected"}>Standard (${esc(dflt.e.name)})</option>${list.map((x) => `<option value="${x.e.id}" ${x.e.id === p.countdown_event_id ? "selected" : ""}>${esc(x.e.name)}</option>`).join("")}</select>`
      : esc(ch.e.name);
    const now = new Date();
    let ms = ch.at - now;
    if (ms <= 0) { box.innerHTML = `<div class="cd-today">${esc(ch.e.name)} er i dag 🎉</div>`; return; }
    const d = Math.floor(ms / 864e5); ms -= d * 864e5;
    const h = Math.floor(ms / 36e5); ms -= h * 36e5;
    const mi = Math.floor(ms / 6e4); ms -= mi * 6e4;
    const s = Math.floor(ms / 1e3);
    const u = (n, l) => `<div class="cd"><span class="n">${n}</span><span class="l">${l}</span></div>`;
    // Undgå at nulstille <select> mens den er åben
    const sig = `${S.tab}|${ch.e.id}|${list.length}|${canPick}`;
    if (box.dataset.sig !== sig) {
      box.dataset.sig = sig;
      box.innerHTML = `${u("", "dage")}${u("", "timer")}${u("", "min")}${u("", "sek")}<div class="cd-cap">til ${sel}</div>`;
    }
    const ns = box.querySelectorAll(".n");
    [d, h, mi, s].forEach((v, i) => { ns[i].textContent = v; });
    box.querySelectorAll(".l")[0].textContent = d === 1 ? "dag" : "dage";
    box.querySelectorAll(".l")[1].textContent = h === 1 ? "time" : "timer";
  }

  /* ---------- Ønske-dialog (voksne) ---------- */
  function openWishDialog(w) {
    const subj = w ? (S.subjects.get(w.id) || []) : [S.tab];
    const people = listPeople();
    $("#dlg").innerHTML = `<form class="card dlg" data-form="wish" data-id="${w ? w.id : ""}">
        <h3>${w ? "Redigér ønske" : "Nyt ønske"}</h3>
        <label>Link til købsside<input name="url" type="url" inputmode="url" placeholder="https://…" value="${esc(w ? w.url || "" : "")}"></label>
        <p class="hint" data-meta></p>
        <label>Hvad ønskes?<input name="title" type="text" maxlength="200" required value="${esc(w ? w.title : "")}"></label>
        <div class="row2">
          <label>Pris i kr. (valgfri)<input name="price" type="number" min="0" step="any" inputmode="numeric" placeholder="299" value="${w && w.price ? w.price : ""}"></label>
          <label>Billede-link (valgfri)<input name="image" type="url" placeholder="https://…" value="${esc(w ? w.image || "" : "")}"></label>
        </div>
        <label>Note (størrelse, farve …)<input name="note" type="text" maxlength="300" value="${esc(w ? w.note || "" : "")}"></label>
        <label class="chk"><input name="fav" type="checkbox" ${w && w.is_favorite ? "checked" : ""}> ★ Favorit (vises øverst på listen)</label>
        <fieldset><legend>Hvem ønsker det? (flere = fælles ønske)</legend>
          <div class="checks">${people.map((p) => `<label><input type="checkbox" name="who" value="${p.id}" ${subj.includes(p.id) ? "checked" : ""}> ${esc(p.name)}</label>`).join("")}</div>
        </fieldset>
        <p class="err" data-err></p>
        <div class="dlg-actions">
          ${w ? '<button type="button" class="btn danger" data-act="del-wish">Slet</button>' : ""}
          <span class="grow"></span>
          <button type="button" class="btn" data-act="close">Annullér</button>
          <button type="submit" class="btn primary">Gem</button>
        </div></form>`;
    $("#dlg").showModal();
    const url = $("#dlg [name=url]");
    let last = w && w.url ? w.url : "";
    const grab = async () => {
      const u = url.value.trim();
      if (!/^https?:\/\//i.test(u) || u === last) return;
      last = u;
      const hint = $("#dlg [data-meta]");
      hint.textContent = "Henter titel og billede …";
      try {
        const { data: { session } } = await sb.auth.getSession();
        const res = await fetch(`${CFG.metaEndpoint}?url=${encodeURIComponent(u)}`, { headers: { Authorization: `Bearer ${session.access_token}` } });
        const m = await res.json();
        if (!res.ok) throw new Error(m.error || "Fejl");
        const f = $("#dlg form");
        if (m.title && !f.title.value) f.title.value = m.title;
        if (m.image && !f.image.value) f.image.value = m.image;
        if (m.price && !f.price.value) f.price.value = m.price;
        if (m.note && !f.note.value) f.note.value = m.note;
        hint.textContent = m.title ? "Fandt oplysninger – ret til, hvis noget er forkert." : "Kunne ikke læse siden. Skriv titlen selv.";
      } catch { hint.textContent = "Kunne ikke læse siden. Skriv titlen selv."; }
    };
    url.addEventListener("change", grab);
    url.addEventListener("paste", () => setTimeout(grab, 50));
    if (!w) url.focus();
  }

  async function saveWish(form) {
    const id = form.dataset.id;
    const who = [...form.querySelectorAll("[name=who]:checked")].map((c) => c.value);
    const err = form.querySelector("[data-err]");
    if (!who.length) { err.textContent = "Vælg mindst én person."; return; }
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
  function renderShare() {
    const owner = S.me.is_owner;
    if (!S.guestToken) {
      root().innerHTML = '<div class="center"><div class="card panel"><div class="brand" style="text-align:center">Voeu</div><p class="err" role="alert">Kunne ikke hente delelinkene. Prøv igen.</p><button class="btn primary wide" data-act="home">Til forsiden</button></div></div>';
      return;
    }
    const guests = S.people.filter((p) => p.kind === "guest").map((p) => {
      const scope = p.sees_all ? "ser alle lister" : "ser kun " + (S.guestLists.filter((g) => g.guest_id === p.id).map((g) => personName(g.list_id)).join(", ") || "ingen lister");
      return `<div class="prow"><div class="who"><b>${esc(p.name)}</b><div class="sub">Gæst · ${esc(scope)}</div></div><div class="acts">
        ${owner ? `<button class="btn small danger" data-act="del-person" data-id="${p.id}" data-name="${esc(p.name)}">Fjern</button>` : ""}</div></div>`;
    }).join("");
    root().innerHTML = `
      <div class="page">
        <div class="pagehead"><button class="iconbtn" data-act="home" aria-label="Tilbage">←</button><h1>Del</h1></div>
        <p class="lead" style="color:var(--ink-soft)">Del ønskelisterne med familie og venner. Gæster kan se og reservere, men ikke redigere.</p>
        <section class="card section"><h2>Del med gæster</h2>
          <h3 style="font-size:1.2rem">Hele familien</h3>
          <p>Gæsten kan se alle lister og reservere gaver. De kan ikke redigere noget.</p>
          <div class="mono">${esc(guestUrl())}</div>
          <div class="dlg-actions">
            <button class="btn primary" data-act="copy" data-text="${esc(guestUrl())}">Kopiér link</button>
            ${navigator.share ? `<button class="btn" data-act="share" data-text="${esc(guestUrl())}">Del …</button>` : ""}
            <span class="grow"></span>
            ${owner ? '<button class="btn small" data-act="rotate-guest">Lav nyt link</button>' : ""}
          </div>
          <h3 style="font-size:1.2rem;margin-top:8px">Kun én liste</h3>
          <p>Giv en gæst adgang til kun én persons ønskeliste. Gæsten ser ikke de andre lister.</p>
          <div class="rows">${S.shareLinks.map((l) => `<div class="prow"><div class="who"><b>${esc(genitive(personName(l.scope_person_id)))} liste</b></div><div class="acts">
              <button class="btn small" data-act="copy" data-text="${esc(shareUrl(l.token))}">Kopiér link</button>
              ${navigator.share ? `<button class="btn small" data-act="share" data-text="${esc(shareUrl(l.token))}">Del …</button>` : ""}
              <button class="btn small danger" data-act="del-share" data-id="${l.id}">Slet</button></div></div>`).join("") || '<p class="hint">Ingen links til enkelte lister endnu.</p>'}</div>
          <form data-form="new-share">
            <label>Lav et link til<select class="field" name="person">${listPeople().map((p) => `<option value="${p.id}">${esc(genitive(p.name))} liste</option>`).join("")}</select></label>
            <p class="err" data-err></p>
            <div><button class="btn primary" type="submit">Opret link</button></div>
          </form>
          <p class="hint">Kommer et link på afveje, kan det slettes. De, der allerede er med, beholder deres adgang og kan fjernes herunder under "Hvem har adgang".</p>
        </section>

        <section class="card section"><h2>Hvem har adgang</h2>
          <div class="rows">${guests || '<p class="hint">Ingen gæster endnu. Del et link ovenfor, så dukker de op her.</p>'}</div>
          ${owner ? '<p class="hint">Som ejer kan du fjerne en gæst. Så mister vedkommende adgangen.</p>' : ""}
        </section>

        <div style="text-align:center"><button class="link" data-act="home">Tilbage til ønskelisterne</button></div>
      </div>`;
  }

  /* ---------- Indstillinger ---------- */
  function renderSettings() {
    const owner = S.me.is_owner, adult = isAdult();
    const people = S.people.filter((p) => p.kind !== "guest").map((p) => {
      const canInvite = owner && p.kind !== "child";
      const sub = `${KIND[p.kind]}${p.is_owner ? " · ejer" : ""}${p.kind === "child" ? "" : p.claimed_at ? " · har enhed" : " · ikke inviteret endnu"}${p.birthday ? " · født " + fmtDate(p.birthday) : ""}${p.kind === "guest" && adult ? (p.sees_all ? " · ser alle lister" : " · ser kun " + (S.guestLists.filter((g) => g.guest_id === p.id).map((g) => personName(g.list_id)).join(", ") || "ingen lister")) : ""}`;
      return `<div class="prow"><div class="who"><b>${esc(p.name)}</b><div class="sub">${sub}</div></div><div class="acts">
        ${canEditPerson(p) && p.id !== S.me.person_id ? `<button class="btn small" data-act="edit-person" data-id="${p.id}">Redigér</button>` : ""}
        ${canInvite ? `<button class="btn small" data-act="invite" data-id="${p.id}">${p.claimed_at ? "Nyt link" : "Invitér"}</button>` : ""}
        ${owner && !p.is_owner ? `<button class="btn small danger" data-act="del-person" data-id="${p.id}" data-name="${esc(p.name)}">Fjern</button>` : ""}</div></div>`;
    }).join("");
    const events = S.events.slice().sort((a, b) => a.event_date.localeCompare(b.event_date)).map((e) =>
      `<div class="prow"><div class="who"><b>${esc(e.name)}</b><div class="sub">${esc(fmtDate(e.event_date))}${e.recurring ? " · gentages hvert år" : ""}</div></div>
       <div class="acts">${adult ? `<button class="btn small danger" data-act="del-event" data-id="${e.id}">Fjern</button>` : ""}</div></div>`).join("");
    root().innerHTML = `
      <div class="page">
        <div class="pagehead"><button class="iconbtn" data-act="home" aria-label="Tilbage">←</button><h1>Indstillinger</h1></div>

        <section class="card section"><h2>Mig</h2>
          <p>Du er <b>${esc(S.me.person_name)}</b> i <b>${esc(S.family.name)}</b> (${KIND[S.me.kind].toLowerCase()}${owner ? ", ejer" : ""}).</p>
          <form data-form="my-profile">
            <div class="row2">
              <label>Dit navn<input name="name" type="text" maxlength="60" required value="${esc(S.me.person_name)}"></label>
              ${S.me.kind !== "guest" ? `<label>Din fødselsdag<input name="birthday" type="date" value="${esc((personById(S.me.person_id) || {}).birthday ? String(personById(S.me.person_id).birthday).slice(0, 10) : "")}"></label>` : ""}
            </div>
            <p class="err" data-err></p>
            <div><button class="btn" type="submit">Gem</button></div>
          </form>
          <p class="hint">Enheds-id (giv det kun til support, hvis du bliver bedt om det):</p>
          <div class="mono">${esc(S.uid)}</div>
          <div><button class="btn small" data-act="copy" data-text="${esc(S.uid)}">Kopiér enheds-id</button></div>
          <div><button class="btn small danger" data-act="logout">Log ud af denne enhed</button></div>
        </section>



        ${S.me.kind !== "guest" ? `<section class="card section"><h2>Personer</h2>
          <div class="rows">${people}</div>
          ${adult ? `<form data-form="add-person" class="rows">
            <h3 style="font-size:1.2rem">Tilføj person</h3>
            <label>Navn<input name="name" type="text" maxlength="60" required></label>
            <div class="row2">
              <label>Rolle<select class="field" name="kind"><option value="child">Barn (ingen enhed)</option>${owner ? '<option value="adult">Voksen (får eget link)</option>' : ""}</select></label>
              <label>Fødselsdag (valgfri)<input name="birthday" type="date"></label>
            </div>
            <p class="err" data-err></p>
            <button class="btn primary" type="submit">Tilføj</button>
          </form>` : ""}
        </section>

        <section class="card section"><h2>Anledninger</h2>
          <div class="rows">${events || '<p class="hint">Ingen anledninger.</p>'}</div>
          ${adult ? `<form data-form="add-event">
            <h3 style="font-size:1.2rem">Tilføj anledning</h3>
            <div class="row2"><label>Navn<input name="name" type="text" maxlength="80" required placeholder="Fx Bryllupsdag"></label>
            <label>Dato<input name="date" type="date" required></label></div>
            <label class="chk"><input name="rec" type="checkbox" checked> Gentages hvert år</label>
            <p class="err" data-err></p>
            <button class="btn primary" type="submit">Tilføj</button>
          </form>` : ""}
        </section>` : ""}

        ${owner ? `<section class="card section"><h2>Familie</h2>
          <form data-form="rename-family"><label>Familiens navn<input name="name" type="text" maxlength="80" required value="${esc(S.family.name)}"></label>
            <p class="err" data-err></p><div><button class="btn" type="submit">Gem navn</button></div></form>
          <div><button class="btn small" data-act="invite" data-id="${S.me.person_id}">Gendannelseslink til mig selv</button>
            <p class="hint" style="margin-top:6px">Gem linket et sikkert sted. Mister du din telefon, kan du åbne det på en ny enhed. Det virker kun én gang.</p></div>
          <div><button class="btn small danger" data-act="delete-family">Slet familien og alle data</button></div>
        </section>` : ""}

        <section class="card section"><h2>Privatliv og mine data</h2>
          <p>Du kan altid hente en kopi af de oplysninger, Voeu har om dig${owner ? "" : ", eller forlade familien og få dem slettet"}.</p>
          <div class="dlg-actions">
            <button class="btn" data-act="export-data">Hent mine data</button>
            ${owner ? "" : '<button class="btn danger" data-act="leave-family">Forlad familien og slet mine data</button>'}
          </div>
          ${owner ? '<p class="hint">Som ejer kan du slette hele familien og alle data under "Familie" ovenfor.</p>' : '<p class="hint">Når du forlader familien, fjernes dit navn, dine egne ønsker og dine forslag. Dine reservationer bliver stående som "ukendt", så andre ikke køber det samme.</p>'}
          <p class="hint"><a href="privatliv.html" target="_blank" rel="noopener">Privatlivspolitik</a> · <a href="vilkaar.html" target="_blank" rel="noopener">Vilkår</a></p>
        </section>

        <section class="card section"><h2>Forslag til forbedringer</h2>
          <p>Mangler du noget, eller er noget besværligt? Skriv det her, så kommer det med på listen over idéer.</p>
          <div><button class="btn" data-act="feedback">💡 Send et forslag</button></div>
        </section>

        <div style="text-align:center"><button class="link" data-act="home">Tilbage til ønskelisterne</button></div>
      </div>`;
  }

  /* ---------- Profil: navn og fødselsdag ---------- */
  const fmtDate = (d) => {
    const [y, m, day] = String(d).slice(0, 10).split("-").map(Number);
    return `${day}. ${["januar", "februar", "marts", "april", "maj", "juni", "juli", "august", "september", "oktober", "november", "december"][m - 1]}${y > 1900 ? " " + y : ""}`;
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
      <h3>Redigér ${esc(p.name)}</h3>
      <label>Navn<input name="name" type="text" maxlength="60" required value="${esc(p.name)}"></label>
      ${p.kind !== "guest" ? `<label>Fødselsdag<input name="birthday" type="date" value="${esc(p.birthday ? String(p.birthday).slice(0, 10) : "")}"></label>
      <p class="hint">Fødselsdagen bliver til en anledning med nedtælling.</p>` : ""}
      <p class="err" data-err></p>
      <div class="dlg-actions"><span class="grow"></span><button type="button" class="btn" data-act="close">Annullér</button><button type="submit" class="btn primary">Gem</button></div>
    </form>`;
    $("#dlg").showModal();
  }

  /* ---------- Log ud ---------- */
  // Der er ingen adgangskode: efter log ud er enheden ny og ukendt og kan kun komme ind igen med et link.
  function openLogoutDialog() {
    const owner = S.me && S.me.is_owner;
    const kind = S.me && S.me.kind;
    const msg = owner
      ? "Når du logger ud, har denne enhed ikke længere adgang. Du kommer kun ind igen med et personligt <b>gendannelseslink</b>. Lav og gem det først."
      : kind === "adult"
        ? "Når du logger ud, har denne enhed ikke længere adgang. Du skal bruge et <b>nyt personligt link fra ejeren</b> for at komme ind igen."
        : "Når du logger ud, kan du komme ind igen med gæstelinket, men som en ny gæst. Vil du i stedet slette dine oplysninger, så vælg <i>Forlad familien</i> under Indstillinger.";
    $("#dlg").innerHTML = `<div class="card dlg"><h3>Log ud?</h3>
      <p>${msg}</p>
      ${owner ? '<div id="logout-link"><button class="btn" data-act="recovery-link">Lav gendannelseslink</button></div>' : ""}
      <div class="dlg-actions"><span class="grow"></span><button class="btn" data-act="close">Annullér</button><button class="btn danger" data-act="logout-confirm">Log ud</button></div></div>`;
    $("#dlg").showModal();
  }
  async function doLogout() {
    try { await sb.auth.signOut(); } catch {}
    try { Object.keys(localStorage).filter((k) => k.startsWith("voeu_")).forEach((k) => localStorage.removeItem(k)); } catch {}
    location.hash = "#/";
    location.reload();
  }

  /* ---------- Mine data (indsigt og portabilitet) ---------- */
  async function exportMyData() {
    const me = personById(S.me.person_id) || {};
    let fb = [];
    try { fb = (await q(sb.from("feedback").select("message,status,created_at"))) || []; } catch {}
    const titleOf = (id) => (S.wishes.find((w) => w.id === id) || {}).title || "";
    const data = {
      eksporteret: new Date().toISOString(),
      familie: S.family.name,
      person: { navn: me.name || S.me.person_name, rolle: KIND[S.me.kind], ejer: !!S.me.is_owner, foedselsdag: me.birthday || null },
      enheds_id: S.uid,
      mine_oensker: S.wishes.filter((w) => (S.subjects.get(w.id) || []).includes(S.me.person_id))
        .map((w) => ({ titel: w.title, link: w.url, billede: w.image, pris_kr: w.price, note: w.note, favorit: w.is_favorite, oprettet: w.created_at })),
      mine_reservationer: S.claims.filter((c) => c.by_person_id === S.me.person_id)
        .map((c) => ({ oenske: titleOf(c.wish_id), status: c.status === "bought" ? "købt" : "reserveret", opdateret: c.updated_at })),
      mine_forslag: fb.map((f) => ({ tekst: f.message, status: f.status, sendt: f.created_at })),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "voeu-mine-data.json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast("Dine data er hentet ✓");
  }

  /* ---------- Forslag til forbedringer ---------- */
  function openFeedback() {
    $("#dlg").innerHTML = `<form class="card dlg" data-form="feedback">
      <h3>Forslag til forbedringer</h3>
      <p>Hvad kunne gøre Voeu bedre? Skriv frit: en idé, noget der driller, eller noget du savner.</p>
      <label>Dit forslag<textarea name="message" rows="6" maxlength="2000" required minlength="3" placeholder="Fx: Det ville være fedt, hvis …"></textarea></label>
      <p class="hint">Dit navn og din familie sendes med, så vi kan spørge ind, hvis noget er uklart.</p>
      <p class="err" data-err></p>
      <div class="dlg-actions"><span class="grow"></span><button type="button" class="btn" data-act="close">Annullér</button><button type="submit" class="btn primary">Send</button></div>
    </form>`;
    $("#dlg").showModal();
    $("#dlg [name=message]").focus();
  }
  async function sendFeedback(form) {
    const message = form.message.value.trim();
    const row = await q(sb.from("feedback").insert({ message, family_id: S.fid || null }).select("id").single());
    $("#dlg").close();
    toast("Tak for dit forslag! 🙏");
    // Giv besked til ejeren af appen (valgfrit; virker kun hvis den er sat op på serveren)
    try {
      const { data: { session } } = await sb.auth.getSession();
      fetch("/api/feedback-notify", { method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ id: row.id }) }).catch(() => {});
    } catch {}
  }

  function showLink(title, token, who) {
    const url = `${location.origin}${location.pathname}#/join/${token}`;
    $("#dlg").innerHTML = `<div class="card dlg"><h3>${esc(title)}</h3>
      <p>Send dette link til <b>${esc(who)}</b>. Det virker <b>kun én gang</b> og udløber om 14 dage. Den, der åbner det, bliver ${esc(who)} på sin enhed.</p>
      <div class="mono" id="linkbox">${esc(url)}</div>
      <div class="dlg-actions"><button class="btn" data-act="close">Luk</button><span class="grow"></span>
        ${navigator.share ? `<button class="btn" data-act="share" data-text="${esc(url)}">Del …</button>` : ""}
        <button class="btn primary" data-act="copy" data-text="${esc(url)}">Kopiér link</button></div></div>`;
    $("#dlg").showModal();
  }

  /* ---------- Super admin (support) ---------- */
  async function renderAdmin() {
    const isAdmin = await q(sb.rpc("is_platform_admin"));
    S.feedback = isAdmin ? ((await q(sb.rpc("admin_list_feedback"))) || []) : [];
    if (!isAdmin) {
      root().innerHTML = `<div class="center"><div class="card panel"><div class="brand" style="text-align:center">Voeu</div><h1>Ingen adgang</h1><button class="btn primary wide" data-act="home">Til forsiden</button></div></div>`;
      return;
    }
    root().innerHTML = `<div class="page"><div class="pagehead"><button class="iconbtn" data-act="home" aria-label="Tilbage">←</button><h1>Support</h1></div>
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
        if (!w || !confirm(`Slet "${w.title}"?`)) return;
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
        try { await navigator.clipboard.writeText(el.dataset.text); toast("Kopieret ✓"); }
        catch { prompt("Kopiér herfra:", el.dataset.text); }
        return;
      case "share": try { await navigator.share({ url: el.dataset.text, title: "Voeu" }); } catch {} return;
      case "invite": {
        const p = personById(id);
        const token = await attempt(() => q(sb.rpc("create_invite", { p_person_id: id })));
        if (token) showLink(id === S.me.person_id ? "Gendannelseslink" : "Invitationslink", token, id === S.me.person_id ? "dig" : p.name);
        return;
      }
      case "admin-invite": {
        const token = await attempt(() => q(sb.rpc("admin_create_invite", { p_person_id: id })));
        if (token) showLink("Nyt magisk link", token, el.dataset.name);
        return;
      }
      case "del-person":
        if (!confirm(`Fjern ${el.dataset.name}? Alle deres ønsker og reservationer slettes også.`)) return;
        return setClaim(() => q(sb.from("people").delete().eq("id", id)));
      case "edit-person": return openProfileDialog(id);
      case "export-data": return attempt(exportMyData);
      case "logout": return openLogoutDialog();
      case "logout-confirm": return doLogout();
      case "recovery-link": {
        const token = await attempt(() => q(sb.rpc("create_invite", { p_person_id: S.me.person_id })));
        if (token) {
          const url = `${location.origin}${location.pathname}#/join/${token}`;
          $("#logout-link").innerHTML = `<div class="mono" id="recovery-url">${esc(url)}</div>
            <div class="dlg-actions" style="margin-top:8px"><button class="btn primary" data-act="copy" data-text="${esc(url)}">Kopiér link</button></div>
            <p class="hint">Gem linket et sikkert sted. Det virker kun én gang, og et nyt link erstatter dette.</p>`;
        }
        return;
      }
      case "leave-family":
        if (!confirm("Forlad familien og slet dine oplysninger? Det kan ikke fortrydes. Du skal have et nyt link for at komme tilbage.")) return;
        await attempt(async () => { await q(sb.rpc("leave_family", { p_family_id: S.fid })); ls.set("voeu_fid", ""); S.fid = null; location.hash = "#/"; toast("Du har forladt familien"); await route(); });
        return;
      case "feedback": return openFeedback();
      case "del-share":
        if (!confirm("Slet linket? Nye gæster kan ikke bruge det. Dem, der allerede er med, beholder deres adgang.")) return;
        await attempt(async () => { await q(sb.rpc("delete_share_link", { p_id: id })); await loadGuestLink(); renderShare(); toast("Linket er slettet"); });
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
        if (!confirm("Lav et nyt gæstelink? Det gamle virker ikke mere til nye gæster. De, der allerede er med, beholder adgangen.")) return;
        await attempt(async () => { S.guestToken = await q(sb.rpc("rotate_guest_link", { p_family_id: S.fid })); renderShare(); toast("Nyt link lavet ✓"); });
        return;
      case "del-event": return setClaim(() => q(sb.from("events").delete().eq("id", id)));
      case "delete-family": {
        const name = prompt(`Skriv familiens navn (${S.family.name}) for at slette ALT. Det kan ikke fortrydes.`);
        if (name === null) return;
        if (name.trim() !== S.family.name) return toast("Navnet passede ikke. Intet er slettet.", true);
        await attempt(async () => { await q(sb.rpc("delete_family", { p_family_id: S.fid })); ls.set("voeu_fid", ""); location.hash = "#/"; await route(); });
        return;
      }
    }
  });

  document.addEventListener("change", (e) => {
    const t = e.target;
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
        toast("Gemt ✓");
        return renderSettings();
      }
      if (kind === "feedback") return sendFeedback(f);
      if (kind === "new-share") {
        await q(sb.rpc("create_share_link", { p_family_id: S.fid, p_scope_person_id: f.person.value }));
        await loadGuestLink(); renderShare(); toast("Linket er oprettet ✓");
        return;
      }
      if (kind === "guest-join") {
        const r = await q(sb.rpc("join_as_guest", { p_token: f.dataset.token, p_name: f.name.value }));
        ls.set("voeu_fid", r.family_id);
        history.replaceState(null, "", location.pathname + location.search + "#/");
        toast("Velkommen!");
        return route();
      }
      if (kind === "paste-link") {
        const raw = f.link.value.trim();
        const g = raw.match(/#\/g\/([^\s?#/]+)/);
        if (g) { location.hash = "#/g/" + encodeURIComponent(g[1]); return; }
        const m = raw.match(/#\/join\/([^\s?#/]+)/) || raw.match(/([0-9a-f]{32,})/i);
        if (!m) return fail("Det ligner ikke et link fra Voeu.");
        location.hash = "#/join/" + encodeURIComponent(m[1]);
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
        await loadFamily(); toast("Gemt ✓"); return renderSettings();
      }
      if (kind === "admin-find") {
        const rows = await q(sb.rpc("admin_find", { p_query: f.q.value }));
        $("#admin-results").innerHTML = rows.length ? rows.map((r) =>
          `<div class="prow"><div class="who"><b>${esc(r.person_name)}</b><div class="sub">${esc(r.family_name)} · ${KIND[r.kind]}${r.is_owner ? " · ejer" : ""}${r.kind === "child" ? "" : r.claimed ? " · har enhed" : " · ingen enhed"}</div></div>
           <div class="acts">${r.kind !== "child" ? `<button class="btn small" data-act="admin-invite" data-id="${r.person_id}" data-name="${esc(r.person_name)}">Nyt magisk link</button>` : ""}</div></div>`).join("")
          : '<p class="hint">Ingen fundet.</p>';
      }
    } catch (e2) { fail(nice(e2)); }
  });

  boot();
})();
