/*
 * editor.js — 項目・タスク・メンバー・設定の編集、通知文面、最初の画面。
 * app.js から BoardEditor.init(ctx) で道具を受け取って使う。1つずつ足す欄は rows.js。
 */
(function () {
  "use strict";
  let ctx = null;
  const Rows = window.BoardRows;
  const clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  const $ = function (id) { return document.getElementById(id); };
  const esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  };

  function init(c) {
    ctx = c;
    Rows.init(ctx.E);
  }

  /* ---------- ダイアログの共通 ---------- */
  let dirty = false;                      // 編集画面に、まだ保存していない入力があるか
  function openDialog(title, html) {
    ctx.leaveView();                      // 詳細の表示から切り替わる。ここで外さないと、データが更新されたときに入力中の画面が消える
    dirty = false;
    $("dlg-title").textContent = title;
    $("dlg-act").innerHTML = "";
    $("dlg-body").innerHTML = html;
    if (!$("dlg").open) $("dlg").showModal();
    $("dlg-body").scrollTop = 0; // 保存後のお知らせが見えるように、先頭へ戻す
  }
  function closeDialog() { dirty = false; if ($("dlg").open) $("dlg").close(); }
  const mayClose = function () { return !dirty || !document.querySelector("#dlg-body [data-guard]") || window.confirm("まだ保存していません。入力した内容を捨てて、閉じますか？"); };
  function err(id, msg) { const e = $(id); e.textContent = msg; e.hidden = false; if (!e.closest(".dlg-foot")) e.scrollIntoView({ block: "nearest" }); }
  const reason = function (e) { return e && e.code === "invalid_argument" ? "書き込みの権限がありません" : (e && e.message ? e.message : "").replace(/。$/, ""); };
  function failToast(e) { const r = reason(e); ctx.toast("保存できませんでした" + (r ? "：" + r : "")); }

  /** 編集画面の下に、いつも見えるボタンの列（エラーもここに出す） */
  const foot = function (errId, buttons, guardIt) { return '<div class="dlg-foot"' + (guardIt ? " data-guard" : "") + '><p class="err" id="' + errId + '" role="alert" hidden></p><div class="row">' + buttons + "</div></div>"; };
  /**
   * 保存して、できたら画面を閉じる。できなかったら、画面と入力を残して理由を出す。
   * after があれば、閉じる代わりに呼ぶ。
   */
  async function submit(errId, okText, fn, after) {
    const box = document.querySelector("#dlg-body .dlg-foot"), btns = Array.from(box.querySelectorAll("button")), main = btns[0], label = main.textContent;
    if (main.disabled) return false;
    btns.forEach(function (b) { b.disabled = true; });
    main.textContent = "保存しています…"; $(errId).hidden = true;
    try { await fn(); }
    catch (e) {
      const r = reason(e);
      if (!box.isConnected) { failToast(e); return false; }     // 待つ間に閉じられていた
      btns.forEach(function (b) { b.disabled = false; });
      main.textContent = label;
      err(errId, "保存できませんでした" + (r ? "：" + r : "") + "。入力した内容は残っています。もう一度押してください");
      return false;
    }
    if (box.isConnected) { if (after) after(); else closeDialog(); }
    ctx.toast(okText);
    return true;
  }
  function guard(admin) {
    if (admin ? ctx.isAdmin() : ctx.canWrite()) return true;
    ctx.toast(admin ? "この操作は管理者だけができます" : "編集する権限がありません（閲覧のみ）");
    return false;
  }
  const opt = function (list, cur) {
    return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(cur) ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("");
  };

  /* ---------- ボールの持ち主を選ぶ（何人でも） ---------- */
  /** o.item があれば、選んだらすぐ保存する。o.auto があれば「自動」も選べる（true なら選んだ状態） */
  function ballPick(o) {
    const P = ctx.P, chip = function (v, on, inner) { return '<label class="bchip"><input type="checkbox" value="' + esc(v) + '"' + (on ? " checked" : "") + ">" + inner + "</label>"; };
    return '<fieldset class="ballpick"' + (o.id ? ' id="' + esc(o.id) + '"' : "") + (o.item ? ' data-ballitem="' + esc(o.item) + '"' : "") + "><legend>ボールの持ち主（何人でも選べます）</legend>"
      + (o.auto === undefined ? "" : chip("__auto", o.auto, "自動（戻し待ちならクライアント）"))
      + Object.keys(P).map(function (k) { return chip(k, o.sel.indexOf(k) >= 0, '<i class="dot" style="--c:' + esc(P[k].color) + '"></i>' + esc(P[k].name)); }).join("")
      + (Object.keys(P).length ? "" : '<span class="note">メンバーがまだいません</span>') + "</fieldset>" + (o.note ? '<p class="note" style="margin:0">' + esc(o.note) + "</p>" : "");
  }
  /** 選んだ人。「自動」なら null */
  function pickedBalls(box) {
    const l = Array.from(box.querySelectorAll("input:checked")).map(function (x) { return x.value; });
    return l.indexOf("__auto") >= 0 ? null : l;
  }

  /* ---------- 納品元・納品先・返送 ---------- */
  const placeChip = function (p, on) { return '<label class="bchip"' + (p.note ? ' title="' + esc(p.note) + '"' : "") + '><input type="checkbox" value="' + esc(p.id) + '"' + (on ? " checked" : "") + ">" + esc(p.name) + "</label>"; };
  function placePick(id, legend, sel) {
    const add = ctx.store.state.me.scope !== "assigned";
    return '<fieldset class="ballpick placepick" id="' + id + '"><legend>' + legend + "（いくつでも選べます）</legend>"
      + ctx.E.placesOf(ctx.BASE.meta).map(function (p) { return placeChip(p, (sel || []).indexOf(p.id) >= 0); }).join("")
      + (add ? '<span class="padd"><input maxlength="60" placeholder="ほかの場所" aria-label="' + legend + 'に足す場所の名前"><button type="button" class="btn ghost small" data-action="place-add" data-box="' + id + '">＋ 場所を足す</button></span>' : "") + "</fieldset>";
  }
  const pickedPlaces = function (id) { return Array.from($(id).querySelectorAll("input:checked")).map(function (x) { return x.value; }); };
  /** 場所を、案件の一覧に足して選ぶ。入力中の画面はそのまま残す */
  async function addPlace(boxId, btn) {
    const box = $(boxId), inp = box.querySelector(".padd input"), name = inp.value.trim();
    if (!name) { inp.focus(); return; }
    let id = (ctx.E.placesOf(ctx.BASE.meta).find(function (p) { return p.name === name; }) || {}).id;
    if (!id) {
      btn.disabled = true;
      try { id = await ctx.store.addPlace(name); } catch (e) { btn.disabled = false; failToast(e); return; }
      btn.disabled = false;
      document.querySelectorAll("#dlg-body .placepick").forEach(function (b) { b.querySelector(".padd").insertAdjacentHTML("beforebegin", placeChip({ id: id, name: name }, false)); });
      ctx.toast("場所「" + name + "」を足しました");
    }
    if (!box.isConnected) return;
    Array.from(box.querySelectorAll("input[type=checkbox]")).forEach(function (x) { if (x.value === id) x.checked = true; });
    inp.value = ""; dirty = true;
  }
  /** 項目の編集画面に出す、納品と返送の欄。使わない領域では隠す */
  function shipHtml(it) {
    const names = [], f = it.fields || {}, from = !it.vendor && f["発注先"] ? String(f["発注先"]) : "", r = it.ret || {};
    ctx.BASE.items.forEach(function (i) { [i.vendor, i.fields && i.fields["発注先"]].forEach(function (v) { if (v && names.indexOf(v) < 0) names.push(v); }); });
    return '<div id="ie-ship"><h4 class="sec">納品</h4>'
      + '<label class="field">納品元の業者<input id="ie-vendor" list="ie-vendors" maxlength="200" value="' + esc(it.vendor || "") + '"><datalist id="ie-vendors">' + names.map(function (v) { return '<option value="' + esc(v) + '">'; }).join("") + "</datalist></label>"
      + (from ? '<p class="note" style="margin:4px 0 0">補足項目の発注先は「' + esc(from) + '」です。<button type="button" class="btn ghost small" data-action="vendor-copy" data-v="' + esc(from) + '">納品元にも入れる</button></p>' : "")
      + placePick("ie-to", "納品先", it.to)
      + '</div><div id="ie-ret"><h4 class="sec">返送</h4><div class="grid2"><label class="field">返送の有無<select id="ie-rn">' + opt([["", "まだ決まっていない"], ["no", "なし"], ["yes", "あり"]], it.ret ? (r.need ? "yes" : "no") : "") + "</select></label></div>"
      + '<div id="ie-retmore">' + placePick("ie-rto", "返送先", r.to)
      + '<div class="grid2"><label class="field">返送の期限<input id="ie-rd" type="date" value="' + esc(r.due || "") + '"></label>'
      + '<label class="check" style="align-self:end"><input id="ie-rdone" type="checkbox"' + (r.done ? " checked" : "") + "> 返送済み</label></div>"
      + '<p class="note" style="margin:0">期限が近づくと、ボールの持ち主にメールで知らせます。納品が終わっても、返送するまでは「返送待ち」で残ります。</p></div></div>';
  }
  function showShip(it) {
    const E = ctx.E, a = $("ie-area").value;
    $("ie-ship").hidden = E.DELIVERY_AREAS.indexOf(a) < 0 && !(it && (it.vendor || (it.to || []).length));
    $("ie-ret").hidden = E.RETURN_AREAS.indexOf(a) < 0 && !(it && it.ret);
    $("ie-retmore").hidden = $("ie-rn").value !== "yes";
  }

  /* ---------- 中止・廃止 ---------- */
  const stopFields = function (id, s, none) { return '<div class="grid2"><label class="field">状態<select id="' + id + '">' + opt((none ? [["", "中止・廃止ではない"]] : []).concat(Object.keys(ctx.E.STOPS).map(function (k) { return [k, ctx.E.STOPS[k]]; })), s ? s.kind : "") + '</select></label><label class="field">理由（任意）<input id="' + id + '-why" maxlength="500" value="' + esc(s ? s.why || "" : "") + '"></label></div>'; };
  function readStop(id, old) {
    const k = $(id).value;
    return k ? { kind: k, why: $(id + "-why").value.trim(), on: old && old.kind === k && old.on ? old.on : ctx.E.toIso(ctx.today) } : null;
  }
  function openStop(id) {
    if (!guard(false)) return;
    const it = ctx.BASE.items.find(function (i) { return i.id === id; });
    if (!it) return;
    openDialog("中止・廃止にする", '<p style="margin:0"><b>' + esc(it.name) + "</b></p>" + stopFields("sp-kind", null)
      + '<p class="note" style="margin:0">消さずに、斜線を付けて残します。期限の知らせや件数からは外れます。返送が残っていても、期限は知らせません。あとから元に戻せます。</p>'
      + foot("sp-err", '<button type="button" class="btn" data-action="stop-save" data-id="' + esc(id) + '">この内容にする</button><button type="button" class="btn ghost" data-action="task-back" data-item="' + esc(id) + '">戻る</button>'));
  }
  /** 項目の一部だけを直して、保存する */
  function patchItem(id, fn) {
    const it = ctx.BASE.items.find(function (i) { return i.id === id; });
    if (!it) return Promise.reject(new Error("この項目は、ほかの人が削除しました"));
    const c = clone(it); fn(c);
    return ctx.store.setItem(c);
  }
  async function saveStop(id) {
    if (!guard(false)) return;
    const s = readStop("sp-kind");
    await submit("sp-err", ctx.E.STOPS[s.kind] + "にしました", function () { return patchItem(id, function (c) { c.stop = s; }); });
  }
  async function quick(id, okText, fn) {
    if (!guard(false)) return;
    try { await patchItem(id, fn); ctx.toast(okText); } catch (e) { failToast(e); ctx.render(); }
  }

  /* ---------- 提出とお戻しの日程を、本番日から並べる ---------- */
  function roundsHtml(it) {
    const T = window.BoardTemplate, ev = ctx.BASE.events[0], r = /台本/.test(it.name || "") ? T.ROUNDS.script : T.ROUNDS.other;
    const n = function (id, v, max) { return '<input type="number" min="0" max="' + max + '" inputmode="numeric" id="' + id + '" value="' + v + '">'; };
    return '<details class="rounds"><summary class="note">本番日から、提出とお戻しの日程を自動で並べる</summary>' + (ev ? '<div class="tp-r"><span>初稿 ' + n("rd-from", r.from, 365) + " 日前</span><span>お戻し " + n("rd-back", r.back, 8) + " 回</span><span>FIX " + n("rd-fix", r.fix, 365) + ' 日前</span><button type="button" class="btn ghost small" data-action="rounds-fill">この内容で並べる</button></div><p class="note" style="margin:0">本番 ' + esc(ev.start.replace(/-/g, "/")) + " から数えます。いまの「提案」「お戻し」「FIX」の日程は入れ替わり、ほかの日程は残ります。</p>"
      : '<p class="note">先に「設定」で、本番の日を入れてください。</p>') + "</details>";
  }
  function fillRounds() {
    const E = ctx.E, v = ["from", "back", "fix"].map(function (k) { const x = $("rd-" + k).value; return x === "" ? NaN : Math.floor(Number(x)); }), ev = ctx.BASE.events[0];
    if (v.some(function (x) { return !(x >= 0 && x <= 365); }) || v[1] > 8 || v[0] < v[2]) return err("ie-err", "日数と回数を確かめてください（初稿は FIX より前、お戻しは8回まで）");
    $("ie-err").hidden = true;
    const plan = window.BoardTemplate.planner({ start: E.dayNumber(ev.start), end: E.dayNumber(ev.end), today: ctx.today, holidays: (ctx.BASE.meta.holidays || []).map(E.dayNumber) });
    const add = plan.rounds({ from: v[0], back: v[1], fix: v[2] }).map(function (s) { return { label: s.label, date: E.toIso(s.n), kind: s.kind }; });
    Rows.fill("ie-ms", Rows.raw("ie-ms").filter(function (r) { return r.kind !== "show" && r.kind !== "back" && !/FIX$/.test(r.label); }).concat(add).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }));
    ctx.toast("日程を並べました。「保存」で決まります", true); setTimeout(function () { $("toast").hidden = true; }, 3000);
  }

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
    const cats = Array.from(new Set(B.items.map(function (i) { return i.cat; }).filter(Boolean)));
    const cost = Rows.costsOf(it);
    const html = (ex || ctx.store.state.me.scope === "assigned" ? "" : '<div class="row" style="margin-top:0"><button type="button" class="btn ghost small" data-action="tpl-add">ひな形から選んで足す</button></div>') +
      '<label class="field">名前<input id="ie-name" value="' + esc(it.name || "") + '"></label>'
      + '<div class="grid2"><label class="field">領域<select id="ie-area" ' + (ex ? "disabled" : "") + ">" + opt(B.meta.areas.map(function (a) { return [a.id, a.name]; }), area.id) + "</select></label>"
      + '<label class="field">種類（例：備品・台本）<input id="ie-cat" list="ie-cats" value="' + esc(it.cat || "") + '"><datalist id="ie-cats">' + cats.map(function (c) { return '<option value="' + esc(c) + '">'; }).join("") + "</datalist></label>"
      + '<label class="field">優先度<select id="ie-prio">' + opt([["", "なし"], ["high", "高"], ["mid", "中"], ["low", "低"]], it.priority || "") + "</select></label></div>"
      + ballPick({ id: "ie-ball", sel: E.ballsOf(it), auto: it.ball === undefined, note: "誰も選ばないと「未設定」になります。" })
      + '<h4 class="sec">次にやること</h4>'
      + '<div class="grid2"><label class="field">内容<input id="ie-nt" value="' + esc(it.next ? it.next.text : "") + '"></label>'
      + '<label class="field">期限<input id="ie-nd" type="date" value="' + esc(it.next && it.next.due ? it.next.due : "") + '"></label>'
      + '<label class="field">待ちの理由（任意）<input id="ie-wait" value="' + esc(it.wait || "") + '"></label></div>'
      + shipHtml(it)
      + '<h4 class="sec">工程の状態</h4><div class="grid2" id="ie-stages">' + stageSelects(area, it.stages) + "</div>"
      + '<h4 class="sec">中止・廃止</h4>' + stopFields("ie-stop", it.stop, true)
      + '<h4 class="sec">日程</h4>' + Rows.html("ie-ms", "ms", (it.ms || []).map(function (m) { return { label: m[0], date: m[1], kind: m[2] }; })) + roundsHtml(it)
      + '<h4 class="sec">金額</h4>' + (cost.moved ? '<p class="note" style="margin:0">補足項目にあった数量と金額を、ここに移しました。単価が分かるものは「単価×個数」に切り替えられます。保存すると確定します。</p>' : "")
      + Rows.html("ie-costs", "costs", cost.costs)
      + '<h4 class="sec">補足項目</h4>' + Rows.html("ie-fields", "fields", Object.keys(cost.fields).map(function (k) { return { name: k, value: cost.fields[k] }; }).concat(area.id === "seisaku" ? ["使用箇所", "形式", "部数", "加工・仕上げ"].filter(function (k) { return !(k in cost.fields); }).map(function (k) { return { name: k, value: "" }; }) : []))
      + '<h4 class="sec">画像・ファイル</h4><label class="field">付けるファイル（1つ 10MB まで。いくつでも選べます）<input id="ie-files" type="file" multiple></label>'
      + '<details' + ((it.links || []).length ? " open" : "") + '><summary class="note">URL で付ける</summary>' + Rows.html("ie-links", "links", it.links) + "</details>"
      + '<label class="field">メモ<textarea id="ie-note" rows="3">' + esc(it.note || "") + "</textarea></label>"
      + '<details' + (it.size ? " open" : "") + '><summary class="note">サイズ・No.</summary><div class="grid2"><label class="field">サイズ<input id="ie-size" value="' + esc(it.size || "") + '"></label>'
      + '<label class="field">No.（空なら自動）<input id="ie-no" type="number" step="0.5" min="0" value="' + esc(it.no == null ? "" : it.no) + '"></label></div></details>'
      + foot("ie-err", '<button type="button" class="btn" data-action="item-save" data-id="' + esc(ex ? ex.id : "") + '" data-nid="' + esc(ctx.store.newId("i")) + '">保存</button>'
      + '<button type="button" class="btn ghost" data-action="close-dialog">キャンセル</button>'
      + (ex && ctx.isAdmin() ? '<button type="button" class="btn ghost danger" data-action="item-delete" data-id="' + esc(ex.id) + '">この項目を削除</button>' : ""), true);
    openDialog(ex ? "項目を編集" : "項目を追加", html);
    showShip(it);
  }

  function onChange(e) {
    if (e.target.id === "pe-login") {
      const nm = $("pe-name");
      if (e.target.value && nm && !nm.value.trim()) nm.value = acctNames[e.target.value] || "";
      return true;
    }
    if (e.target.id === "ie-rn") { $("ie-retmore").hidden = e.target.value !== "yes"; return true; }
    const box = e.target.closest && e.target.closest(".ballpick:not(.placepick)");
    if (box) { // 「自動」と人は、どちらかだけ
      if (e.target.checked) box.querySelectorAll("input:checked").forEach(function (x) { if (x !== e.target && (x.value === "__auto" || e.target.value === "__auto")) x.checked = false; });
      if (box.dataset.ballitem) setBall(box.dataset.ballitem, pickedBalls(box));
      return true;
    }
    if (e.target.id !== "ie-area") return false;
    const area = ctx.BASE.meta.areas.find(function (a) { return a.id === e.target.value; });
    if (area) $("ie-stages").innerHTML = stageSelects(area, []);
    showShip(null);
    return true;
  }

  async function saveItemFromForm(id, nid) {
    if (!guard(false)) return;
    const B = ctx.BASE;
    const ex = id ? B.items.find(function (i) { return i.id === id; }) : null;
    const name = $("ie-name").value.trim();
    if (!name) { $("ie-name").focus(); return err("ie-err", "名前を入れてください"); }
    const got = {};
    for (const k of ["ms", "costs", "fields", "links"]) {
      const r = Rows.read("ie-" + k);
      if (r.error) return err("ie-err", r.error);
      got[k] = r.value;
    }
    const area = B.meta.areas.find(function (a) { return a.id === $("ie-area").value; });
    const item = ex ? clone(ex) : { id: nid, tasks: [] };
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
    if (got.fields.length) { item.fields = {}; got.fields.forEach(function (f) { item.fields[f[0]] = f[1]; }); } else delete item.fields;
    if (got.costs.length) item.costs = got.costs; else delete item.costs;
    const b = pickedBalls($("ie-ball"));
    if (b === null) delete item.ball; else item.ball = ctx.E.packBall(b);
    const nt = $("ie-nt").value.trim(), nd = $("ie-nd").value;
    item.next = nt || nd ? { text: nt, due: nd || null } : null;
    item.ms = got.ms;
    if (!$("ie-ship").hidden) { set("vendor", $("ie-vendor").value.trim()); const to = pickedPlaces("ie-to"); set("to", to.length ? to : null); }
    if (!$("ie-ret").hidden) { const n = $("ie-rn").value; set("ret", !n ? null : n === "no" ? { need: false } : { need: true, to: pickedPlaces("ie-rto"), due: $("ie-rd").value || null, done: $("ie-rdone").checked }); }
    set("stop", readStop("ie-stop", ex && ex.stop));
    if (got.links.length) item.links = got.links; else delete item.links;
    const Files = window.BoardFiles, files = Array.from($("ie-files").files), bad = files.map(Files.problem).filter(Boolean)[0];
    if (bad) return err("ie-err", bad);
    if (!await submit("ie-err", "「" + name + "」を保存しました", function () { return ctx.store.setItem(item); }) || !files.length) return;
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
  /* ---------- メンバーにいない人を指している項目を直す ---------- */
  /** [{ id, items: [項目ID], balls, tasks }] */
  function lostPeople() {
    const m = {}, at = function (k) { return m[k] || (m[k] = { id: k, items: [], balls: 0, tasks: 0 }); };
    const add = function (k, it, w) { if (!k || ctx.P[k]) return; const l = at(k); l[w]++; if (l.items.indexOf(it.id) < 0) l.items.push(it.id); };
    ctx.BASE.items.forEach(function (it) {
      ctx.E.ballsOf(it).forEach(function (b) { add(b, it, "balls"); });
      (it.tasks || []).forEach(function (t) { add(t.assignee, it, "tasks"); });
    });
    return Object.keys(m).map(function (k) { return m[k]; });
  }
  function openLost() {
    if (!guard(false)) return;
    const l = lostPeople(), P = ctx.P;
    if (!l.length) { ctx.toast("直すところはありません"); return; }
    const name = function (id) { return ctx.BASE.items.find(function (i) { return i.id === id; }).name; };
    openDialog("担当を選び直す",
      '<p style="margin:0">「メンバー・役職」にいない人が、担当やボールの持ち主になっています。代わりの人を選んでください。</p>'
      + (Object.keys(P).length ? "" : '<p class="nextbox">この案件には、メンバーが1人もいません。案件を消すつもりだったときは、「案件の管理」でもう一度「削除」を押してください。続けて使うときは、先に「メンバー・役職」で人を追加してください。</p>')
      + l.map(function (x, i) { return '<label class="field">いなくなった人' + (l.length > 1 ? " " + (i + 1) : "") + "（ボール " + x.balls + " 件・タスク " + x.tasks + ' 件）<select data-lost="' + esc(x.id) + '">' + opt([["", "未設定にする"]].concat(Object.keys(P).map(function (k) { return [k, P[k].name]; })), "") + '</select><span class="note">' + esc(x.items.slice(0, 4).map(name).join("、")) + (x.items.length > 4 ? " など" : "") + "</span></label>"; }).join("")
      + foot("ls-err", '<button type="button" class="btn" data-action="lost-save">保存</button><button type="button" class="btn ghost" data-action="close-dialog">キャンセル</button>', true));
  }
  async function saveLost() {
    if (!guard(false)) return;
    const to = {}, E = ctx.E;
    document.querySelectorAll("[data-lost]").forEach(function (s) { to[s.dataset.lost] = s.value || null; });
    const sw = function (k) { return Object.prototype.hasOwnProperty.call(to, k) ? to[k] : k; };
    const list = ctx.BASE.items.filter(function (it) { return E.ballsOf(it).concat((it.tasks || []).map(function (t) { return t.assignee; })).some(function (k) { return sw(k) !== k; }); }).map(function (it) {
      const c = clone(it), b = E.ballsOf(it);
      if (b.length) c.ball = E.packBall(b.map(sw).filter(function (k, i, a) { return k && a.indexOf(k) === i; }));
      (c.tasks || []).forEach(function (t) { t.assignee = sw(t.assignee); });
      return c;
    });
    await submit("ls-err", list.length + " 件の項目を直しました", function () { return ctx.store.saveItems(list); });
  }
  /** 一覧のカードから、工程の状態を変える */
  async function setStage(itemId, i, status) {
    if (!guard(false)) { ctx.render(); return; }
    const E = ctx.E, it = ctx.BASE.items.find(function (x) { return x.id === itemId; });
    if (!it || !E.STATUS[status]) return;
    const c = clone(it), area = ctx.BASE.meta.areas.find(function (a) { return a.id === it.area; }) || { stages: [], doneLabels: {} };
    while (c.stages.length <= i) c.stages.push("todo");
    c.stages[i] = status;
    const all = c.stages.every(function (s) { return s === "done" || s === "na"; });
    const label = (status === "done" && (area.doneLabels || {})[i]) || E.STATUS[status];
    try { await ctx.store.setItem(c); ctx.toast("「" + it.name + "」の" + (area.stages[i] || "工程") + "を「" + label + "」にしました" + (all ? "。すべての工程が終わりました" : "")); }
    catch (e) { failToast(e); ctx.render(); }
  }
  /** balls は持ち主の ID の配列。空なら未設定 */
  async function setBall(itemId, balls) {
    if (!guard(false)) { ctx.render(); return; }
    const it = ctx.BASE.items.find(function (i) { return i.id === itemId; });
    if (!it) return;
    const c = clone(it);
    c.ball = ctx.E.packBall(balls);
    const names = balls.map(function (k) { return ctx.P[k] ? ctx.P[k].name : ""; }).filter(Boolean).join("・");
    try { await ctx.store.setItem(c); ctx.toast(names ? "ボールの持ち主を「" + names + "」にしました" : "ボールを未設定にしました"); } catch (e) { failToast(e); ctx.render(); }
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
      + foot("te-err", '<button type="button" class="btn" data-action="task-save" data-item="' + esc(itemId) + '" data-id="' + esc(taskId || "") + '" data-nid="' + esc(ctx.store.newId("t")) + '">保存</button>'
      + (t ? "" : '<button type="button" class="btn ghost" data-action="task-save" data-more="1" data-item="' + esc(itemId) + '" data-nid="' + esc(ctx.store.newId("t")) + '">保存して、続けて追加</button>')
      + '<button type="button" class="btn ghost" data-action="task-back" data-item="' + esc(itemId) + '">戻る</button>'
      + (t ? '<button type="button" class="btn ghost danger" data-action="task-delete" data-item="' + esc(itemId) + '" data-id="' + esc(taskId) + '">削除</button>' : ""), true);
    openDialog(t ? "タスクを編集" : "タスクを追加", html);
    if (!t) $("te-title").focus();
  }
  async function saveTask(itemId, taskId, nid, more) {
    if (!guard(false)) return;
    const title = $("te-title").value.trim();
    if (!title) return err("te-err", "タスク名を入れてください");
    const it = ctx.BASE.items.find(function (i) { return i.id === itemId; });
    if (!it) return err("te-err", "この項目は、ほかの人が削除しました");
    const c = clone(it);
    c.tasks = c.tasks || [];
    const vals = { title: title, assignee: $("te-who").value || null, due: $("te-due").value || null, status: $("te-st").value };
    if (taskId) c.tasks = c.tasks.map(function (t) { return t.id === taskId ? Object.assign({}, t, vals) : t; });
    else c.tasks.push(Object.assign({ id: nid }, vals));
    await submit("te-err", "タスク「" + title + "」を保存しました", function () { return ctx.store.setItem(c); }, more ? function () { openTaskEditor(itemId, null); } : null);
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
        + '<p class="note" style="margin:0">アカウントは、「アクセス」で作ります。選ぶと、その人はこの案件を開けるようになり、「あなたの担当」が出ます。「担当分のみ」のアカウントは、ここで結びつけた案件の担当だけ見えます。</p>' : "")
      + '<div class="grid2"><label class="field">名前<input id="pe-name" value="' + esc(p ? p.name : "") + '"></label>'
      + '<label class="field">役職（デザイナー、営業など）<input id="pe-title" value="' + esc(p ? p.title : "") + '"></label></div>'
      + '<div class="grid2"><label class="field">所属<select id="pe-org">' + opt([["自社", "自社"], ["外部", "外部（取引先・施工会社など）"]], p ? p.org : "自社") + "</select></label>"
      + '<label class="field">色<input id="pe-color" type="color" value="' + esc(p ? p.color : "#2f7f79") + '"></label></div>'
      + '<label class="field">想定の権限（表示用）<select id="pe-perm">' + opt(Object.keys(E.PERMS).map(function (k) { return [k, E.PERMS[k]]; }), p ? p.perm : "editor") + "</select></label>"
      + '<label class="check"><input id="pe-client" type="checkbox" ' + (p && p.client ? "checked" : "") + '> クライアント（工程が「戻し待ち」のとき、ボールをこの人に自動で渡す）</label>'
      + '<label class="field">メールアドレス（期限メールの宛先）<input id="pe-email" type="email" autocomplete="off" value="' + esc(p && p.email ? p.email : "") + '" placeholder="name@example.com"></label>'
      + '<p class="note" style="margin:0">入れると、期限超過・間近のタスクがある日の朝に、メールが届きます（複数の案件に出ている人にも、1通にまとめて届きます）。</p>'
      + '<label class="check"><input id="pe-nomail" type="checkbox" ' + (p && p.noMail ? "checked" : "") + '> この人には期限メールを送らない</label>'
      + foot("pe-err", '<button type="button" class="btn" data-action="person-save" data-id="' + esc(id || "") + '" data-nid="' + esc(ctx.store.newId("p")) + '">保存</button>'
      + '<button type="button" class="btn ghost" data-action="close-dialog">キャンセル</button>'
      + (p ? '<button type="button" class="btn ghost danger" data-action="person-delete" data-id="' + esc(id) + '">削除</button>' : ""), true);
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
  async function savePerson(id, nid) {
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
    await submit("pe-err", "「" + name + "」を保存しました", function () { return ctx.store.setPerson(id || nid, p); });
  }
  async function deletePerson(id) {
    if (!guard(true)) return;
    const used = ctx.BASE.items.filter(function (i) { return ctx.E.holds(i, id) || (i.tasks || []).some(function (t) { return t.assignee === id; }); });
    if (used.length) { err("pe-err", "項目・タスク " + used.length + " 件で使われています。先に担当を変えてください。"); return; }
    if (!window.confirm("「" + ctx.P[id].name + "」を削除します。")) return;
    try { await ctx.store.deletePerson(id); closeDialog(); ctx.toast("削除しました"); }
    catch (e) { failToast(e); }
  }

  /* ---------- 設定（管理者） ---------- */
  let placesAtOpen = [];
  /** 領域ごとの項目数（完了・中止も含む） */
  function areaCounts() {
    const n = {};
    ctx.BASE.items.forEach(function (i) { n[i.area] = (n[i.area] || 0) + 1; });
    return n;
  }
  function openSettings() {
    if (!guard(true)) return;
    const B = ctx.BASE, places = ctx.E.placesOf(B.meta);
    placesAtOpen = places.map(function (p) { return p.id; });
    openDialog("案件の設定",
      '<label class="field">案件の名前<input id="st-title" value="' + esc(B.meta.title) + '"></label>'
      + '<label class="field">概要<textarea id="st-about" rows="2" maxlength="1000">' + esc(B.meta.about || "") + "</textarea></label>"
      + areaPick(areaChoices(B.meta.areas), function (id) { return B.meta.areas.some(function (a) { return a.id === id; }); }, areaCounts())
      + '<p class="note" style="margin:0">項目が入っている領域は、外せません。</p>'
      + '<label class="field">ボードの URL（期限メールの末尾に載せる。https:// から）<input id="st-url" value="' + esc(B.meta.url || "") + '"></label>'
      + '<h4 class="sec">本番</h4>' + Rows.html("st-ev", "events", B.events)
      + '<h4 class="sec">場所（納品先・返送先）</h4>' + Rows.html("st-pl", "places", places)
      + '<h4 class="sec">共通資料</h4>' + Rows.html("st-mat", "materials", B.materials)
      + '<h4 class="sec">休日（土日は自動）</h4>' + Rows.html("st-hol", "days", (B.meta.holidays || []).map(function (d) { return { date: d }; }), "flow")
      + '<h4 class="sec">Gemini に送らない言葉（社名・取引先名など）</h4>' + Rows.html("st-hide", "words", (B.meta.hide || []).map(function (w) { return { word: w }; }), "flow")
      + foot("st-err", '<button type="button" class="btn" data-action="settings-save">保存</button><button type="button" class="btn ghost" data-action="close-dialog">キャンセル</button>', true));
  }
  async function saveSettings() {
    if (!guard(true)) return;
    const E = ctx.E;
    const got = {};
    for (const k of ["ev", "pl", "mat", "hol", "hide"]) {
      const r = Rows.read("st-" + k);
      if (r.error) return err("st-err", r.error);
      got[k] = r.value;
    }
    const counts = areaCounts(), choices = areaChoices(ctx.BASE.meta.areas), picked = pickedAreas("dlg-body", choices);
    const areas = choices.filter(function (a) { return counts[a.id] || picked.indexOf(a) >= 0; }); // 開いている間に項目が増えた領域も残す
    if (!areas.length) return err("st-err", "使う領域を、1つ以上選んでください");
    // 開いている間に、ほかの人が足した場所は残す
    const places = got.pl.concat(E.placesOf(ctx.BASE.meta).filter(function (p) { return placesAtOpen.indexOf(p.id) < 0 && !got.pl.some(function (g) { return g.name === p.name; }); }));
    const gone = E.placesOf(ctx.BASE.meta).map(function (p) { return { p: p, n: ctx.BASE.items.filter(function (i) { return (i.to || []).concat(i.ret && i.ret.to || []).indexOf(p.id) >= 0; }).length }; })
      .find(function (x) { return x.n && !places.some(function (g) { return g.id === x.p.id; }); });
    if (gone) return err("st-err", "場所「" + gone.p.name + "」は、" + gone.n + " 件の項目で使われているので消せません。名前を直すことはできます。入力し直すときは、いったん閉じてください");
    const url = $("st-url").value.trim();
    if (url && !/^https:\/\//.test(url)) return err("st-err", "ボードの URL は https:// から始めてください");
    const meta = Object.assign({}, ctx.BASE.meta, { title: $("st-title").value.trim() || "案件ボード", areas: areas, holidays: got.hol, updated: E.toIso(ctx.today) });
    if (url) meta.url = url; else delete meta.url;
    const about = $("st-about").value.trim();
    if (about) meta.about = about; else delete meta.about;
    meta.hide = got.hide.slice(0, 300);
    meta.places = places;
    await submit("st-err", "設定を保存しました", function () { return ctx.store.setConfig({ meta: meta, events: got.ev, materials: got.mat }); });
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
    add("いまボールを持っている項目", d.balls, E.ballLine);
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
      const pj = u.role === "admin" ? "すべて" : (u.projects.length ? u.projects.map(pname).join("、") : "");
      return "<tr><td>" + esc(u.login) + "</td><td>" + esc(u.name) + "</td><td>" + esc(ROLE_LABEL[u.role] || u.role) + "</td><td>" + esc(SCOPE_LABEL[u.scope] || u.scope) + "</td><td>" + (pj ? esc(pj) : '<b class="err">なし（何も開けません）</b>')
        + "</td><td>" + (u.active ? "有効" : "停止中") + "</td><td>" + esc(u.note) + '</td><td><button type="button" class="btn ghost small" data-action="user-edit" data-login="' + esc(u.login) + '">変更</button> <button type="button" class="btn ghost small danger" data-action="user-delete" data-login="' + esc(u.login) + '">削除</button></td></tr>';
    }).join("");
    const edit = !!prefill;
    const u = prefill || { role: "editor", scope: "all", active: true, projects: ctx.store.state.project ? [ctx.store.state.project] : [] }; // 新しい人は、いま開いている案件に入れておく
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
      + foot("us-err", '<button type="button" class="btn" data-action="user-save" data-from="' + esc(edit ? u.login : "") + '">' + (edit ? "保存" : "作成") + '</button>'
      + (edit ? '<button type="button" class="btn ghost" data-action="user-new">新しく作る</button>' : "")
      + '<button type="button" class="btn ghost" data-action="close-dialog">閉じる</button>', true));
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
    if (user.role !== "admin" && !projects.length && document.querySelector(".us-proj") && !window.confirm("「入れる案件」が選ばれていません。このままだと、ログインしても案件が1つも出ません。このまま保存しますか？")) return;
    if (pw) user.password = pw;
    // パスワードを決めたときだけ、本人に伝えるために画面を残す
    const notice = "ID <b>" + esc(login) + "</b>、パスワード <b>" + esc(pw) + "</b> を本人に伝えてください。この画面を閉じると、パスワードは見られなくなります。";
    await submit("us-err", renamed ? "ログインIDを " + login + " に変えました" : "「" + user.name + "」を保存しました", async function () {
      if (renamed) await ctx.store.renameUser(from, user); else await ctx.store.setUser(user);
      if (pw) try { userCache = await ctx.store.listUsers(); } catch (e) { /* 保存はできている。一覧は次に開いたときに直る */ }
    }, pw ? function () { renderUsers(null, "保存しました。" + notice); } : null);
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
      + foot("pw-err", '<button type="button" class="btn" data-action="password-save">変える</button><button type="button" class="btn ghost" data-action="close-dialog">キャンセル</button>'));
  }
  async function savePassword() {
    const a = $("pw-old").value, b = $("pw-new").value;
    if (b.length < 8) return err("pw-err", "新しいパスワードは8文字以上にしてください");
    if (b !== $("pw-new2").value) return err("pw-err", "新しいパスワードが、2回で一致しません");
    await submit("pw-err", "パスワードを変えました", function () { return ctx.store.changePassword(a, b); });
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
    if (!ctx.isAdmin()) return '<div class="panel empty-state" id="start-panel"><h2>入れる案件がありません</h2><p class="note">ログインはできています。管理者に、下の ID を伝えて、「アクセス」の「入れる案件」に加えてもらってください。加わると、少し待つとここに出ます。</p><p>あなたの ID：<b>' + esc(ctx.store.state.me.id) + "</b></p></div>";
    return '<div class="panel empty-state" id="start-panel"><h2>最初の案件を作る</h2>'
      + '<p>案件の名前を入れてください。あとから、いくつでも追加できます（上のメニュー）。</p>'
      + '<div class="row"><button type="button" class="btn" data-action="project-new">ひな形から案件を作る</button></div><p class="note">または、空の案件から始めます。</p>'
      + '<div class="loginform"><label class="field">案件の名前<input id="sp-name" autocomplete="off" placeholder="例：冬のマルシェ"></label>'
      + areaPick(areaChoices(), function () { return true; })
      + '<p class="err" id="sp-err" hidden></p>'
      + '<button type="button" class="btn ghost" data-action="start-blank">空の案件を作って始める</button>'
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
      "close-dialog": function () { if (mayClose()) closeDialog(); },
      "item-new": function () { openItemEditor(null, ctx.currentArea()); },
      "item-edit": function () { openItemEditor(d.id); },
      "item-save": function () { saveItemFromForm(d.id, d.nid); },
      "item-delete": function () { deleteItem(d.id); },
      "tpl-add": function () { window.BoardTemplate.openAdd(); },
      "tpl-add-save": function () { window.BoardTemplate.saveAdd(); },
      "rounds-fill": fillRounds,
      "place-add": function () { addPlace(d.box, el); },
      "vendor-copy": function () { $("ie-vendor").value = d.v; dirty = true; el.closest("p").remove(); },
      "stop-open": function () { openStop(d.id); },
      "stop-save": function () { saveStop(d.id); },
      "stop-undo": function () { quick(d.id, "元に戻しました", function (c) { delete c.stop; }); },
      "ret-done": function () { quick(d.id, d.to ? "返送済みにしました" : "返送待ちに戻しました", function (c) { c.ret.done = !!d.to; }); },
      "task-new": function () { openTaskEditor(d.item, null); },
      "task-edit": function () { openTaskEditor(d.item, d.id); },
      "task-save": function () { saveTask(d.item, d.id, d.nid, !!d.more); },
      "task-delete": function () { deleteTask(d.item, d.id); },
      "task-back": function () { if (mayClose()) ctx.openItem(d.item); },
      "person-new": function () { openPersonEditor(null); },
      "person-edit": function () { openPersonEditor(d.id); },
      "person-save": function () { savePerson(d.id, d.nid); },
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
      "project-new": function () { window.BoardTemplate.open(); },
      "project-create": function () { window.BoardTemplate.create(); },
      "projects": openProjects,
      "lost-open": openLost,
      "lost-save": saveLost,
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

  // 保存していない入力があるときは、閉じる前に確かめる（Esc キーも同じ）
  $("dlg").addEventListener("input", function (e) { if (!e.target.dataset.stage) dirty = true; });
  $("dlg").addEventListener("keydown", function (e) { const b = e.key === "Enter" && !e.isComposing && e.target.closest(".padd"); if (b) { e.preventDefault(); b.querySelector("button").click(); } });
  $("dlg").addEventListener("cancel", function (e) { if (e.target === $("dlg") && !mayClose()) e.preventDefault(); });

  window.BoardEditor = {
    ui: { openDialog: openDialog, closeDialog: closeDialog, err: err, guard: guard, opt: opt, ballPick: ballPick, pickedBalls: pickedBalls, foot: foot, submit: submit, areaPick: areaPick, areaChoices: areaChoices, pickedAreas: pickedAreas }, // minutes.js が使う
    init: init, handle: handle, onChange: onChange, onInput: onInput,
    setTaskStatus: setTaskStatus, setStage: setStage, lostPeople: lostPeople, setBall: setBall, ballPick: ballPick, emptyState: emptyState,
    openItemEditor: openItemEditor, openPersonEditor: openPersonEditor, openDigest: openDigest
  };
})();
