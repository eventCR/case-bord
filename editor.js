/*
 * editor.js — 項目・タスク・メンバー・設定の編集、通知文面、最初の画面。
 * app.js から BoardEditor.init(ctx) で道具を受け取って使う。
 */
(function () {
  "use strict";
  let ctx = null;
  const clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  const $ = function (id) { return document.getElementById(id); };
  const esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  };
  const KIND_REV = {};

  function init(c) {
    ctx = c;
    Object.keys(ctx.E.KINDS).forEach(function (k) { KIND_REV[ctx.E.KINDS[k]] = k; KIND_REV[k] = k; });
  }

  /* ---------- ダイアログの共通 ---------- */
  function openDialog(title, html) {
    $("dlg-title").textContent = title;
    $("dlg-body").innerHTML = html;
    if (!$("dlg").open) $("dlg").showModal();
    $("dlg-body").scrollTop = 0; // 保存後のお知らせが見えるように、先頭へ戻す
  }
  function closeDialog() { if ($("dlg").open) $("dlg").close(); }
  function err(id, msg) { const e = $(id); e.textContent = msg; e.hidden = false; }
  function failToast(e) {
    ctx.toast("保存できませんでした" + (e && e.code === "invalid_argument" ? "（書き込みの権限がありません）" : e && e.message ? "：" + e.message : ""));
  }
  function guard(admin) {
    if (admin ? ctx.isAdmin() : ctx.canWrite()) return true;
    ctx.toast(admin ? "この操作は管理者だけができます" : "編集する権限がありません（閲覧のみ）");
    return false;
  }
  const opt = function (list, cur) {
    return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(cur) ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("");
  };

  /* ---------- 項目の追加・編集 ---------- */
  function stageSelects(area, stages) {
    const E = ctx.E;
    return area.stages.map(function (name, i) {
      const cur = stages && stages[i] ? stages[i] : "todo";
      return '<label class="field">' + esc(name) + '<select id="ie-s' + i + '">' + opt(Object.keys(E.STATUS).map(function (k) { return [k, E.STATUS[k]]; }), cur) + "</select></label>";
    }).join("");
  }

  function openItemEditor(id, areaId) {
    if (!guard(false)) return;
    const B = ctx.BASE, P = ctx.P, E = ctx.E;
    const ex = id ? B.items.find(function (i) { return i.id === id; }) : null;
    if (!B.meta.areas.length) { ctx.toast("領域がありません"); return; }
    const aid = ex ? ex.area : (areaId && areaId !== "all" ? areaId : B.meta.areas[0].id);
    const area = B.meta.areas.find(function (a) { return a.id === aid; }) || B.meta.areas[0];
    const it = ex || { area: area.id, stages: [], tasks: [] };
    const ballCur = it.ball === undefined ? "__auto" : (it.ball === null ? "" : it.ball);
    const cats = Array.from(new Set(B.items.map(function (i) { return i.cat; }).filter(Boolean)));
    const fieldsTxt = Object.keys(it.fields || {}).map(function (k) { return k + ": " + it.fields[k]; }).join("\n");
    const lkTxt = (it.links || []).map(function (l) { return l.label + " | " + l.url; }).join("\n");
    const msTxt = (it.ms || []).map(function (m) { return m[0] + ", " + m[1] + ", " + (E.KINDS[m[2]] || m[2]); }).join("\n");
    const html =
      '<div class="grid2"><label class="field">領域<select id="ie-area" ' + (ex ? "disabled" : "") + ">" + opt(B.meta.areas.map(function (a) { return [a.id, a.name]; }), area.id) + "</select></label>"
      + '<label class="field">種類（例：備品・台本）<input id="ie-cat" list="ie-cats" value="' + esc(it.cat || "") + '"><datalist id="ie-cats">' + cats.map(function (c) { return '<option value="' + esc(c) + '">'; }).join("") + "</datalist></label></div>"
      + '<label class="field">名前<input id="ie-name" value="' + esc(it.name || "") + '"></label>'
      + '<div class="grid2"><label class="field">優先度<select id="ie-prio">' + opt([["", "なし"], ["high", "高"], ["mid", "中"], ["low", "低"]], it.priority || "") + "</select></label>"
      + '<label class="field">No.（空なら自動）<input id="ie-no" type="number" step="0.5" min="0" value="' + esc(it.no == null ? "" : it.no) + '"></label></div>'
      + '<label class="field">ボールの持ち主<select id="ie-ball">' + opt([["__auto", "自動（確認中ならクライアント）"], ["", "未設定"]].concat(Object.keys(P).map(function (k) { return [k, P[k].name + "（" + P[k].title + "）"]; })), ballCur) + "</select></label>"
      + '<h4>工程の状態</h4><div class="grid2" id="ie-stages">' + stageSelects(area, it.stages) + "</div>"
      + '<label class="field">次にやること<input id="ie-nt" value="' + esc(it.next ? it.next.text : "") + '"></label>'
      + '<div class="grid2"><label class="field">その期限<input id="ie-nd" type="date" value="' + esc(it.next && it.next.due ? it.next.due : "") + '"></label>'
      + '<label class="field">待ちの理由（任意）<input id="ie-wait" value="' + esc(it.wait || "") + '"></label></div>'
      + '<label class="field">サイズ（任意）<input id="ie-size" value="' + esc(it.size || "") + '"></label>'
      + '<label class="field">補足項目（1行に1つ「名前: 内容」。発注先・数量・金額など）<textarea id="ie-fields" rows="3" spellcheck="false">' + esc(fieldsTxt) + "</textarea></label>"
      + '<label class="field">画像・ファイルを付ける（1つ 10MB まで。いくつでも選べます）<input id="ie-files" type="file" multiple></label>'
      + '<details' + (lkTxt ? " open" : "") + '><summary class="note">URL で付ける</summary><label class="field">1行に1つ「名前 | https://…」<textarea id="ie-links" rows="2" spellcheck="false">' + esc(lkTxt) + "</textarea></label></details>"
      + '<label class="field">メモ<textarea id="ie-note" rows="3">' + esc(it.note || "") + "</textarea></label>"
      + '<label class="field">日程（1行に1つ「名前, 2026-12-24, 種類」。種類：仕様提供／提案／お戻し／作成／入稿／発注／締切／納品）<textarea id="ie-ms" rows="6" spellcheck="false">' + esc(msTxt) + "</textarea></label>"
      + '<p class="err" id="ie-err" hidden></p>'
      + '<div class="row"><button type="button" class="btn" data-action="item-save" data-id="' + esc(ex ? ex.id : "") + '">保存</button>'
      + '<button type="button" class="btn ghost" data-action="close-dialog">キャンセル</button>'
      + (ex && ctx.isAdmin() ? '<button type="button" class="btn ghost danger" data-action="item-delete" data-id="' + esc(ex.id) + '">この項目を削除</button>' : "") + "</div>";
    openDialog(ex ? "項目を編集" : "項目を追加", html);
  }

  function onChange(e) {
    if (e.target.id === "pe-login") {
      const nm = $("pe-name");
      if (e.target.value && nm && !nm.value.trim()) nm.value = acctNames[e.target.value] || "";
      return true;
    }
    if (e.target.id !== "ie-area") return false;
    const area = ctx.BASE.meta.areas.find(function (a) { return a.id === e.target.value; });
    if (area) $("ie-stages").innerHTML = stageSelects(area, []);
    return true;
  }

  function parseMs(text) {
    const out = [];
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const p = lines[i].split(/[,，\t]/).map(function (s) { return s.trim(); });
      if (p.length < 3 || ctx.E.dayNumber(p[1]) === null || !KIND_REV[p[2]]) return { error: "日程の" + (i + 1) + "行目を直してください。例：入稿, 2026-12-24, 入稿" };
      out.push([p[0], p[1], KIND_REV[p[2]]]);
    }
    out.sort(function (a, b) { return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0; });
    return { value: out };
  }
  function parseFields(text) {
    const o = {};
    text.split("\n").forEach(function (l) {
      const m = /^\s*([^:：]+)[:：]\s*(.*)$/.exec(l);
      if (m && m[1].trim()) o[m[1].trim()] = m[2].trim();
    });
    return o;
  }

  function parseLinks(text) {
    const out = [], lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const m = /^(.*?)[\s|]*(https:\/\/\S+)\s*$/.exec(lines[i]);
      if (!m) return { error: "資料リンクの" + (i + 1) + "行目を直してください。例：入稿データ | https://…" };
      out.push({ label: m[1].trim() || "ファイル", url: m[2] });
    }
    return { value: out };
  }

  async function saveItemFromForm(id) {
    if (!guard(false)) return;
    const B = ctx.BASE;
    const ex = id ? B.items.find(function (i) { return i.id === id; }) : null;
    const name = $("ie-name").value.trim();
    if (!name) return err("ie-err", "名前を入れてください");
    const ms = parseMs($("ie-ms").value);
    if (ms.error) return err("ie-err", ms.error);
    const links = parseLinks($("ie-links").value);
    if (links.error) return err("ie-err", links.error);
    const area = B.meta.areas.find(function (a) { return a.id === $("ie-area").value; });
    const item = ex ? clone(ex) : { id: ctx.store.newId("i"), tasks: [] };
    item.area = area.id;
    item.name = name;
    item.cat = $("ie-cat").value.trim();
    item.stages = area.stages.map(function (_, i) { return $("ie-s" + i).value; });
    const noRaw = $("ie-no").value.trim();
    if (noRaw !== "") item.no = Number(noRaw);
    else if (item.no == null) item.no = B.items.reduce(function (m, i) { return Math.max(m, Math.floor(i.no || 0)); }, 0) + 1;
    const set = function (k, v) { if (v) item[k] = v; else delete item[k]; };
    set("priority", $("ie-prio").value);
    set("wait", $("ie-wait").value.trim());
    set("size", $("ie-size").value.trim());
    set("note", $("ie-note").value.trim());
    const f = parseFields($("ie-fields").value);
    if (Object.keys(f).length) item.fields = f; else delete item.fields;
    const b = $("ie-ball").value;
    if (b === "__auto") delete item.ball; else item.ball = b === "" ? null : b;
    const nt = $("ie-nt").value.trim(), nd = $("ie-nd").value;
    item.next = nt || nd ? { text: nt, due: nd || null } : null;
    item.ms = ms.value;
    if (links.value.length) item.links = links.value; else delete item.links;
    const Files = window.BoardFiles, files = Array.from($("ie-files").files), bad = files.map(Files.problem).filter(Boolean)[0];
    if (bad) return err("ie-err", bad);
    try { await ctx.store.setItem(item); closeDialog(); ctx.toast("保存しました"); }
    catch (e) { failToast(e); return; }
    if (!files.length) return;
    const errs = await Files.sendAll(files, { kind: "item", item: item.id }, function (n, all) { ctx.toast("ファイルをアップロードしています… " + n + " / " + all, true); });
    ctx.toast(errs.length ? "項目は保存しましたが、保存できなかったファイルがあります" : "項目とファイルを保存しました");
    if (errs.length) window.alert(errs.join("\n") + "\n\n項目の「詳細」から、もう一度追加してください。");
  }

  async function deleteItem(id) {
    if (!guard(true)) return;
    const it = ctx.BASE.items.find(function (i) { return i.id === id; });
    if (!it || !window.confirm("「" + it.name + "」を削除します。付けたファイルも消えます。元に戻せません。")) return;
    try { await ctx.store.deleteItem(id); closeDialog(); ctx.toast("削除しました"); }
    catch (e) { failToast(e); }
  }

  /* ---------- 小さな更新（チェック・ボール） ---------- */
  async function setTaskStatus(taskId, status) {
    if (!guard(false)) { ctx.render(); return; }
    const it = ctx.BASE.items.find(function (i) { return (i.tasks || []).some(function (t) { return t.id === taskId; }); });
    if (!it) return;
    const c = clone(it);
    c.tasks.forEach(function (t) { if (t.id === taskId) t.status = status; });
    try { await ctx.store.setItem(c); } catch (e) { failToast(e); ctx.render(); }
  }
  async function setBall(itemId, ball) {
    if (!guard(false)) { ctx.render(); return; }
    const it = ctx.BASE.items.find(function (i) { return i.id === itemId; });
    if (!it) return;
    const c = clone(it);
    c.ball = ball;
    try { await ctx.store.setItem(c); } catch (e) { failToast(e); ctx.render(); }
  }

  /* ---------- タスクの追加・編集 ---------- */
  function openTaskEditor(itemId, taskId) {
    if (!guard(false)) return;
    const E = ctx.E, P = ctx.P;
    const it = ctx.BASE.items.find(function (i) { return i.id === itemId; });
    if (!it) return;
    const t = taskId ? (it.tasks || []).find(function (x) { return x.id === taskId; }) : null;
    const html =
      '<p class="note" style="margin:0">' + esc(it.name) + "</p>"
      + '<label class="field">タスク<input id="te-title" value="' + esc(t ? t.title : "") + '"></label>'
      + '<div class="grid2"><label class="field">担当<select id="te-who">' + opt([["", "担当なし"]].concat(Object.keys(P).map(function (k) { return [k, P[k].name + "（" + P[k].title + "）"]; })), t ? t.assignee || "" : "") + "</select></label>"
      + '<label class="field">期限<input id="te-due" type="date" value="' + esc(t && t.due ? t.due : "") + '"></label></div>'
      + '<label class="field">状態<select id="te-st">' + opt(Object.keys(E.TASK_STATUS).map(function (k) { return [k, E.TASK_STATUS[k]]; }), t ? t.status : "todo") + "</select></label>"
      + '<p class="err" id="te-err" hidden></p>'
      + '<div class="row"><button type="button" class="btn" data-action="task-save" data-item="' + esc(itemId) + '" data-id="' + esc(taskId || "") + '">保存</button>'
      + '<button type="button" class="btn ghost" data-action="task-back" data-item="' + esc(itemId) + '">戻る</button>'
      + (t ? '<button type="button" class="btn ghost danger" data-action="task-delete" data-item="' + esc(itemId) + '" data-id="' + esc(taskId) + '">削除</button>' : "") + "</div>";
    openDialog(t ? "タスクを編集" : "タスクを追加", html);
  }
  async function saveTask(itemId, taskId) {
    if (!guard(false)) return;
    const title = $("te-title").value.trim();
    if (!title) return err("te-err", "タスク名を入れてください");
    const it = ctx.BASE.items.find(function (i) { return i.id === itemId; });
    const c = clone(it);
    c.tasks = c.tasks || [];
    const vals = { title: title, assignee: $("te-who").value || null, due: $("te-due").value || null, status: $("te-st").value };
    if (taskId) c.tasks = c.tasks.map(function (t) { return t.id === taskId ? Object.assign({}, t, vals) : t; });
    else c.tasks.push(Object.assign({ id: ctx.store.newId("t") }, vals));
    try { await ctx.store.setItem(c); ctx.toast("保存しました"); ctx.openItem(itemId); }
    catch (e) { failToast(e); }
  }
  async function deleteTask(itemId, taskId) {
    if (!guard(false)) return;
    const it = ctx.BASE.items.find(function (i) { return i.id === itemId; });
    const c = clone(it);
    c.tasks = (c.tasks || []).filter(function (t) { return t.id !== taskId; });
    try { await ctx.store.setItem(c); ctx.toast("削除しました"); ctx.openItem(itemId); }
    catch (e) { failToast(e); }
  }

  /* ---------- メンバー（管理者） ---------- */
  let acctNames = {};
  async function openPersonEditor(id) {
    if (!guard(true)) return;
    const E = ctx.E;
    const p = id ? ctx.P[id] : null;
    let accounts = [];
    if (ctx.store.listUsers) { try { accounts = await ctx.store.listUsers(); } catch (e) { accounts = []; } }
    acctNames = {};
    accounts.forEach(function (a) { acctNames[a.login] = a.name; });
    const taken = Object.keys(ctx.P).filter(function (k) { return k !== id && ctx.P[k].login; }).map(function (k) { return ctx.P[k].login; });
    const choices = [["", "アカウントなし（クライアントなど、ボードに入らない人）"]].concat(accounts.filter(function (a) { return taken.indexOf(a.login) < 0 && a.active !== false; }).map(function (a) { return [a.login, a.name + "（" + a.login + "）"]; }));
    if (p && p.login && !choices.some(function (c) { return c[0] === p.login; })) choices.push([p.login, p.login]);
    const html =
      (ctx.store.listUsers ? '<label class="field">アカウント（ボードに入る人は、ここから選ぶ）<select id="pe-login">' + opt(choices, p && p.login ? p.login : "") + "</select></label>"
        + '<p class="note" style="margin:0">アカウントは、「アクセス」で作ります。選ぶと、その人が開いたとき「あなたの担当」が出ます。「担当分のみ」のアカウントは、ここで結びつけた案件の担当だけ見えます。</p>' : "")
      + '<div class="grid2"><label class="field">名前<input id="pe-name" value="' + esc(p ? p.name : "") + '"></label>'
      + '<label class="field">役職（デザイナー、営業など）<input id="pe-title" value="' + esc(p ? p.title : "") + '"></label></div>'
      + '<div class="grid2"><label class="field">所属<select id="pe-org">' + opt([["自社", "自社"], ["外部", "外部（取引先・施工会社など）"]], p ? p.org : "自社") + "</select></label>"
      + '<label class="field">色<input id="pe-color" type="color" value="' + esc(p ? p.color : "#2f7f79") + '"></label></div>'
      + '<label class="field">想定の権限（表示用）<select id="pe-perm">' + opt(Object.keys(E.PERMS).map(function (k) { return [k, E.PERMS[k]]; }), p ? p.perm : "editor") + "</select></label>"
      + '<label class="check"><input id="pe-client" type="checkbox" ' + (p && p.client ? "checked" : "") + '> クライアント（工程が「確認中」のとき、ボールをこの人に自動で渡す）</label>'
      + '<label class="field">メールアドレス（期限メールの宛先）<input id="pe-email" type="email" autocomplete="off" value="' + esc(p && p.email ? p.email : "") + '" placeholder="name@aur.co.jp"></label>'
      + '<p class="note" style="margin:0">入れると、期限超過・間近のタスクがある日の朝に、メールが届きます（複数の案件に出ている人にも、1通にまとめて届きます）。</p>'
      + '<label class="check"><input id="pe-nomail" type="checkbox" ' + (p && p.noMail ? "checked" : "") + '> この人には期限メールを送らない</label>'
      + '<p class="err" id="pe-err" hidden></p>'
      + '<div class="row"><button type="button" class="btn" data-action="person-save" data-id="' + esc(id || "") + '">保存</button>'
      + '<button type="button" class="btn ghost" data-action="close-dialog">キャンセル</button>'
      + (p ? '<button type="button" class="btn ghost danger" data-action="person-delete" data-id="' + esc(id) + '">削除</button>' : "") + "</div>";
    openDialog(p ? "メンバーを編集" : "メンバーを追加", html);
  }
  let searchTimer = null;
  function onInput(e) {
    if (e.target.id !== "pe-q") return false;
    clearTimeout(searchTimer);
    const q = e.target.value;
    searchTimer = setTimeout(async function () {
      const hits = await ctx.store.searchUsers(q);
      const box = $("pe-res"); if (!box) return;
      box.innerHTML = hits.length ? hits.map(function (h) { return '<button type="button" class="hit" data-action="pe-pick" data-uid="' + esc(h.id) + '" data-name="' + esc(h.name) + '">' + esc(h.name) + "</button>"; }).join("") : '<p class="note" style="margin:0">見つかりませんでした</p>';
    }, 250);
    return true;
  }
  async function savePerson(id) {
    if (!guard(true)) return;
    const name = $("pe-name").value.trim();
    if (!name) return err("pe-err", "名前を入れてください");
    const p = { name: name, title: $("pe-title").value.trim(), org: $("pe-org").value, color: $("pe-color").value, perm: $("pe-perm").value };
    if ($("pe-client").checked) p.client = true;
    const em = $("pe-email").value.trim().toLowerCase();
    if (em && !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(em)) return err("pe-err", "メールアドレスの形式を確認してください");
    if (em) p.email = em;
    if ($("pe-nomail").checked) p.noMail = true;
    if ($("pe-login") && $("pe-login").value) p.login = $("pe-login").value;
    try { await ctx.store.setPerson(id || ctx.store.newId("p"), p); closeDialog(); ctx.toast("保存しました"); }
    catch (e) { failToast(e); }
  }
  async function deletePerson(id) {
    if (!guard(true)) return;
    const used = ctx.BASE.items.filter(function (i) { return i.ball === id || (i.tasks || []).some(function (t) { return t.assignee === id; }); });
    if (used.length) { err("pe-err", "項目・タスク " + used.length + " 件で使われています。先に担当を変えてください。"); return; }
    if (!window.confirm("「" + ctx.P[id].name + "」を削除します。")) return;
    try { await ctx.store.deletePerson(id); closeDialog(); ctx.toast("削除しました"); }
    catch (e) { failToast(e); }
  }

  /* ---------- 設定（管理者） ---------- */
  /** 領域ごとの項目数（完了・取りやめも含む） */
  function areaCounts() {
    const n = {};
    ctx.BASE.items.forEach(function (i) { n[i.area] = (n[i.area] || 0) + 1; });
    return n;
  }
  function openSettings() {
    if (!guard(true)) return;
    const B = ctx.BASE;
    const evTxt = B.events.map(function (e) { return e.start + ", " + e.end + ", " + e.label; }).join("\n");
    const matTxt = B.materials.map(function (m) { return m.cat + " | " + m.label + " | " + (m.url || ""); }).join("\n");
    openDialog("案件の設定",
      '<label class="field">案件の名前<input id="st-title" value="' + esc(B.meta.title) + '"></label>'
      + areaPick(areaChoices(B.meta.areas), function (id) { return B.meta.areas.some(function (a) { return a.id === id; }); }, areaCounts())
      + '<p class="note" style="margin:0">項目が入っている領域は、外せません。</p>'
      + '<label class="field">ボードの URL（期限メールの末尾に載せる。https:// から）<input id="st-url" value="' + esc(B.meta.url || "") + '"></label>'

      + '<label class="field">Gemini に送らない言葉（社名・取引先名など、1行に1つ）<textarea id="st-hide" rows="3" spellcheck="false">' + esc((B.meta.hide || []).join("\n")) + "</textarea></label>"
      + '<label class="field">休日（カンマ区切り。例 2026-12-23, 2027-01-01。土日は自動）<input id="st-hol" value="' + esc((B.meta.holidays || []).join(", ")) + '"></label>'
      + '<label class="field">本番（1行に1つ「開始日, 終了日, 名前」）<textarea id="st-ev" rows="4" spellcheck="false">' + esc(evTxt) + "</textarea></label>"
      + '<label class="field">共通資料（1行に1つ「分類 | 名前 | https://…」。分類：提案資料／進行資料／入稿フォーマット）<textarea id="st-mat" rows="6" spellcheck="false">' + esc(matTxt) + "</textarea></label>"
      + '<p class="err" id="st-err" hidden></p>'
      + '<div class="row"><button type="button" class="btn" data-action="settings-save">保存</button><button type="button" class="btn ghost" data-action="close-dialog">キャンセル</button></div>');
  }
  async function saveSettings() {
    if (!guard(true)) return;
    const E = ctx.E;
    const hol = $("st-hol").value.split(/[,，\s]+/).filter(Boolean);
    if (hol.some(function (d) { return E.dayNumber(d) === null; })) return err("st-err", "休日の日付を YYYY-MM-DD で入れてください");
    const events = [], lines = $("st-ev").value.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const p = lines[i].split(/[,，]/).map(function (s) { return s.trim(); });
      if (p.length < 3 || E.dayNumber(p[0]) === null || E.dayNumber(p[1]) === null) return err("st-err", "本番の" + (i + 1) + "行目を直してください。例：2026-12-26, 2026-12-27, 冬のマルシェ");
      events.push({ start: p[0], end: p[1], label: p.slice(2).join(",") });
    }
    const cats = ["提案資料", "進行資料", "入稿フォーマット"], materials = [], ml = $("st-mat").value.split("\n");
    for (let j = 0; j < ml.length; j++) {
      if (!ml[j].trim()) continue;
      const p = ml[j].split("|").map(function (s) { return s.trim(); });
      if (p.length < 2 || cats.indexOf(p[0]) < 0 || !p[1]) return err("st-err", "共通資料の" + (j + 1) + "行目を直してください。例：提案資料 | ロゴ案 | https://…");
      if (p[2] && !/^https:\/\//.test(p[2])) return err("st-err", "共通資料の" + (j + 1) + "行目：URL は https:// から始めてください");
      materials.push({ cat: p[0], label: p[1], url: p[2] || null });
    }
    const counts = areaCounts(), choices = areaChoices(ctx.BASE.meta.areas), picked = pickedAreas("dlg-body", choices);
    const areas = choices.filter(function (a) { return counts[a.id] || picked.indexOf(a) >= 0; }); // 開いている間に項目が増えた領域も残す
    if (!areas.length) return err("st-err", "使う領域を、1つ以上選んでください");
    const url = $("st-url").value.trim();
    if (url && !/^https:\/\//.test(url)) return err("st-err", "ボードの URL は https:// から始めてください");
    const meta = Object.assign({}, ctx.BASE.meta, { title: $("st-title").value.trim() || "案件ボード", areas: areas, holidays: hol, updated: E.toIso(ctx.today) });
    if (url) meta.url = url; else delete meta.url;
    meta.hide = $("st-hide").value.split("\n").map(function (w) { return w.trim().slice(0, 60); }).filter(Boolean).slice(0, 300);
    try { await ctx.store.setConfig({ meta: meta, events: events, materials: materials }); closeDialog(); ctx.toast("保存しました"); }
    catch (e) { failToast(e); }
  }

  /* ---------- 通知（期限超過・間近）の文面 ---------- */
  function digestText(name, d, today) {
    const E = ctx.E;
    const L = ["【案件ボード】" + name + "さん　" + E.fmtMD(today) + " 時点のやること", ""];
    const add = function (head, list, fmt) { if (list.length) { L.push("■ " + head + "（" + list.length + "件）"); list.forEach(function (x) { L.push("・" + fmt(x)); }); L.push(""); } };
    const line = function (t) { return t.title + "（" + t.itemName + "）" + (t.dl.day != null ? " " + t.dl.text : ""); };
    add("期限を過ぎています", d.overdue, line);
    add("今日〜3日以内の期限", d.soon, line);
    const rest = d.open.filter(function (t) { return d.overdue.indexOf(t) < 0 && d.soon.indexOf(t) < 0; });
    add("そのほかの未完了タスク", rest, line);
    add("いまボールを持っている項目", d.balls, function (i) { return i.name + (i.next ? "：" + i.next.text : "") + (i.due.day != null ? "（" + i.due.text + "）" : ""); });
    return L.join("\n").trim();
  }
  function openDigest() {
    const E = ctx.E, P = ctx.P, items = ctx.allItems();
    const blocks = [], all = [];
    Object.keys(P).forEach(function (id) {
      const d = E.digestFor(id, items, ctx.today, 3);
      if (!d.open.length && !d.balls.length) return;
      const text = digestText(P[id].name, d, ctx.today);
      all.push(text);
      blocks.push('<section class="dg"><h3><i class="dot" style="--c:' + esc(P[id].color) + '"></i>' + esc(P[id].name) + '（' + esc(P[id].title) + '）'
        + (d.overdue.length ? '<span class="ast warn" style="background:var(--warn-soft);color:var(--warn)">超過 ' + d.overdue.length + "</span>" : "")
        + (d.soon.length ? '<span class="ast soon" style="background:var(--soon-soft);color:var(--soon)">間近 ' + d.soon.length + "</span>" : "") + "</h3>"
        + '<textarea readonly rows="' + Math.min(14, text.split("\n").length + 1) + '" id="dg-' + esc(id) + '">' + esc(text) + "</textarea>"
        + '<button type="button" class="btn ghost small" data-action="copy-text" data-target="dg-' + esc(id) + '">この文面をコピー</button></section>');
    });
    openDialog("今日の通知（メール文面）",
      '<p class="note" style="margin:0">期限超過・3日以内の期限・いまボールを持つ項目を、人ごとにまとめました。コピーしてメールに貼って使えます。</p>'
      + (blocks.length ? blocks.join("") : '<p class="empty">いま通知するものはありません。</p>')
      + (blocks.length ? '<textarea id="dg-all" hidden>' + esc(all.join("\n\n――――――――\n\n")) + '</textarea><div class="row"><button type="button" class="btn" data-action="copy-text" data-target="dg-all">全員分をまとめてコピー</button></div>' : "")
      + (ctx.isAdmin() && ctx.store.sendDigests ? '<div class="row"><button type="button" class="btn" data-action="send-digests">期限メールを今すぐ送る（全案件・1人に1通）</button></div>' : "")
      + '<p class="note">期限超過・3日以内の期限がある人には、毎朝8時にメールが自動で届きます（メールアドレスを登録した人だけ）。</p>');
  }
  async function copyText(targetId) {
    const el = $(targetId); if (!el) return;
    const text = el.value;
    try { await navigator.clipboard.writeText(text); ctx.toast("コピーしました"); return; } catch (e) { /* 次へ */ }
    try { el.hidden = false; el.select(); document.execCommand("copy"); ctx.toast("コピーしました"); }
    catch (e2) { ctx.toast("コピーできませんでした。文面を選んでコピーしてください"); }
  }

  /* ---------- アクセスできる人（管理者がアカウントを作る） ---------- */
  const ROLE_LABEL = { admin: "管理者", editor: "編集者", viewer: "閲覧者" };
  const SCOPE_LABEL = { all: "全体", assigned: "担当分のみ" };
  let userCache = [];
  function genPassword() {
    const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const a = new Uint32Array(12); (window.crypto || window.msCrypto).getRandomValues(a);
    return Array.prototype.map.call(a, function (x) { return chars[x % chars.length]; }).join("");
  }
  async function openUsers() {
    if (!guard(true)) return;
    openDialog("アクセスできる人", '<p class="empty">読み込み中…</p>');
    try { userCache = await ctx.store.listUsers(); } catch (e) { openDialog("アクセスできる人", '<p class="err">読み込めませんでした：' + esc(e.message) + "</p>"); return; }
    renderUsers();
  }
  function renderUsers(prefill, notice) {
    const plist = ctx.store.state.projects || [];
    const pname = function (id) { const p = plist.find(function (x) { return x.id === id; }); return p ? p.name : "（削除済み）"; };
    const rows = userCache.map(function (u) {
      const pj = u.role === "admin" ? "すべて" : (u.projects.length ? u.projects.map(pname).join("、") : "なし");
      return "<tr><td>" + esc(u.login) + "</td><td>" + esc(u.name) + "</td><td>" + esc(ROLE_LABEL[u.role] || u.role) + "</td><td>" + esc(SCOPE_LABEL[u.scope] || u.scope) + "</td><td>" + esc(pj)
        + "</td><td>" + (u.active ? "有効" : "停止中") + "</td><td>" + esc(u.note) + '</td><td><button type="button" class="btn ghost small" data-action="user-edit" data-login="' + esc(u.login) + '">変更</button> <button type="button" class="btn ghost small danger" data-action="user-delete" data-login="' + esc(u.login) + '">削除</button></td></tr>';
    }).join("");
    const edit = !!prefill;
    const u = prefill || { role: "editor", scope: "all", active: true, projects: [] };
    const checks = plist.map(function (p) {
      return '<label class="check"><input type="checkbox" class="us-proj" value="' + esc(p.id) + '" ' + ((u.projects || []).indexOf(p.id) >= 0 ? "checked" : "") + "> " + esc(p.name) + (p.archived ? "（アーカイブ済み）" : "") + "</label>";
    }).join("");
    openDialog("アクセスできる人",
      (notice ? '<p class="nextbox" role="status">' + notice + "</p>" : "")
      + '<p class="note" style="margin:0">ここで作ったアカウントだけが、ボードに入れます。管理者は、すべての案件に入れます。それ以外の人は、下で選んだ案件だけに入れます。</p>'
      + (rows ? '<div style="overflow:auto"><table class="tbl"><thead><tr><th>ID</th><th>名前</th><th>権限</th><th>見える範囲</th><th>入れる案件</th><th>状態</th><th>メモ</th><th></th></tr></thead><tbody>' + rows + "</tbody></table></div>" : '<p class="empty">アカウントがありません。</p>')
      + "<h4>" + (edit ? "アカウントを変更" : "アカウントを作る") + "</h4>"
      + '<div class="grid2"><label class="field">ログインID（英小文字・数字・ . _ - の3〜32文字）<input id="us-login" autocomplete="off" autocapitalize="none" spellcheck="false" value="' + esc(u.login || "") + '"></label>'
      + '<label class="field">表示名<input id="us-name" autocomplete="off" value="' + esc(u.name || "") + '"></label></div>'
      + '<label class="field">パスワード（8文字以上' + (edit ? "。変えるときだけ入力" : "") + ')<span class="inline"><input id="us-pw" autocomplete="new-password" spellcheck="false" value=""><button type="button" class="btn ghost small" data-action="user-gen">自動で作る</button></span></label>'
      + '<div class="grid2"><label class="field">権限<select id="us-role">' + opt([["viewer", "閲覧者（見るだけ）"], ["editor", "編集者"], ["admin", "管理者（全案件）"]], u.role) + "</select></label>"
      + '<label class="field">見える範囲<select id="us-scope">' + opt([["all", "全体"], ["assigned", "担当分のみ（案件のメンバーに結びつけた担当だけ）"]], u.scope) + "</select></label></div>"
      + '<fieldset class="projs"><legend>入れる案件（管理者以外）</legend>' + (checks || '<p class="note" style="margin:0">案件がありません。</p>') + "</fieldset>"
      + '<label class="field">メモ（会社名など）<input id="us-note" value="' + esc(u.note || "") + '"></label>'
      + '<label class="check"><input id="us-active" type="checkbox" ' + (u.active === false ? "" : "checked") + "> 有効（外すと、ログインできなくなる）</label>"
      + '<p class="err" id="us-err" hidden></p>'
      + '<div class="row"><button type="button" class="btn" data-action="user-save" data-from="' + esc(edit ? u.login : "") + '">' + (edit ? "保存" : "作成") + '</button>'
      + (edit ? '<button type="button" class="btn ghost" data-action="user-new">新しく作る</button>' : "")
      + '<button type="button" class="btn ghost" data-action="close-dialog">閉じる</button></div>');
  }
  function fillUser(login) {
    const u = userCache.find(function (x) { return x.login === login; });
    if (u) renderUsers(u);
  }
  async function saveUser(from) {
    if (!guard(true)) return;
    const login = $("us-login").value.trim().toLowerCase(), pw = $("us-pw").value;
    if (!/^[a-z0-9][a-z0-9_.\-]{2,31}$/.test(login)) return err("us-err", "ログインIDは、英小文字・数字・ . _ - の3〜32文字にしてください");
    const exists = userCache.some(function (x) { return x.login === login; });
    if (exists && login !== from) return err("us-err", "このログインIDは、すでに使われています");
    const renamed = !!from && from !== login;
    if (!from && pw.length < 8) return err("us-err", "パスワードは8文字以上にしてください");
    if (pw && pw.length < 8) return err("us-err", "パスワードは8文字以上にしてください");
    const projects = Array.prototype.map.call(document.querySelectorAll(".us-proj:checked"), function (c) { return c.value; });
    const user = { login: login, name: $("us-name").value.trim() || login, role: $("us-role").value, scope: $("us-scope").value, projects: projects, active: $("us-active").checked, note: $("us-note").value.trim() };
    if (pw) user.password = pw;
    try {
      if (renamed) await ctx.store.renameUser(from, user); else await ctx.store.setUser(user);
      userCache = await ctx.store.listUsers();
      renderUsers(null, pw ? "保存しました。ID <b>" + esc(login) + "</b>、パスワード <b>" + esc(pw) + "</b> を本人に伝えてください。この画面を閉じると、パスワードは見られなくなります。" : renamed ? "ログインIDを <b>" + esc(login) + "</b> に変えました。次のログインから、新しいIDを使ってください。パスワードは変わりません。" : "保存しました。");
    } catch (e) { err("us-err", e.message || "保存できませんでした"); }
  }
  async function removeUser(login) {
    if (!guard(true) || !window.confirm(login + " を削除します。この人は入れなくなります。")) return;
    try { await ctx.store.deleteUser(login); userCache = await ctx.store.listUsers(); renderUsers(null, "削除しました。"); }
    catch (e) { failToast(e); }
  }

  /* ---------- 案件の作成・管理（管理者） ---------- */
  /** 使う領域のチェック欄。locked は、項目があるため外せない領域の ID → 件数 */
  function areaPick(areas, checked, locked) {
    return '<fieldset class="projs areapick"><legend>使う領域</legend>' + areas.map(function (a) {
      const n = locked && locked[a.id];
      return '<label class="check"><input type="checkbox" class="pj-area" value="' + esc(a.id) + '" ' + (checked(a.id) ? "checked" : "") + (n ? " disabled" : "") + '> <i class="dot" style="--c:' + esc(a.color) + '"></i>' + esc(a.name) + (n ? "（" + n + "件）" : "") + "</label>";
    }).join("") + "</fieldset>";
  }
  function pickedAreas(rootId, areas) {
    const on = Array.prototype.map.call($(rootId).querySelectorAll(".pj-area:checked"), function (c) { return c.value; });
    return areas.filter(function (a) { return on.indexOf(a.id) >= 0; });
  }
  /** 選べる領域：標準の5つ。cur があれば、その案件の設定（工程など）を優先し、独自の領域も足す */
  function areaChoices(cur) {
    const std = ctx.store.blankConfig("").meta.areas, own = clone(cur || []);
    return std.map(function (a) { return own.find(function (o) { return o.id === a.id; }) || a; })
      .concat(own.filter(function (o) { return !std.some(function (a) { return a.id === o.id; }); }));
  }
  function openProjectNew() {
    if (!guard(true)) return;
    openDialog("新しい案件を作る",
      '<label class="field">案件の名前<input id="pj-name" autocomplete="off" placeholder="例：春のフェス2027"></label>'
      + areaPick(areaChoices(ctx.BASE.meta.areas), function () { return true; })
      + '<p class="note" style="margin:0">使わない領域は、チェックを外してください。あとから「設定」で変えられます。メンバーと項目は、空で始まります。</p>'
      + '<p class="err" id="pj-err" hidden></p>'
      + '<div class="row"><button type="button" class="btn" data-action="project-create">作る</button><button type="button" class="btn ghost" data-action="close-dialog">キャンセル</button></div>');
    $("pj-name").focus();
  }
  async function createProjectFromForm() {
    if (!guard(true)) return;
    const name = $("pj-name").value.trim();
    if (!name) return err("pj-err", "案件の名前を入れてください");
    if (name.length > 60) return err("pj-err", "案件の名前は60文字までです");
    const cfg = ctx.store.blankConfig(name);
    cfg.meta.areas = pickedAreas("dlg-body", areaChoices(ctx.BASE.meta.areas));
    if (!cfg.meta.areas.length) return err("pj-err", "使う領域を、1つ以上選んでください");
    try { closeDialog(); ctx.beginSwitch(); await ctx.store.createProject(name, cfg); ctx.toast("「" + name + "」を作りました。メンバーを追加してください"); }
    catch (e) { ctx.endSwitch(); failToast(e); }
  }
  function openProjects() {
    if (!guard(true)) return;
    const list = ctx.store.state.projects || [];
    const rows = list.map(function (p) {
      return '<div class="projrow' + (p.archived ? " arch" : "") + '"><input id="pn-' + esc(p.id) + '" value="' + esc(p.name) + '" aria-label="案件の名前">'
        + '<button type="button" class="btn ghost small" data-action="project-rename" data-id="' + esc(p.id) + '">名前を変更</button>'
        + '<button type="button" class="btn ghost small" data-action="project-archive" data-id="' + esc(p.id) + '" data-to="' + (p.archived ? "0" : "1") + '">' + (p.archived ? "戻す" : "アーカイブ") + "</button>"
        + '<button type="button" class="btn ghost small danger" data-action="project-delete" data-id="' + esc(p.id) + '">削除</button></div>';
    }).join("");
    openDialog("案件の管理",
      '<p class="note" style="margin:0">アーカイブすると、管理者以外のメニューから消えて、編集できなくなります（あとで戻せます）。削除すると、項目・メンバーもすべて消えて、元に戻せません。</p>'
      + (rows || '<p class="empty">案件がありません。</p>')
      + '<p class="err" id="pj-err" hidden></p>'
      + '<div class="row"><button type="button" class="btn" data-action="project-new">＋ 新しい案件を作る</button><button type="button" class="btn ghost" data-action="close-dialog">閉じる</button></div>');
  }
  async function renameProject(id) {
    const name = $("pn-" + id).value.trim();
    if (!name || name.length > 60) return err("pj-err", "案件の名前は1〜60文字にしてください");
    try { await ctx.store.updateProject(id, { name: name }); openProjects(); ctx.toast("名前を変えました"); } catch (e) { failToast(e); }
  }
  async function archiveProject(id, to) {
    try { await ctx.store.updateProject(id, { archived: to === "1" }); openProjects(); ctx.toast(to === "1" ? "アーカイブしました" : "戻しました"); } catch (e) { failToast(e); }
  }
  async function removeProject(id) {
    const p = (ctx.store.state.projects || []).find(function (x) { return x.id === id; });
    if (!p) return;
    if (!window.confirm("「" + p.name + "」を削除します。項目・メンバーもすべて消えて、元に戻せません（アップロードしたファイルは、保存先のドライブには残ります）。よろしいですか？")) return;
    try { ctx.beginSwitch(); await ctx.store.deleteProject(id); openProjects(); ctx.toast("削除しました"); } catch (e) { ctx.endSwitch(); failToast(e); }
  }

  /* ---------- 自分のパスワードを変える ---------- */
  function openPassword() {
    openDialog("パスワードを変える",
      '<label class="field">いまのパスワード<input id="pw-old" type="password" autocomplete="current-password"></label>'
      + '<label class="field">新しいパスワード（8文字以上）<input id="pw-new" type="password" autocomplete="new-password"></label>'
      + '<label class="field">新しいパスワード（もう一度）<input id="pw-new2" type="password" autocomplete="new-password"></label>'
      + '<p class="note" style="margin:0">変えると、ほかの端末でのログインは外れます。</p>'
      + '<p class="err" id="pw-err" hidden></p>'
      + '<div class="row"><button type="button" class="btn" data-action="password-save">変える</button><button type="button" class="btn ghost" data-action="close-dialog">キャンセル</button></div>');
  }
  async function savePassword() {
    const a = $("pw-old").value, b = $("pw-new").value;
    if (b.length < 8) return err("pw-err", "新しいパスワードは8文字以上にしてください");
    if (b !== $("pw-new2").value) return err("pw-err", "新しいパスワードが、2回で一致しません");
    try { await ctx.store.changePassword(a, b); closeDialog(); ctx.toast("パスワードを変えました"); }
    catch (e) { err("pw-err", e.message || "変えられませんでした"); }
  }

  /* ---------- 期限メールを今すぐ送る ---------- */
  async function sendNow() {
    if (!guard(true)) return;
    try {
      const n = await ctx.store.sendDigests(true);
      if (!n) { ctx.toast("いま送る対象の人はいません（期限超過・3日以内の期限があり、メールを登録した人が対象です）"); return; }
      if (!window.confirm(n + " 人に期限メールを送ります。よろしいですか？")) return;
      const sent = await ctx.store.sendDigests(false);
      ctx.toast(sent + " 通を送りました");
    } catch (e) { failToast(e); }
  }

  /* ---------- 共有の案内 ---------- */
  function openShare() {
    openDialog("メンバー・ゲストを招待する",
      '<p style="margin:0">招待は、このページの <b>共有メニュー</b>（Claude の画面の「共有」）から行います。ページの外からは変更できません。</p>'
      + '<table class="tbl"><thead><tr><th>共有メニューでの権限</th><th>ボードでできること</th></tr></thead><tbody>'
      + "<tr><td>オーナー／編集者</td><td>すべて。メンバー・設定・削除も</td></tr>"
      + "<tr><td>共同編集者（Contributor）</td><td>項目・タスクの追加と編集</td></tr>"
      + "<tr><td>閲覧者（Viewer）</td><td>見るだけ</td></tr>"
      + "<tr><td>組織の外のゲスト</td><td>見るだけ（編集者として招いた場合を除く）</td></tr></tbody></table>"
      + '<p class="note">ゲストにも、このボードのすべての項目が見えます。項目ごとに見せる範囲を絞ることは、いまはできません。</p>'
      + '<p class="note">招待したら、「メンバー」画面でその人を追加し、Claude のアカウントと紐づけると、開いたときに「あなたの担当」が出ます。</p>');
  }

  /* ---------- 最初の画面（案件がまだ無いとき） ---------- */
  function emptyState() {
    if (!ctx.isAdmin()) return '<div class="panel empty-state" id="start-panel"><h2>入れる案件がありません</h2><p class="note">管理者に、案件への参加を頼んでください。参加できると、ここに表示されます。</p></div>';
    return '<div class="panel empty-state" id="start-panel"><h2>最初の案件を作る</h2>'
      + '<p>案件の名前を入れてください。あとから、いくつでも追加できます（上のメニュー）。</p>'
      + '<div class="loginform"><label class="field">案件の名前<input id="sp-name" autocomplete="off" placeholder="例：冬のマルシェ"></label>'
      + areaPick(areaChoices(), function () { return true; })
      + '<p class="err" id="sp-err" hidden></p>'
      + '<button type="button" class="btn" data-action="start-blank">案件を作って始める</button>'
      + '<button type="button" class="btn ghost" data-action="seed-demo">サンプル案件を入れて試す</button></div>'
      + '<p class="note" id="seed-progress" aria-live="polite">サンプルは架空の内容です。あとから案件ごと削除できます。</p></div>';
  }
  async function startBlank() {
    if (!guard(true)) return;
    const name = ($("sp-name") && $("sp-name").value.trim()) || "新しい案件";
    const cfg = ctx.store.blankConfig(name);
    cfg.meta.areas = pickedAreas("start-panel", areaChoices());
    if (!cfg.meta.areas.length) return err("sp-err", "使う領域を、1つ以上選んでください");
    try { ctx.beginSwitch(); await ctx.store.createProject(name, cfg); ctx.toast("始めました。メンバーと項目を追加してください"); }
    catch (e) { ctx.endSwitch(); failToast(e); }
  }
  async function seedDemo() {
    if (!guard(true)) return;
    const note = $("seed-progress");
    document.querySelectorAll(".empty-state button").forEach(function (b) { b.disabled = true; });
    try {
      await ctx.store.seed(ctx.demo(), function (n, total) { if (note) note.textContent = "サンプルを書き込み中… " + n + " / " + total; });
      ctx.toast("サンプルを入れました");
    } catch (e) {
      failToast(e);
      document.querySelectorAll(".empty-state button").forEach(function (b) { b.disabled = false; });
    }
  }

  /* ---------- クリックの振り分け（app.js から呼ぶ） ---------- */
  function handle(el) {
    const a = el.dataset.action, d = el.dataset;
    const map = {
      "close-dialog": closeDialog,
      "item-new": function () { openItemEditor(null, ctx.currentArea()); },
      "item-edit": function () { openItemEditor(d.id); },
      "item-save": function () { saveItemFromForm(d.id); },
      "item-delete": function () { deleteItem(d.id); },
      "task-new": function () { openTaskEditor(d.item, null); },
      "task-edit": function () { openTaskEditor(d.item, d.id); },
      "task-save": function () { saveTask(d.item, d.id); },
      "task-delete": function () { deleteTask(d.item, d.id); },
      "task-back": function () { ctx.openItem(d.item); },
      "person-new": function () { openPersonEditor(null); },
      "person-edit": function () { openPersonEditor(d.id); },
      "person-save": function () { savePerson(d.id); },
      "person-delete": function () { deletePerson(d.id); },
      "users": openUsers,
      "user-save": function () { saveUser(d.from); },
      "user-edit": function () { fillUser(d.login); },
      "user-delete": function () { removeUser(d.login); },
      "user-new": function () { renderUsers(); },
      "user-gen": function () { $("us-pw").value = genPassword(); },
      "password": openPassword,
      "password-save": savePassword,
      "send-digests": sendNow,
      "settings": openSettings,
      "settings-save": saveSettings,
      "digest": openDigest,
      "copy-text": function () { copyText(d.target); },
      "share": openShare,
      "project-new": openProjectNew,
      "project-create": createProjectFromForm,
      "projects": openProjects,
      "project-rename": function () { renameProject(d.id); },
      "project-archive": function () { archiveProject(d.id, d.to); },
      "project-delete": function () { removeProject(d.id); },
      "start-blank": startBlank,
      "seed-demo": seedDemo
    };
    if (!map[a]) return false;
    map[a]();
    return true;
  }

  window.BoardEditor = {
    ui: { openDialog: openDialog, closeDialog: closeDialog, err: err, guard: guard, opt: opt, parseMs: parseMs }, // minutes.js が使う
    init: init, handle: handle, onChange: onChange, onInput: onInput,
    setTaskStatus: setTaskStatus, setBall: setBall, emptyState: emptyState,
    openItemEditor: openItemEditor, openPersonEditor: openPersonEditor, openDigest: openDigest
  };
})();
