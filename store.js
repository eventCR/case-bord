/*
 * store.js — データの保存と共有（Apps Script のサーバーに繋ぐ版）。
 * ログインは ID とパスワード。サーバーが確認し、権限（管理者・編集者・閲覧者）を決める。
 * 画面は、サーバーが返した権限に従って操作を出し分ける（本当の制限はサーバー側にある）。
 *
 * config.js の apiUrl が空のときは、data.js の架空サンプルを読み取り専用で出す。
 */
(function () {
  "use strict";
  const cfg = window.BOARD_CONFIG || {};
  const state = {
    mode: "connecting",              // connecting | remote | demo
    perms: { canWrite: false, isAdmin: false, isOwner: false },
    me: { id: null, name: "", role: "", scope: "all", person: null },
    search: false
  };
  const raw = { config: null, people: {}, items: {} };
  let handlers = {}, token = null, version = null, started = false, waiters = [], pollTimer = null, chain = Promise.resolve();
  const TOKEN_KEY = "board.token";

  const clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  const newId = function (prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); };

  function blankConfig(title) {
    return {
      meta: {
        title: title || "案件ボード", updated: new Date().toISOString().slice(0, 10), holidays: [],
        areas: [
          { id: "seisaku", color: "#4f5bd5", name: "制作物", stages: ["仕様", "構成", "デザイン", "入稿"], doneLabels: { 0: "提供済", 3: "入稿済" } },
          { id: "hacchu", color: "#b4540a", name: "発注物", stages: ["見積", "発注", "納品", "検収"], doneLabels: { 0: "見積済", 1: "発注済", 2: "納品済", 3: "検収済" } },
          { id: "shinko", color: "#0a7d8c", name: "進行", stages: ["着手", "調整", "確定"], doneLabels: {} },
          { id: "unei", color: "#6f7a1f", name: "運営", stages: ["着手", "調整", "確定"], doneLabels: {} },
          { id: "kaijo", color: "#8a3fc0", name: "会場", stages: ["着手", "調整", "確定"], doneLabels: {} }
        ]
      },
      events: [], materials: []
    };
  }

  function assemble() {
    const c = raw.config || {};
    return {
      meta: c.meta || null, events: c.events || [], materials: c.materials || [], access: c.access || {},
      people: clone(raw.people),
      items: Object.keys(raw.items).map(function (k) { return clone(raw.items[k]); })
        .sort(function (a, b) { return (a.no == null ? 9999 : a.no) - (b.no == null ? 9999 : b.no); })
    };
  }
  const emit = function () { handlers.onData(assemble(), { empty: !raw.config }); };

  /* ---------- ログイン（ID とパスワード） ---------- */
  function saveToken(t, keep) {
    try { localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(TOKEN_KEY); (keep ? localStorage : sessionStorage).setItem(TOKEN_KEY, t); } catch (e) { /* 保存できなくても動く */ }
  }
  function clearToken() { try { localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* 何もしない */ } }
  function savedToken() { try { return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY); } catch (e) { return null; } }

  async function post(body) {
    let res;
    try {
      const r = await fetch(cfg.apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
      res = await r.json();
    } catch (e) { const err = new Error("サーバーに繋がりません"); err.code = "network"; throw err; }
    if (res && res.ok) return res;
    const err = new Error((res && res.message) || "エラーが起きました");
    err.code = (res && res.code) || "error";
    throw err;
  }

  /** ログインする。成功すると、そのまま読み込みを始める。失敗したら、理由を持った Error を投げる。 */
  async function login(id, password, keep) {
    const r = await post({ action: "login", id: id, password: password });
    token = r.token;
    saveToken(token, keep !== false);
    started = false;
    await start();
  }
  async function logout() {
    try { if (token) await post({ token: token, action: "logout" }); } catch (e) { /* 通信できなくても、この端末の記録は消す */ }
    clearToken();
    location.reload();
  }
  async function changePassword(oldPassword, newPassword) {
    const r = await api("changePassword", { oldPassword: oldPassword, newPassword: newPassword });
    return r;
  }

  /* ---------- サーバー呼び出し ---------- */
  async function api(action, extra) {
    if (!token) { const e = new Error("ログインしてください"); e.code = "auth"; throw e; }
    try { return await post(Object.assign({ token: token, action: action }, extra || {})); }
    catch (err) {
      if (err.code === "auth") { clearToken(); handlers.onStatus && handlers.onStatus("expired"); }
      throw err;
    }
  }

  function applyLoad(r) {
    if (r.unchanged) return;
    version = r.version;
    raw.config = r.config || null;
    raw.people = r.people || {};
    raw.items = {};
    (r.items || []).forEach(function (it) { raw.items[it.id] = it; });
    state.perms = { isOwner: r.me.role === "admin", isAdmin: r.me.role === "admin", canWrite: r.me.role !== "viewer" };
    state.me = { id: r.me.id, name: r.me.name, role: r.me.role, scope: r.me.scope, person: r.me.person || null };
    state.mode = "remote";
    emit();
  }
  async function reload() { applyLoad(await api("load")); }

  async function start() {
    started = true;
    try {
      const r = await api("load");
      applyLoad(r);
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(async function () {
        if (document.visibilityState !== "visible") return;
        try { applyLoad(await api("load", { since: version })); handlers.onStatus && handlers.onStatus("ok"); }
        catch (e) { if (e.code === "network") handlers.onStatus && handlers.onStatus("offline"); }
      }, Math.max(10, cfg.pollSeconds || 30) * 1000);
    } catch (e) {
      started = false;
      if (e.code === "auth") { clearToken(); token = null; handlers.onStatus("signin"); }
      else if (e.code === "network") handlers.onStatus("error", e.message);
      else handlers.onStatus("error", e.message);
    }
  }

  async function init(h) {
    handlers = h;
    if (!cfg.apiUrl) {
      state.mode = "demo";
      state.perms = { canWrite: false, isAdmin: false, isOwner: false };
      handlers.onData(clone(window.BOARD_DATA), { demo: true });
      return;
    }
    token = savedToken();
    if (token) { await start(); return; }
    handlers.onStatus("signin");
  }

  /* ---------- 書き込み（先に画面へ反映し、失敗したら読み直す） ---------- */
  function write(fn) {
    const p = chain.catch(function () {}).then(fn);
    chain = p;
    return p.catch(async function (e) { try { await reload(); } catch (x) { /* 次の更新で直る */ } throw e; });
  }
  const setItem = function (item) { const c = clone(item); raw.items[c.id] = c; emit(); return write(function () { return api("setItem", { item: c }); }); };
  const deleteItem = function (id) { delete raw.items[id]; emit(); return write(function () { return api("deleteItem", { id: id }); }); };
  const setPerson = function (id, p) { const c = clone(p); raw.people[id] = c; emit(); return write(function () { return api("setPerson", { id: id, person: c }); }); };
  const deletePerson = function (id) { return write(function () { return api("deletePerson", { id: id }); }).then(reload); };
  const setConfig = function (cfgObj) { const c = clone(cfgObj); raw.config = c; emit(); return write(function () { return api("setConfig", { config: c }); }); };

  async function seed(demo, onProgress) {
    onProgress && onProgress(0, 1);
    await write(function () {
      return api("bulk", { config: { meta: demo.meta, events: demo.events, materials: demo.materials }, people: demo.people, items: demo.items });
    });
    await reload();
    onProgress && onProgress(1, 1);
  }

  const listUsers = function () { return api("listUsers").then(function (r) { return r.users; }); };
  const setUser = function (u) { return write(function () { return api("setUser", { user: u }); }); };
  const deleteUser = function (login) { return write(function () { return api("deleteUser", { login: login }); }); };
  const sendDigests = function (dry) { return api("sendDigests", { dry: !!dry }).then(function (r) { return r.sent; }); };

  window.BoardStore = {
    state: state, init: init, newId: newId, blankConfig: blankConfig,
    setItem: setItem, deleteItem: deleteItem, setPerson: setPerson, deletePerson: deletePerson, setConfig: setConfig,
    seed: seed, searchUsers: async function () { return []; }, profiles: async function () { return {}; },
    listUsers: listUsers, setUser: setUser, deleteUser: deleteUser, sendDigests: sendDigests,
    login: login, logout: logout, changePassword: changePassword
  };
})();
