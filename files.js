/*
 * files.js — ファイルのアップロードと表示。
 * 保存先は、Apps Script を持つアカウントのドライブ。公開リンクは作らず、ログインした人がサーバーを通して読む。中身の表示は preview.js。
 */
(function () {
  "use strict";
  let ctx = null, ui = null;
  const MAX = 10 * 1048576;                                   // サーバーの上限と同じ（1つ）
  const thumbs = {};                                          // 見本画像の控え { ファイルID: dataURL }
  const $ = function (id) { return document.getElementById(id); };
  const esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  };
  const sizeText = function (n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + "MB" : Math.max(1, Math.round(n / 1024)) + "KB"; };
  function init(c, editorUi) { ctx = c; ui = editorUi; }
  const list = function (test) { return (ctx.BASE.files || []).filter(test); };
  const canAdd = function () { return ctx.canWrite() && ctx.store.state.mode === "remote"; };

  /* ---------- アップロード ---------- */
  function readBase64(file) {
    return new Promise(function (ok, ng) {
      const r = new FileReader();
      r.onload = function () { ok(String(r.result).split(",")[1] || ""); };
      r.onerror = function () { ng(new Error("「" + file.name + "」を読み取れませんでした")); };
      r.readAsDataURL(file);
    });
  }
  async function makeThumb(file) {
    if (!/^image\//.test(file.type) || /svg/.test(file.type)) return null;
    try {
      const b = await createImageBitmap(file), k = Math.min(1, 240 / Math.max(b.width, b.height));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height);
      for (let q = 0.75; q > 0.2; q -= 0.2) { const d = c.toDataURL("image/jpeg", q); if (d.length < 39000) return d; }
    } catch (e) { /* 見本を作れない形式は、名前だけ出す */ }
    return null;
  }
  /** 大きさなどの問題があれば、その文を返す */
  function problem(file) {
    if (!file.size) return "「" + file.name + "」は、中身が空です";
    if (file.size > MAX) return "「" + file.name + "」は大きすぎます（1つ " + MAX / 1048576 + "MB まで。これは " + sizeText(file.size) + "）";
    return "";
  }
  /** 1つ送る。to は { kind, item, cat, id }。id が同じなら、送り直しても二重にならない。 */
  async function send(file, to) {
    const bad = problem(file);
    if (bad) throw new Error(bad);
    const thumb = await makeThumb(file), data = await readBase64(file), id = to.id || ctx.store.newId("f");
    await ctx.store.uploadFile({ id: id, kind: to.kind, item: to.item, cat: to.cat, name: file.name, type: file.type, data: data, thumb: thumb });
    if (thumb) thumbs[id] = thumb;
  }
  /** いくつか続けて送り、失敗したものの文をまとめて返す */
  async function sendAll(files, to, onProgress) {
    const errs = [];
    for (let i = 0; i < files.length; i++) {
      onProgress && onProgress(i + 1, files.length);
      try { await send(files[i], to); } catch (e) { errs.push(e.message.indexOf(files[i].name) >= 0 ? e.message : "「" + files[i].name + "」：" + e.message); }
    }
    try { await ctx.store.reload(); } catch (e) { /* 次の更新で直る */ }
    return errs;
  }

  /* ---------- 表示 ---------- */
  function tile(f) {
    const del = ctx.isAdmin() || (f.mine && ctx.canWrite());
    return '<div class="bf-tile"><button type="button" class="bf-open" data-bf="open" data-id="' + esc(f.id) + '" title="' + esc(f.name) + ' を表示">'
      + (f.thumb ? '<img alt="" data-thumb="' + esc(f.id) + '"' + (thumbs[f.id] ? ' src="' + esc(thumbs[f.id]) + '"' : "") + ">" : '<span class="bf-ext">' + esc((/\.([a-z0-9]{1,5})$/i.exec(f.name) || ["", "FILE"])[1].toUpperCase()) + "</span>")
      + '<span class="bf-name">' + esc(f.name) + '</span></button><span class="note">' + sizeText(f.size) + "</span>"
      + (del ? '<button type="button" class="btn ghost small danger" data-bf="del" data-id="' + esc(f.id) + '" aria-label="' + esc(f.name) + ' を削除">削除</button>' : "") + "</div>";
  }
  const addButton = function (attrs, label) { return '<label class="btn ghost small bf-add">' + label + '<input type="file" multiple class="bf-input" ' + attrs + "></label>"; };
  /** 項目の詳細に出す欄 */
  function itemSection(itemId) {
    const l = list(function (f) { return f.kind === "item" && f.item === itemId; });
    if (!l.length && !canAdd()) return "";
    return "<h4>ファイル</h4>" + (l.length ? '<div class="bf-grid">' + l.map(tile).join("") + "</div>" : '<p class="empty">ファイルはまだありません</p>')
      + (canAdd() ? '<div class="row">' + addButton('data-kind="item" data-item="' + esc(itemId) + '"', "＋ 画像・ファイルを追加") + "</div>" : "");
  }
  /** 共通資料の欄（分類ごと） */
  function materialSection(cat) {
    const l = list(function (f) { return f.kind === "material" && f.cat === cat; });
    return (l.length ? '<div class="bf-grid">' + l.map(tile).join("") + "</div>" : "")
      + (canAdd() && ctx.store.state.me.scope !== "assigned" ? addButton('data-kind="material" data-cat="' + esc(cat) + '"', "＋ ファイルを追加") : "");
  }
  const count = function (itemId) { return list(function (f) { return f.kind === "item" && f.item === itemId; }).length; };
  const materialCount = function () { return list(function (f) { return f.kind === "material"; }).length; };
  function minutesSection() {
    const l = list(function (f) { return f.kind === "minutes"; }).slice().reverse();
    return l.length ? '<details><summary class="note">保存した議事録（' + l.length + '件）</summary><div class="bf-grid">' + l.map(tile).join("") + "</div></details>" : "";
  }
  /** 画面に出ている見本画像を、まとめて読み込む */
  const asked = {};
  async function hydrate() {
    const ids = Array.prototype.map.call(document.querySelectorAll("img[data-thumb]:not([src])"), function (i) { return i.dataset.thumb; })
      .filter(function (id, i, a) { return !asked[id] && a.indexOf(id) === i; }).slice(0, 60);
    if (!ids.length) return;
    ids.forEach(function (id) { asked[id] = 1; });
    try {
      const r = await ctx.store.getThumbs(ids);
      Object.keys(r).forEach(function (id) { if (/^data:image\/jpeg;base64,/.test(r[id])) thumbs[id] = r[id]; });
    } catch (e) { /* 名前は出ているので、そのままにする */ }
    ids.forEach(function (id) { delete asked[id]; if (!thumbs[id]) asked[id] = 1; });
    document.querySelectorAll("img[data-thumb]:not([src])").forEach(function (i) { if (thumbs[i.dataset.thumb]) i.src = thumbs[i.dataset.thumb]; });
  }

  /* ---------- 開く・保存・削除 ---------- */
  let turn = 0;                                               // 読んでいる間に閉じたり、別のファイルを開いたりしたら、前のものは捨てる
  async function open(id) {
    const f = list(function (x) { return x.id === id; })[0];
    if (!f) return;
    const me = ++turn, urls = [];
    const keep = function (blob) { const u = URL.createObjectURL(blob); urls.push(u); return u; };
    let d = $("bf-view");
    if (!d) { d = document.createElement("dialog"); d.id = "bf-view"; document.body.appendChild(d); }
    d.innerHTML = '<div class="pv-head"><b class="bf-name"></b><a class="btn ghost small" data-pv="tab" target="_blank" hidden>別のタブで開く</a><button type="button" class="btn ghost small" data-bf="save" disabled>ダウンロード</button><button type="button" class="btn small" data-bf="close">閉じる</button></div><p class="note" data-pv="note" hidden></p><div data-pv="box" class="pv"><p class="pv-msg" role="status">読み込んでいます…</p></div>';
    const at = function (k) { return d.querySelector('[data-pv="' + k + '"]'); }, box = at("box"), note = at("note"), tab = at("tab"), save = d.querySelector('[data-bf="save"]');
    const say = function (t) { box.className = "pv"; box.innerHTML = '<p class="pv-msg" role="status"></p>'; box.firstChild.textContent = t; };
    d.querySelector("b").textContent = f.name; d.querySelector("b").title = f.name;
    d.onclose = function () { turn += 1; d.innerHTML = ""; setTimeout(function () { urls.forEach(function (u) { URL.revokeObjectURL(u); }); }, 10000); };
    if (!d.open) d.showModal();
    let r;
    try { r = await ctx.store.getFile(id); } catch (e) { if (me === turn) say("開けませんでした：" + (e.message || "")); return; }
    if (me !== turn) return;
    const bin = atob(r.data), a = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    save.disabled = false;
    save.onclick = function () { download(keep(new Blob([a], { type: "application/octet-stream" })), r.name); };
    const work = document.createElement("div");
    let out;
    try { out = await window.BoardPreview.show(work, { name: r.name, type: r.type, bytes: a }, keep); }
    catch (e) { if (me === turn) say((/[ぁ-ん]/.test(e.message || "") ? e.message : "中身を読み取れませんでした") + "。「ダウンロード」を押して、パソコンのアプリで開いてください。"); return; }
    if (me !== turn) { urls.forEach(function (u) { URL.revokeObjectURL(u); }); return; }
    if (!out) { say("この種類のファイル" + (/\.[a-z0-9]+$/i.test(r.name) ? "（" + r.name.split(".").pop() + "）" : "") + "は、画面の中では表示できません。「ダウンロード」を押して、パソコンのアプリで開いてください。"); return; }
    box.className = work.className; box.replaceChildren.apply(box, Array.from(work.childNodes));
    if (out.note) { note.textContent = out.note; note.hidden = false; }
    if (out.tab) { tab.href = out.tab; tab.hidden = false; }
  }
  function download(url, name) {
    const a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }
  async function remove(id) {
    const f = list(function (x) { return x.id === id; })[0];
    if (!f || !window.confirm("「" + f.name + "」を削除します。よろしいですか？")) return;
    try { await ctx.store.deleteFile(id); ctx.toast("削除しました"); refreshMinutes(); } catch (e) { ctx.toast("削除できませんでした：" + (e.message || "")); }
  }
  function refreshMinutes() { const m = $("mn-saved"); if (m) { m.innerHTML = minutesSection(); hydrate(); } }

  document.addEventListener("click", function (e) {
    const b = e.target.closest("[data-bf]");
    if (!b) return;
    const a = b.dataset.bf, d = $("bf-view");
    if (a === "open") open(b.dataset.id);
    else if (a === "del") remove(b.dataset.id);
    else if (a === "close") d.close();
  });
  document.addEventListener("change", async function (e) {
    const t = e.target;
    if (!t.classList || !t.classList.contains("bf-input") || !t.files.length) return;
    const files = Array.from(t.files), to = { kind: t.dataset.kind, item: t.dataset.item, cat: t.dataset.cat };
    t.value = "";
    const errs = await sendAll(files, to, function (n, all) { ctx.toast("アップロードしています… " + n + " / " + all, true); });
    if (errs.length) { ctx.toast("保存できなかったものがあります"); window.alert(errs.join("\n")); }
    else ctx.toast(files.length + " 件を保存しました");
  });

  window.BoardFiles = {
    init: init, readBase64: readBase64, send: send, sendAll: sendAll, problem: problem, sizeText: sizeText, hydrate: hydrate,
    itemSection: itemSection, materialSection: materialSection, minutesSection: minutesSection, refreshMinutes: refreshMinutes, count: count, materialCount: materialCount
  };
})();
