/* KUN TIL TEST. Erstatter vendor/supabase.js i testbrowseren.
 * Efterligner den lille del af supabase-js, appen bruger, og sender hver forespørgsel til
 * test/server.mjs, som kører den mod en rigtig lokal Postgres med de rigtige adgangsregler (RLS). */
(function () {
  function uid() {
    let u = localStorage.getItem("shim_uid");
    return u || null;
  }
  async function send(body) {
    const res = await fetch("/__db", { method: "POST", headers: { "content-type": "application/json", "x-uid": uid() || "" }, body: JSON.stringify(body) });
    return res.json();
  }

  function Query(table) { this.table = table; this.filters = []; this.action = "select"; this.cols = null; this.ret = null; this.one = false; this.values = null; this.orderBy = null; }
  Query.prototype.select = function (c) { if (this.action === "select") this.cols = c || "*"; else this.ret = c || "*"; return this; };
  Query.prototype.insert = function (v) { this.action = "insert"; this.values = v; return this; };
  Query.prototype.update = function (v) { this.action = "update"; this.values = v; return this; };
  Query.prototype.delete = function () { this.action = "delete"; return this; };
  Query.prototype.order = function (c, o) { this.orderBy = { col: c, asc: !(o && o.ascending === false) }; return this; };
  Query.prototype.eq = function (c, v) { this.filters.push({ op: "eq", col: c, val: v }); return this; };
  Query.prototype.in = function (c, v) { this.filters.push({ op: "in", col: c, val: v }); return this; };
  Query.prototype.single = function () { this.one = true; return this; };
  Query.prototype.then = function (ok, bad) {
    return send({ kind: "table", table: this.table, action: this.action, cols: this.cols, ret: this.ret, one: this.one, values: this.values, filters: this.filters, orderBy: this.orderBy }).then(ok, bad);
  };

  function Rpc(name, args) { this.name = name; this.args = args || {}; }
  Rpc.prototype.then = function (ok, bad) { return send({ kind: "rpc", name: this.name, args: this.args }).then(ok, bad); };

  window.supabase = {
    createClient() {
      return {
        auth: {
          async getSession() {
            const u = uid();
            return { data: { session: u ? { access_token: "shim-" + u, user: { id: u } } : null } };
          },
          async signOut() { localStorage.removeItem("shim_uid"); return { error: null }; },
          async signInAnonymously() {
            const u = crypto.randomUUID();
            localStorage.setItem("shim_uid", u);
            return { data: { session: { access_token: "shim-" + u, user: { id: u } } }, error: null };
          },
        },
        from: (t) => new Query(t),
        rpc: (n, a) => new Rpc(n, a),
      };
    },
  };
})();
