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
    me: { id: null, name: "", role: "", scope: "all", person: null, projects: [] },
    projects: [],                    // 開ける案件（{id, name, archived}）
    project: null,                   // いま開いている案件の ID
    search: false
  };
  const raw = { config: null, people: {}, items: {}, files: [], rows: {} };
  let handlers = {}, token = null, version = null, started = false, waiters = [], pollTimer = null, chain = Promise.resolve();
  const TOKEN_KEY = "board.token", PROJECT_KEY = "board.project";

  const OLD_GAS = "Apps Script が古い版のままです。Code.gs と core-engine.gs を貼り替えて、新バージョンでデプロイしてください";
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
      people: clone(raw.people), files: clone(raw.files), rows: Object.keys(raw.rows).map(function (k) { return clone(raw.rows[k]); }),
      items: Object.keys(raw.items).map(function (k) { return clone(raw.items[k]); })
        .sort(function (a, b) { return (a.no == null ? 9999 : a.no) - (b.no == null ? 9999 : b.no); })
    };
  }
  const emit = function () { handlers.onData(assemble(), { noProject: !state.project }); };

  /* ---------- ログイン（ID とパスワード） ---------- */
  function savedProject() { try { return localStorage.getItem(PROJECT_KEY); } catch (e) { return null; } }
  function rememberProject(id) { try { if (id) localStorage.setItem(PROJECT_KEY, id); else localStorage.removeItem(PROJECT_KEY); } catch (e) { /* 保存できなくても動く */ } }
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
    if (res && /^不明な操作/.test(res.message || "")) res.message = "Apps Script が古い版のままです。Code.gs を貼り替えて、「デプロイを管理」から新バージョンでデプロイしてください。";
    const err = new Error((res && res.message) || "エラーが起きました");
    err.code = (res && res.code) || "error";
    if (res && Array.isArray(res.words)) err.words = res.words;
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
    state.projects = r.projects || state.projects;
    state.project = r.project || null;
    rememberProject(state.project);
    raw.config = r.config || null;
    raw.people = r.people || {};
    raw.files = r.files || [];
    raw.items = {};
    (r.items || []).forEach(function (it) { raw.items[it.id] = it; });
    raw.rows = {};
    (r.rows || []).forEach(function (x) { raw.rows[x.id] = x; });
    state.fill = r.canFill === true && r.canLink === true;
    state.rows = Array.isArray(r.rows);            // 備品・当日の画面が使えるか。false は、Code.gs が古い
    state.perms = { isOwner: r.me.role === "admin", isAdmin: r.me.role === "admin", canWrite: r.me.role !== "viewer" };
    state.me = { id: r.me.id, name: r.me.name, role: r.me.role, scope: r.me.scope, person: r.myPerson || null, projects: r.me.projects || [] };
    state.ai = r.ai === undefined ? null : !!r.ai; // サーバーに Gemini のキーがあるか。null は、Code.gs が古い
    state.mode = "remote";
    emit();
  }
  async function reload() { applyLoad(await api("load", { project: state.project })); }

  /** 案件を切り替える */
  async function switchProject(id) {
    state.project = id;
    version = null;
    applyLoad(await api("load", { project: id }));
  }

  async function start() {
    started = true;
    try {
      const r = await api("load", { project: state.project || savedProject() });
      applyLoad(r);
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(async function () {
        if (document.visibilityState !== "visible") return;
        try { applyLoad(await api("load", { project: state.project, since: version })); handlers.onStatus && handlers.onStatus("ok"); }
        catch (e) { if (e.code === "network") handlers.onStatus && handlers.onStatus("offline"); }
      }, Math.max(10, cfg.pollSeconds || 30) * 1000);
    } catch (e) {
      started = false;
      if (e.code === "auth") { clearToken(); token = null; handlers.onStatus("signin"); }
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
  const setItem = function (item) { const pj = state.project, c = clone(item); raw.items[c.id] = c; emit(); return write(function () { return api("setItem", { project: pj, item: c }); }); };
  /** 項目をまとめて保存する。管理者は一括、編集者は1件ずつ（サーバーの権限に合わせる）。 */
  function saveItems(list, onProgress) {
    const pj = state.project, items = clone(list);
    return write(async function () {
      if (state.perms.isAdmin) { await api("bulk", { project: pj, items: items }); return; }
      for (let i = 0; i < items.length; i++) { onProgress && onProgress(i + 1); await api("setItem", { project: pj, item: items[i] }); }
    }).then(reload);
  }
  /* ファイル：送る・読む・消す。中身はサーバーがドライブに保存し、ログインした人にだけ返す。 */
  const uploadFile = function (f) { const pj = state.project; return write(function () { return api("uploadFile", Object.assign({ project: pj }, f)); }); };
  const askGemini = function (head, body) { return api("askGemini", { project: state.project, head: head, body: body }).then(function (r) { return r.text; }); };
  const getFile = function (id) { return api("getFile", { project: state.project, id: id }); };
  const getThumbs = function (ids) { return api("getThumbs", { project: state.project, ids: ids }).then(function (r) { return r.thumbs; }); };
  const deleteFile = function (id) { const pj = state.project; return write(function () { return api("deleteFile", { project: pj, id: id }); }).then(reload); };
  const deleteItem = function (id) { const pj = state.project; delete raw.items[id]; emit(); return write(function () { return api("deleteItem", { project: pj, id: id }); }); };
  const setPerson = function (id, p) { const pj = state.project, c = clone(p); raw.people[id] = c; emit(); return write(function () { return api("setPerson", { project: pj, id: id, person: c }); }); };
  const deletePerson = function (id) { const pj = state.project; return write(function () { return api("deletePerson", { project: pj, id: id }); }).then(reload); };
  const setConfig = function (cfgObj) { const pj = state.project, c = clone(cfgObj); raw.config = c; emit(); return write(function () { return api("setConfig", { project: pj, config: c }); }); };

  /** 備品・当日の行を、書く・消す */
  const setRows = function (rows, del) {
    const pj = state.project, list = clone(rows || []);
    list.forEach(function (r) { raw.rows[r.id] = r; }); (del || []).forEach(function (id) { delete raw.rows[id]; });
    emit();
    return write(function () { return api("setRows", { project: pj, rows: list, del: del || [] }); });
  };
  /** 場所（納品先・返送先）を1つ足す。編集者も使える。場所の ID を返す */
  const addPlace = function (name) { const pj = state.project; return write(function () { return api("addPlace", { project: pj, place: { id: newId("pl"), name: name } }); }).then(function (r) { return reload().then(function () { return r.id; }); }); };

  /* ---------- 案件（管理者） ---------- */
  /** fill：ひな形の中身 { people, items, rows }。案件といっしょに、1回で書く */
  async function createProject(name, config, fill) {
    if (fill && state.fill === false) throw new Error(OLD_GAS);
    const r = await write(function () { return api("createProject", Object.assign({ name: name, config: config }, fill || {})); });
    await switchProject(r.id);
    if (fill && !r.filled) { const e = new Error("案件は作れましたが、ひな形の中身は入りませんでした。" + OLD_GAS); e.made = true; throw e; }
    return r.id;
  }
  const updateProject = function (id, patch) { return write(function () { return api("updateProject", Object.assign({ id: id }, patch)); }).then(reload); };
  const deleteProject = function (id) {
    return write(async function () {
      try { return await api("deleteProject", { id: id }); }
      catch (e) {                                       // 時間がかかって返事が切れただけのことがあるので、消えたかどうかを確かめる
        if (e.code !== "network") throw e;
        const r = await api("load", { project: null });
        if ((r.projects || []).some(function (p) { return p.id === id; })) throw new Error("まだ消えていません。少し待ってから、もう一度「削除」を押してください");
      }
    }).then(function () { if (state.project === id) state.project = null; return reload(); });
  };

  /** サンプルの案件を新しく作って、中身を入れる */
  async function seed(demo, onProgress) {
    onProgress && onProgress(0, 2);
    await createProject(demo.meta.title || "サンプル案件", { meta: demo.meta, events: demo.events, materials: demo.materials });
    onProgress && onProgress(1, 2);
    const pj = state.project;
    await write(function () { return api("bulk", { project: pj, config: { meta: demo.meta, events: demo.events, materials: demo.materials }, people: demo.people, items: demo.items }); });
    await reload();
    onProgress && onProgress(2, 2);
  }

  const listUsers = function () { return api("listUsers").then(function (r) { return r.users; }); };
  const setUser = function (u) { return write(function () { return api("setUser", { user: u }); }); };
  const renameUser = function (from, u) { return write(function () { return api("renameUser", { from: from, user: u }); }).then(reload); };
  const deleteUser = function (login) { return write(function () { return api("deleteUser", { login: login }); }); };
  const sendDigests = function (dry) { return api("sendDigests", { dry: !!dry }).then(function (r) { return r.sent; }); };

  window.BoardStore = {
    state: state, init: init, newId: newId, blankConfig: blankConfig,
    askGemini: askGemini, uploadFile: uploadFile, getFile: getFile, getThumbs: getThumbs, deleteFile: deleteFile,
    reload: reload, saveItems: saveItems, setItem: setItem, deleteItem: deleteItem, setPerson: setPerson, deletePerson: deletePerson, setConfig: setConfig, setRows: setRows, addPlace: addPlace,
    seed: seed, searchUsers: async function () { return []; }, profiles: async function () { return {}; },
    listUsers: listUsers, setUser: setUser, renameUser: renameUser, deleteUser: deleteUser, sendDigests: sendDigests,
    switchProject: switchProject, createProject: createProject, updateProject: updateProject, deleteProject: deleteProject,
    login: login, logout: logout, changePassword: changePassword
  };
})();
