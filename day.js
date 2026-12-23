/*
 * day.js — 「備品リスト」と「当日」（プログラム・登壇者・香盤表・スタッフ）の画面。
 * 1行ずつ、別のデータとして保存する（当日に何人かで同時にチェックしても、消し合わないように）。
 *   行の種類 k … gear 備品 ／ prog プログラム ／ cast 登壇者 ／ staff スタッフ ／ col 香盤表の列 ／ ent 香盤表の予定（t：day 全体・shift スタッフ）
 */
(function () {
  "use strict";
  let ctx = null, ui = null, T = null;
  const $ = function (id) { return document.getElementById(id); };
  const esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  const st = { tab: "prog", by: "all", rest: false, closed: {} };
  const BY = ["自社", "主催者", "会場備品", "主催者 or 自社", "会場備品 or 自社"], UNITS = ["個", "式", "台", "部", "冊", "本", "脚", "枚", "セット"], YN = [["", "未確認"], ["あり", "あり"], ["なし", "なし"]];
  /** 表と、それが入る領域 */
  const TABLES = [["prog", "プログラム", "shinko"], ["cast", "登壇者", "shinko"], ["day", "当日香盤表", "unei"], ["shift", "スタッフ香盤表", "unei"], ["staff", "スタッフ", "unei"]];

  const all = function () { return ctx.BASE.rows || []; };
  const byN = function (a, b) { return (a.n || 0) - (b.n || 0) || (a.id < b.id ? -1 : 1); };
  const list = function (k, t) { return all().filter(function (r) { return r.k === k && !r.item && (!t || r.t === t); }).sort(byN); };
  const find = function (id) { return all().find(function (r) { return r.id === id; }); };
  const canEdit = function () { return ctx.canWrite() && ctx.store.state.me.scope !== "assigned"; };
  const lastN = function () { return all().reduce(function (m, r) { return Math.max(m, r.n || 0); }, 0); };
  const btn = function (a, label, data, cls) { return '<button type="button" class="btn ' + (cls || "ghost small") + '" data-day="' + a + '"' + Object.keys(data || {}).map(function (k) { return " data-" + k + '="' + esc(data[k]) + '"'; }).join("") + ">" + label + "</button>"; };
  const edit = function (r, name) { return canEdit() ? '<button type="button" class="btn ghost small edit" data-day="edit" data-id="' + esc(r.id) + '" aria-label="' + esc(name || r.name || "") + ' を編集">✎ 編集</button>' : ""; };

  /* ---------- 入力欄の決まり ---------- */
  const FORMS = {
    gear: { title: "備品", f: [["name", "備品名", "need"], ["sec", "セクション", "list", function () { return sections(); }], ["qty", "数"], ["unit", "単位", "list", function () { return UNITS; }], ["by", "手配", "list", function () { return BY; }], ["detail", "内容・置き場所"]] },
    prog: { title: "プログラム", f: [["name", "内容", "need"], ["lap", "長さ（分）", "num"], ["time", "開始時刻（空なら、前の続きから）", "time"], ["cast", "出演"], ["stage", "ステージ・映像・音響"], ["detail", "詳細", "area"]] },
    cast: { title: "登壇者", f: [["agenda", "アジェンダ", "list", function () { return list("prog").map(function (r) { return r.name; }); }], ["name", "名前"], ["kana", "読みがな"], ["post", "肩書き"], ["doc", "投影資料", "sel", YN], ["anim", "アニメーション", "sel", YN], ["movie", "動画", "sel", YN], ["sound", "動画の音", "sel", YN], ["ratio", "比率", "list", function () { return ["16:9", "4:3"]; }], ["font", "フォントの埋め込み", "sel", YN], ["pdf", "PDF でも受け取る", "sel", YN], ["note", "備考", "area"]] },
    staff: { title: "スタッフ", f: [["role", "業務内容・ポジション", "need"], ["name", "氏名"], ["type", "種別", "list", function () { return ["自社", "会場", "外部", "主催者"]; }], ["qty", "人数", "num"], ["radio", "インカムのチャンネル"], ["clear", "クリアカム", "sel", [["", "なし"], ["あり", "あり"]]], ["shirt", "Tシャツ"], ["note", "備考", "area"]] },
    col: { title: "香盤表の列", f: [["name", "列の名前（役割）", "need"], ["who", "担当する人の名前（任意）"]] },
    ent: { title: "予定", f: [["text", "内容", "need"], ["col", "列", "col"], ["pre", "前日の予定にする", "check"], ["from", "開始", "time"], ["to", "終了", "time"]] }
  };
  function sections() { const l = list("gear").map(function (r) { return r.sec; }).concat(T.SECTIONS); return l.filter(function (s, i) { return s && l.indexOf(s) === i; }); }

  function openForm(r, isNew) {
    if (!ui.guard(false)) return;
    const F = FORMS[r.k];
    const html = F.f.map(function (f) {
      const id = "dy-" + f[0], v = r[f[0]] == null ? "" : r[f[0]], type = f[2];
      if (type === "sel" || type === "col") return '<label class="field">' + f[1] + '<select id="' + id + '">' + ui.opt(type === "col" ? list("col", r.t).map(function (c) { return [c.id, c.name + (c.who ? "（" + c.who + "）" : "")]; }) : f[3], v) + "</select></label>";
      if (type === "area") return '<label class="field wide">' + f[1] + '<textarea id="' + id + '" rows="2" maxlength="1000">' + esc(v) + "</textarea></label>";
      if (type === "check") return '<label class="check" style="align-self:end"><input type="checkbox" id="' + id + '"' + (v ? " checked" : "") + "> " + f[1] + "</label>";
      return '<label class="field">' + f[1] + '<input id="' + id + '" maxlength="200" value="' + esc(v) + '"' + (type === "time" ? ' type="time"' : type === "num" ? ' type="number" min="0" inputmode="numeric"' : "") + (type === "list" ? ' list="' + id + '-l"' : "") + ">"
        + (type === "list" ? '<datalist id="' + id + '-l">' + f[3]().map(function (x) { return '<option value="' + esc(x) + '">'; }).join("") + "</datalist>" : "") + "</label>";
    }).join("");
    ui.openDialog(F.title + (isNew ? "を追加" : "を編集"), '<div class="grid2" id="dy-form">' + html + "</div>"
      + (isNew || r.k === "ent" ? "" : '<div class="row">' + btn("move", "↑ 1つ上へ", { id: r.id, to: -1 }) + btn("move", "↓ 1つ下へ", { id: r.id, to: 1 }) + "</div>")
      + (r.k === "col" && !isNew ? '<p class="note" style="margin:0">列を消すと、その列の予定も消えます。</p>' : "")
      + ui.foot("dy-err", btn("save", "保存", {}, "") + (isNew ? btn("save", "保存して、続けて追加", { more: 1 }, "ghost") : "") + '<button type="button" class="btn ghost" data-action="close-dialog">キャンセル</button>'
        + (isNew ? "" : btn("del", "削除", { id: r.id }, "ghost danger")), true));
    open_ = { r: r, isNew: isNew };
    if (isNew) $("dy-" + F.f[0][0]).focus();
  }
  let open_ = null;
  async function save(more) {
    if (!ui.guard(false) || !open_) return;
    const r = Object.assign({}, find(open_.r.id) || open_.r), F = FORMS[r.k];   // 開いている間に付いたチェックは残す
    for (const f of F.f) {
      const n = $("dy-" + f[0]), v = f[2] === "check" ? n.checked : n.value.trim();
      if (f[2] === "need" && !v) { n.focus(); return ui.err("dy-err", f[1].replace(/（.*/, "") + "を入れてください"); }
      if (v) r[f[0]] = v; else delete r[f[0]];
    }
    if (r.k === "gear" && !r.sec) r.sec = "そのほか";
    if (r.k === "ent") {
      if (!r.col) return ui.err("dy-err", "先に、列を足してください");
      if (r.pre) { delete r.from; delete r.to; }
      else if (!r.from || !r.to || r.to <= r.from) return ui.err("dy-err", "開始と終了の時刻を確かめてください");
    }
    const label = r.name || r.text || r.role || r.agenda || "登壇者", o = open_;
    if (await ui.submit("dy-err", "「" + label + "」を保存しました", function () { return ctx.store.setRows([r]); }, more ? function () {
      openForm(Object.assign({ id: ctx.store.newId("r"), k: r.k, n: lastN() + 1 }, r.t ? { t: r.t } : {}, r.k === "gear" ? { sec: r.sec, by: r.by, unit: r.unit } : r.k === "ent" ? { col: r.col, from: r.to } : r.k === "cast" ? { agenda: r.agenda } : {}), true);
    } : null) && !more && open_ === o) open_ = null;
  }
  async function write(rows, del, okText) {
    if (!ui.guard(false)) return;
    try { await ctx.store.setRows(rows, del); if (okText) ctx.toast(okText); }
    catch (e) { ctx.toast("保存できませんでした" + (e.message ? "：" + e.message : "")); ctx.render(); }
  }
  function remove(id) {
    const r = find(id); if (!r) return;
    const kids = r.k === "col" ? all().filter(function (x) { return x.k === "ent" && x.col === id; }).map(function (x) { return x.id; }) : [];
    if (!window.confirm("「" + (r.name || r.text || r.role || r.agenda || "この行") + "」を削除します。" + (kids.length ? "予定 " + kids.length + " 件も消えます。" : "") + "元に戻せません。")) return;
    ui.closeDialog();
    write([], [id].concat(kids), "削除しました");
  }
  /** 並び順を1つ動かす（備品は、同じセクションの中で） */
  async function move(id, to) {
    const r = find(id); if (!r) return;
    const l = list(r.k, r.t).filter(function (x) { return r.k !== "gear" || x.sec === r.sec; }), i = l.findIndex(function (x) { return x.id === id; }), o = l[i + to];
    if (!o) { ctx.toast(to < 0 ? "いちばん上です" : "いちばん下です"); return; }
    await write([Object.assign({}, r, { n: o.n }), Object.assign({}, o, { n: r.n })], [], "動かしました");
  }

  /* ---------- 使えないとき・まだ空のとき ---------- */
  function blocked() {
    if (ctx.store.state.mode === "demo") return '<p class="empty">サンプル表示では、この画面は使えません。</p>';
    if (ctx.store.state.me.scope === "assigned") return '<p class="empty">「担当分のみ」の人には表示されません。</p>';
    if (!ctx.store.state.rows) return '<p class="empty">Apps Script が古い版のままです。Code.gs と core-engine.gs を貼り替えて、「デプロイを管理」から新バージョンでデプロイしてください。</p>';
    return "";
  }
  const fillBox = function (kinds, text) { return '<div class="panel empty-state"><p>' + text + "</p>" + (canEdit() ? btn("fill", "ひな形を入れる", { kinds: kinds }, "") : "") + "</div>"; };
  function fill(kinds) {
    const m = ctx.BASE.meta, l = T.rows(kinds.split(","), { time: m.time, guests: m.guests }), base = lastN();
    l.forEach(function (r) { r.n += base; });
    write(l, [], "ひな形を入れました");
  }

  /* ---------- 備品リスト ---------- */
  /** 制作物は、足すと自動でここに出る。チェックだけを別の行（id は "g-" と項目の ID）に持つ */
  function madeRows() {
    return ctx.allItems().filter(function (i) { return i.area === "seisaku"; }).map(function (i) {
      const s = find("g-" + i.id) || {}, f = i.fields || {}, c = (i.costs || []).filter(function (x) { return x.qty != null; });
      return { it: i, s: s, r: { id: "g-" + i.id, k: "gear", item: i.id, name: i.name, qty: f["部数"] || f["数量"] || (c.length === 1 ? c[0].qty + (c[0].unit || "") : ""), detail: f["使用箇所"] || "", by: i.vendor || "", ready: s.ready, seen: s.seen } };
    });
  }
  function viewGear() {
    const no = blocked(); if (no) return no;
    const base = list("gear"), made = madeRows(), shown = made.filter(function (m) { return !m.s.off; }), hidden = made.length - shown.length;
    const live = shown.filter(function (m) { return !m.it.cancelled; }), every = base.concat(live.map(function (m) { return m.r; }));
    const cnt = function (k) { return every.filter(function (r) { return r[k]; }).length; };
    const bys = every.map(function (r) { return r.item ? "制作物" : r.by; }).filter(function (b, i, l) { return b && l.indexOf(b) === i; });
    if (st.by !== "all" && bys.indexOf(st.by) < 0) st.by = "all";
    const pass = function (r) { return (st.by === "all" || (r.item ? "制作物" : r.by) === st.by) && (!st.rest || !r.ready); };
    const can = canEdit();
    const line = function (r, m) {
      const off = m && m.it.cancelled, chk = function (k, label) { return '<label class="gchk"><input type="checkbox" data-gear="' + esc(r.id) + '" data-k="' + k + '"' + (r[k] ? " checked" : "") + (can && !off ? "" : " disabled") + ' aria-label="' + esc(r.name) + "：" + label + '"><span>' + label + "</span></label>"; };
      return '<div class="grow' + (r.ready ? " ready" : "") + (off ? " cancelled" : "") + '">' + chk("ready", "準備") + chk("seen", "当日")
        + '<span class="gn">' + (m ? '<button type="button" class="linklike" data-open="' + esc(m.it.id) + '">' + esc(r.name) + "</button>" : esc(r.name)) + (r.detail ? ' <small>' + esc(r.detail) + "</small>" : "") + (m ? ' <span class="st ' + (off ? "na" : m.it.cur === null ? "done" : m.it.stages.some(function (s) { return s !== "todo" && s !== "na"; }) ? "doing" : "todo") + '">' + esc(off ? m.it.stopText : m.it.cur === null ? "できあがり" : m.it.stages.some(function (s) { return s !== "todo" && s !== "na"; }) ? "制作中" : "未着手") + "</span>" : "") + "</span>"
        + '<span class="gq num">' + esc(r.qty || "－") + esc(r.qty && r.unit || "") + "</span>" + '<span class="gb">' + esc(r.by || "") + "</span>"
        + (m ? (can ? btn("hide", "出さない", { id: r.id, item: m.it.id }) : "") : edit(r)) + "</div>";
    };
    const block = function (key, title, rows, extra) {
      const open = !st.closed[key];
      return '<section class="tgroup gsec"><h3><button type="button" class="linklike" data-day="fold" data-key="' + esc(key) + '" aria-expanded="' + open + '">' + (open ? "▼" : "▶") + " " + esc(title) + '</button><span class="note num" style="margin:0">' + rows.length + " 件</span></h3>" + (open ? rows.join("") + (extra || "") : "") + "</section>";
    };
    const secs = sections().map(function (s) {
      const l = base.filter(function (r) { return r.sec === s && pass(r); });
      return base.some(function (r) { return r.sec === s; }) && (l.length || (!st.rest && st.by === "all")) ? block(s, s, l.map(function (r) { return line(r); }), can ? '<div class="gadd">' + btn("new-gear", "＋ 備品を追加", { sec: s }) + "</div>" : "") : "";
    }).join("");
    const mk = shown.filter(function (m) { return pass(m.r); });
    return '<div class="sumbar"><span class="pill">準備 <b class="num">' + cnt("ready") + " / " + every.length + '</b></span><span class="pill">当日チェック <b class="num">' + cnt("seen") + " / " + every.length + "</b></span>"
      + '<label class="pill">手配 <select id="dy-by"><option value="all">すべて</option>' + ui.opt(bys.map(function (b) { return [b, b]; }), st.by) + '</select></label><label class="pill check"><input type="checkbox" id="dy-rest"' + (st.rest ? " checked" : "") + "> 準備がまだのものだけ</label>" + (can ? btn("new-gear", "＋ 備品を追加", {}, "small") : "") + "</div>"
      + (base.length ? "" : fillBox("gear", "いつもの備品が、まだ入っていません。"))
      + (made.length ? block("__made", "制作物（自動で入ります）", mk.map(function (m) { return line(m.r, m); }), '<p class="note" style="margin:0;padding:6px 12px">制作物を足すと、ここにも出ます。数は、制作物の「部数」から入ります。' + (hidden && can ? btn("unhide", "出していない " + hidden + " 件を戻す") : "") + "</p>") : "")
      + secs;
  }

  /* ---------- 当日 ---------- */
  function viewDay(area) {
    const no = blocked(); if (no) return no;
    let tabs = TABLES.filter(function (t) { return t[2] === area; });
    if (!tabs.length) tabs = TABLES;
    if (!tabs.some(function (t) { return t[0] === st.tab; })) st.tab = tabs[0][0];
    const color = function (id) { const a = ctx.BASE.meta.areas.find(function (x) { return x.id === id; }); return a ? a.color : "var(--accent)"; };
    const seg = '<div class="seg dayseg" role="group" aria-label="当日の表">' + tabs.map(function (t) { return '<button type="button" data-day="tab" data-to="' + t[0] + '" aria-pressed="' + (st.tab === t[0]) + '"><i class="dot" style="--c:' + color(t[2]) + '"></i>' + t[1] + "</button>"; }).join("") + "</div>";
    return seg + { prog: viewProg, cast: viewCast, staff: viewStaff, day: function () { return viewChart("day"); }, shift: function () { return viewChart("shift"); } }[st.tab]();
  }
  const table = function (heads, rows) { return '<div class="dtab"><table class="tbl"><thead><tr>' + heads.map(function (h) { return "<th>" + h + "</th>"; }).join("") + "</tr></thead><tbody>" + rows.join("") + "</tbody></table></div>"; };
  const cell = function (v) { return "<td>" + (v ? esc(v) : '<span class="dim">－</span>') + "</td>"; };
  const adder = function (a, label, data) { return canEdit() ? '<div class="row">' + btn(a, label, data, "small") + "</div>" : ""; };

  /** 開始時刻を並べる。書いてなければ、前の終わりから */
  function progTimes(l) {
    let t = T.toMin((ctx.BASE.meta.time || T.DEFAULT_TIME()).start);
    return l.map(function (r) { const own = T.toMin(r.time); if (own !== null) t = own; const from = t; t += Number(r.lap) || 0; return { r: r, from: T.toTime(from % 1440), to: T.toTime(t % 1440) }; });
  }
  function viewProg() {
    const l = list("prog"); if (!l.length) return fillBox("prog", "プログラムが、まだ入っていません。") + adder("new", "＋ プログラムを追加", { k: "prog" });
    return adder("new", "＋ プログラムを追加", { k: "prog" }) + table(["時刻", "長さ", "内容", "詳細", "出演", "ステージ", ""], progTimes(l).map(function (x) {
      const r = x.r; return '<tr><td class="num nw"><b>' + x.from + "</b>〜" + x.to + '</td><td class="num nw">' + (r.lap ? esc(r.lap) + "分" : "－") + "</td><td><b>" + esc(r.name) + "</b></td>" + cell(r.detail) + cell(r.cast) + cell(r.stage) + "<td>" + edit(r) + "</td></tr>";
    })) + '<p class="note">長さを直すと、その後ろの時刻も自動でずれます。途中で時刻を決めたいときは、「開始時刻」を入れてください。</p>';
  }
  function viewCast() {
    const l = list("cast"); if (!l.length) return fillBox("cast", "登壇者が、まだ入っていません。") + adder("new", "＋ 登壇者を追加", { k: "cast" });
    return adder("new", "＋ 登壇者を追加", { k: "cast" }) + table(["アジェンダ", "名前", "投影資料", "アニメ", "動画", "動画の音", "比率", "フォント", "PDF", "備考", ""], l.map(function (r, i) {
      return "<tr><td>" + (i && l[i - 1].agenda === r.agenda ? '<span class="dim">〃</span>' : esc(r.agenda || "")) + "</td><td><b>" + (r.name ? esc(r.name) : '<span class="dim">未定</span>') + "</b>" + (r.kana ? "<br><small>" + esc(r.kana) + "</small>" : "") + (r.post ? "<br><small>" + esc(r.post) + "</small>" : "") + "</td>" + ["doc", "anim", "movie", "sound", "ratio", "font", "pdf", "note"].map(function (k) { return cell(r[k]); }).join("") + "<td>" + edit(r, r.name || r.agenda) + "</td></tr>";
    })) + '<p class="note">ここに入れた名前は、議事録を Gemini に送るときに自動で伏せます。</p>';
  }
  function viewStaff() {
    const l = list("staff"); if (!l.length) return fillBox("staff", "スタッフが、まだ入っていません。") + adder("new", "＋ スタッフを追加", { k: "staff" });
    const sum = l.reduce(function (n, r) { return n + (Number(r.qty) || 0); }, 0);
    return adder("new", "＋ スタッフを追加", { k: "staff" }) + table(["業務内容", "氏名", "種別", "人数", "インカム", "クリアカム", "Tシャツ", "備考", ""], l.map(function (r) {
      return "<tr><td><b>" + esc(r.role) + "</b></td><td>" + (r.name ? esc(r.name) : '<span class="dim">未定</span>') + "</td>" + ["type", "qty", "radio", "clear", "shirt", "note"].map(function (k) { return cell(r[k]); }).join("") + "<td>" + edit(r, r.role) + "</td></tr>";
    })) + '<p class="note">合計 ' + sum + " 人</p>";
  }

  /* ---------- 香盤表 ---------- */
  const ROW = 34, STEP = 15;                 // 15分を何ピクセルにするか
  function viewChart(t) {
    const cols = list("col", t), ents = list("ent", t), name = t === "day" ? "当日香盤表" : "スタッフ香盤表", can = canEdit();
    if (!cols.length) return fillBox(t, name + "が、まだ入っていません。") + adder("new", "＋ 列を追加", { k: "col", t: t });
    const timed = ents.filter(function (e) { return !e.pre && T.toMin(e.from) !== null && T.toMin(e.to) > T.toMin(e.from); });
    const lo = Math.floor(Math.min.apply(null, timed.map(function (e) { return T.toMin(e.from); }).concat(540)) / 30) * 30, hi = Math.ceil(Math.max.apply(null, timed.map(function (e) { return T.toMin(e.to); }).concat(1080)) / 30) * 30;
    const y = function (m) { return (m - lo) / STEP * ROW; }, H = y(hi);
    let marks = "";
    for (let m = lo; m <= hi; m += 30) marks += '<span class="ctime num" style="top:' + y(m) + 'px">' + T.toTime(m) + "</span>";
    const pre = ents.some(function (e) { return e.pre; });
    const tag = function (e, style) { return "<" + (can ? 'button type="button" data-day="edit" data-id="' + esc(e.id) + '"' : "div") + ' class="cent" style="' + style + '" title="' + esc((e.pre ? "前日" : e.from + "〜" + e.to) + " " + e.text) + '">' + (e.pre ? "" : '<span class="num">' + esc(e.from) + "</span> ") + esc(e.text) + "</" + (can ? "button" : "div") + ">"; };
    const body = cols.map(function (c) {
      const mine = timed.filter(function (e) { return e.col === c.id; }).sort(function (a, b) { return T.toMin(a.from) - T.toMin(b.from); }), ends = [];
      mine.forEach(function (e) { let k = ends.findIndex(function (x) { return x <= T.toMin(e.from); }); if (k < 0) k = ends.length; ends[k] = T.toMin(e.to); e._k = k; }); // 重なる予定は、横に並べる
      const w = 100 / Math.max(1, ends.length);
      return '<div class="ccol"' + (can ? ' data-ccol="' + esc(c.id) + '"' : "") + ' style="height:' + H + 'px">' + mine.map(function (e) { return tag(e, "top:" + y(T.toMin(e.from)) + "px;height:" + (y(T.toMin(e.to)) - y(T.toMin(e.from)) - 2) + "px;left:" + e._k * w + "%;width:calc(" + w + "% - 2px)"); }).join("") + "</div>";
    }).join("");
    return (can ? '<div class="row">' + btn("new", "＋ 予定を追加", { k: "ent", t: t }, "small") + btn("new", "＋ 列を追加", { k: "col", t: t }) + "</div>" : "")
      + '<div class="chart" style="--n:' + cols.length + '"><div class="cgrid chead"><div class="caxis"></div>' + cols.map(function (c) { return "<" + (can ? 'button type="button" data-day="edit" data-id="' + esc(c.id) + '" title="列を編集"' : "div") + ' class="chd"><b>' + esc(c.name) + "</b>" + (c.who ? "<small>" + esc(c.who) + "</small>" : "") + "</" + (can ? "button" : "div") + ">"; }).join("") + "</div>"
      + (pre ? '<div class="cgrid cpre"><div class="caxis">前日</div>' + cols.map(function (c) { return "<div>" + ents.filter(function (e) { return e.pre && e.col === c.id; }).map(function (e) { return tag(e, ""); }).join("") + "</div>"; }).join("") + "</div>" : "")
      + '<div class="cgrid cbody"><div class="caxis" style="height:' + H + 'px">' + marks + "</div>" + body + "</div></div>"
      + '<p class="note">' + (can ? "予定を押すと直せます。空いているところを押すと、その時刻と列で足せます。列の見出しを押すと、名前や順番を直せます。" : "時刻は、本番当日のものです。") + "</p>";
  }

  /* ---------- 操作 ---------- */
  const blank = function (d) { return Object.assign({ id: ctx.store.newId("r"), k: d.k, n: lastN() + 1 }, d.t ? { t: d.t } : {}); };
  document.addEventListener("click", function (e) {
    const b = e.target.closest && e.target.closest("[data-day]");
    if (!b) {
      const c = e.target.closest && e.target.closest("[data-ccol]");
      if (!c || !canEdit()) return;
      const box = document.querySelector(".cbody"), first = T.toMin(box.querySelector(".ctime").textContent), at = first + Math.floor((e.clientY - c.getBoundingClientRect().top) / ROW / 2) * 30;
      openForm(Object.assign(blank({ k: "ent", t: st.tab }), { col: c.dataset.ccol, from: T.toTime(at), to: T.toTime(at + 30) }), true);
      return;
    }
    const d = b.dataset, a = d.day;
    if (a === "tab") { st.tab = d.to; ctx.render(); }
    else if (a === "goto") { ui.closeDialog(); if (d.to !== "gear") st.tab = d.to; ctx.showTab(d.to === "gear" ? "gear" : "day"); }
    else if (a === "fold") { st.closed[d.key] = !st.closed[d.key]; ctx.render(); }
    else if (a === "edit") { const r = find(d.id); if (r) openForm(r, false); }
    else if (a === "new") openForm(blank(d), true);
    else if (a === "new-gear") openForm(Object.assign(blank({ k: "gear" }), { sec: d.sec || "", by: "自社", unit: "個" }), true);
    else if (a === "save") save(!!d.more);
    else if (a === "del") remove(d.id);
    else if (a === "move") move(d.id, Number(d.to));
    else if (a === "fill") { b.disabled = true; fill(d.kinds); }
    else if (a === "hide") write([Object.assign({ id: d.id, k: "gear", item: d.item }, find(d.id) || {}, { off: true })], [], "備品リストから外しました");
    else if (a === "unhide") write(all().filter(function (r) { return r.item && r.off; }).map(function (r) { return Object.assign({}, r, { off: false }); }), [], "備品リストに戻しました");
  });
  document.addEventListener("change", function (e) {
    const t = e.target;
    if (t.id === "dy-by") { st.by = t.value; ctx.render(); }
    else if (t.id === "dy-rest") { st.rest = t.checked; ctx.render(); }
    else if (t.dataset && t.dataset.gear) {
      const id = t.dataset.gear, r = Object.assign({}, find(id) || { id: id, k: "gear", item: id.slice(2) });
      r[t.dataset.k] = t.checked;
      write([r], []);
    }
  });

  window.BoardDay = {
    init: function (c, editorUi) { ctx = c; ui = editorUi; T = window.BoardTemplate; },
    viewGear: viewGear, viewDay: viewDay, progTimes: progTimes, madeRows: madeRows, list: list,
    /** 項目の詳細に出す、表へのボタン */
    link: function (it) { return it.sheet && T.SHEET_NAMES[it.sheet] && !blocked() ? '<div class="row">' + btn("goto", T.SHEET_NAMES[it.sheet] + "を開く", { to: it.sheet }) + "</div>" : ""; }
  };
})();
