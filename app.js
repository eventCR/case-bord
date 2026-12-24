/*
 * app.js — 画面の描画とイベント処理。計算は core-engine.js に任せる。
 */
(function () {
  "use strict";
  const E = window.BoardEngine;
  const Files = window.BoardFiles, Day = window.BoardDay;
  const store = window.BoardStore, Editor = window.BoardEditor, Exporter = window.BoardExport;
  // 画面が見るデータ。共有データベースの内容が届くたびに applyData() が中身を入れ替える。
  const BASE = { meta: { title: "案件ボード", updated: "", areas: [], holidays: [] }, people: {}, items: [], events: [], materials: [], files: [], rows: [], access: {} };
  const state = { loaded: false, empty: false, demo: false, status: "", info: "", switching: false };

  /* ---------- 小さな道具 ---------- */
  const $ = function (id) { return document.getElementById(id); };
  const esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };

  /* ---------- 状態 ---------- */
  const params = new URLSearchParams(location.search);
  const today = params.get("today") ? E.dayNumber(params.get("today")) : E.todayNumber(9);
  const holidays = [];
  const ui = { tab: "schedule", area: "all", taskBy: "item", filter: { cat: "all", person: "all", title: "all", showFinished: false }, sort: { schedule: "std", items: "prio", ball: "prio", tasks: "prio" } };
  if (location.hash && /^#(schedule|items|ball|tasks|gear|day|members)$/.test(location.hash)) ui.tab = location.hash.slice(1);
  const Rows = window.BoardRows;
  let viewing = null;

  /** 共有データから、派生値つきの一覧を作る */
  function currentItems() {
    const places = E.placesOf(BASE.meta);
    return BASE.items.map(function (it) { return E.enrich(it, BASE.people, today, places); });
  }
  const P = BASE.people;
  const canWrite = function () { return !!store.state.perms.canWrite && !state.demo; };
  const isAdmin = function () { return !!store.state.perms.isAdmin && !state.demo; };
  const myPersonId = function () {
    const id = store.state.me.person;
    return id && P[id] ? id : null;
  };
  const color = function (id) { return id && P[id] ? P[id].color : "var(--none)"; };
  const pname = function (id) { return id && P[id] ? P[id].name : "未設定"; };
  const areaOf = function (it) {
    return BASE.meta.areas.find(function (a) { return a.id === it.area; })
      || { id: it.area, name: it.area || "未分類", color: "#888888", doneLabels: {}, stages: it.stages.map(function (_, i) { return "工程" + (i + 1); }) };
  };
  const PRIO = { high: "高", mid: "中", low: "低" };
  const prioChip = function (it) { return it.priority ? '<span class="prio ' + it.priority + '">優先度 ' + PRIO[it.priority] + "</span>" : ""; };
  const fieldsRow = function (it, plain) {
    const k = it.fields ? Object.keys(it.fields) : [];
    const cost = !plain && Array.isArray(it.costs) && it.costs.length ? "<span><b>金額：</b>" + esc(Rows.totalText(it.costs)) + (it.costs.length > 1 ? "（" + it.costs.length + "品目）" : "") + "</span>" : "";
    return k.length || cost ? '<div class="fields">' + cost + k.map(function (n) { return "<span><b>" + esc(n) + "：</b>" + esc(it.fields[n]) + "</span>"; }).join("") + "</div>" : "";
  };

  /** 金額の明細（詳細の画面） */
  const costTable = function (it) {
    if (!Array.isArray(it.costs) || !it.costs.length) return "";
    return '<h4>金額</h4><div style="overflow:auto"><table class="tbl cost"><thead><tr><th>品目</th><th>単価</th><th>個数</th><th>金額</th></tr></thead><tbody>' + it.costs.map(function (c) {
      const a = Rows.amount(c), n = function (v) { return v == null ? "未定" : v.toLocaleString("ja-JP"); };
      return "<tr><td>" + esc(c.name || "（品目なし）") + "</td>" + (c.mode === "set" ? '<td colspan="2">一式</td>' : "<td>" + n(c.price) + "</td><td>" + n(c.qty) + esc(c.unit || "") + "</td>") + "<td>" + (a === null ? "未定" : esc(Rows.yen(a))) + "</td></tr>";
    }).join("") + '</tbody><tfoot><tr><th colspan="3">合計</th><td>' + esc(Rows.totalText(it.costs)) + "</td></tr></tfoot></table></div>";
  };

  /** 資料リンク（https のみ） */
  const linksRow = function (it) {
    const l = (Array.isArray(it.links) ? it.links : []).filter(function (x) { return x && /^https:\/\//.test(x.url); });
    return l.length ? '<div class="fields"><b>資料：</b>' + l.map(function (x) { return '<a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">' + esc(x.label || "ファイル") + "</a>"; }).join("") + "</div>" : "";
  };

  /* ---------- 納品・返送、中止・廃止 ---------- */
  /** 納品元・納品先・返送。big は詳細の画面（返送済みにするボタンも出す） */
  const shipRow = function (it, big) {
    const r = it.ret, L = [];
    const q = function (k, v) { L.push("<span><b>" + k + "：</b>" + v + "</span>"); };
    if (it.vendor) q("納品元", esc(it.vendor));
    if (it.toNames.length) q("納品先", esc(it.toNames.join("・")));
    if (r && !r.need) q("返送", "なし");
    if (r && r.need) q("返送", (it.retNames.length ? "→ " + esc(it.retNames.join("・")) : "あり（返送先は未定）") + " " + (r.done ? '<span class="chip quiet">返送済み</span>' : it.cancelled ? "" : dueChip(it.retDue, "期限 "))
      + (big && canWrite() && !it.cancelled ? ' <button type="button" class="btn ghost small" data-action="ret-done" data-id="' + esc(it.id) + '" data-to="' + (r.done ? "" : "1") + '">' + (r.done ? "返送待ちに戻す" : "返送済みにする") + "</button>" : ""));
    return L.length ? '<div class="fields ship">' + L.join("") + "</div>" : "";
  };
  const stopBadge = function (it) { return '<span class="stopbadge">' + esc(it.stopText) + "</span>"; };
  const stopRow = function (it) {
    if (!it.cancelled) return "";
    const s = it.stop;
    return '<div class="stoprow">' + stopBadge(it) + "<span>" + (s ? (s.on ? E.fmtMD(E.dayNumber(s.on)) + " " : "") + esc(s.why || "") : "全工程が「対象外」です") + "</span>"
      + (s && canWrite() ? '<button type="button" class="btn ghost small" data-action="stop-undo" data-id="' + esc(it.id) + '">元に戻す</button>' : "") + "</div>";
  };
  /** 次にやること */
  const nextBox = function (it) {
    if (!it.next) return "";
    const old = (it.returning || it.done) && it.nextDue.level === "over"; // 納品まで終わっていれば、過ぎた期限は出さない
    return '<div class="nextbox"><b>次：</b>' + esc(it.next.text) + " " + (it.cancelled || old ? "" : dueChip(it.nextDue, "期限 ")) + (it.wait ? '<br><span class="note">' + esc(it.wait) + "</span>" : "") + "</div>";
  };
  /** 項目の期限（次にやることと返送の、早いほう） */
  const itemDue = function (it, label) { return it.cancelled || !(it.next || it.retOpen) ? "" : dueChip(it.due, it.dueFor === "ret" ? "返送 " : label || ""); };
  const stateBadge = function (it) { return it.done ? '<span class="balls"><span class="donebadge">✓ 完了</span></span>' : it.cancelled ? "" : (it.returning ? '<span class="balls"><span class="st review">返送待ち</span></span>' : "") + ballBadges(it); };

  /* ---------- 共通の断片 ---------- */
  const noTag = function (it) { return it.no ? '<span class="no">No.' + it.no + "</span>" : ""; };
  const personBadge = function (id) { return '<span class="ball" style="--c:' + color(id) + '">' + esc(P[id].name) + "</span>"; };
  const holdersOf = function (it) { return it.balls.filter(function (id) { return P[id]; }); };
  /** ボールの持ち主（何人でも） */
  const ballBadges = function (it) {
    const l = holdersOf(it);
    return '<span class="balls"><span class="lb">ボール</span>' + (l.length ? l.map(personBadge).join("") : '<span class="ball none">未設定</span>') + "</span>";
  };
  const ballDots = function (it) { return (holdersOf(it).length ? holdersOf(it) : [null]).map(function (id) { return '<i class="dot" style="--c:' + color(id) + '"></i>'; }).join(""); };
  /** 編集ボタン。どの画面でも、項目の右上（行なら右はし）に置く */
  const editBtn = function (it) { return canWrite() ? '<button type="button" class="btn ghost small edit" data-action="item-edit" data-id="' + esc(it.id) + '" aria-label="' + esc(it.name) + ' を編集">✎ 編集</button>' : ""; };
  const dueChip = function (dl, label) {
    return '<span class="chip ' + dl.level + '">' + (label || "") + esc(dl.text) + "</span>";
  };
  const stLabel = function (it, i, s) {
    if (s === "done") { const l = areaOf(it).doneLabels[i]; if (l) return l; }
    return E.STATUS[s];
  };
  /** 工程の並び。編集できる人には、状態をその場で選べるプルダウンにする（中止・廃止の項目は、見るだけ） */
  function pipe(it) {
    const stages = areaOf(it).stages, pick = canWrite() && !it.cancelled;
    return '<div class="pipe" style="grid-template-columns:repeat(' + stages.length + ',1fr)">' + stages.map(function (k, i) {
      const s = it.stages[i];
      const cls = (it.cur === i ? "cur" : "") + (s === "done" || s === "na" ? " fin" : "");
      return '<div class="' + cls + '"><span class="k">' + esc(k) + '</span>' + (pick
        ? '<select class="st ' + s + '" data-stage="' + i + '" data-id="' + esc(it.id) + '" aria-label="' + esc(it.name + "：" + k) + 'の状態">' + ["todo", "doing", "review", "done", "na"].map(function (x) { return '<option value="' + x + '"' + (x === s ? " selected" : "") + ">" + esc(stLabel(it, i, x)) + "</option>"; }).join("") + "</select>"
        : '<span class="st ' + s + '">' + esc(stLabel(it, i, s)) + "</span>") + "</div>";
    }).join("") + "</div>";
  }
  function progressBar(it) {
    if (!it.progress.total) return "";
    return '<div class="progress"><span>タスク ' + it.progress.done + "/" + it.progress.total + '</span><span class="bar"><i style="width:' + it.progress.pct + '%"></i></span></div>';
  }
  function datesRow(it) {
    const nextN = it.nextMs ? it.nextMs.n : null;
    const missingSpec = it.area === "seisaku" && it.stages[0] !== "done" && it.stages[0] !== "na" && !it.milestones.some(function (m) { return m.kind === "spec"; });
    const chips = it.milestones.map(function (m) {
      const cls = m.n < today ? "past" : (m.n === nextN ? "nextd" : "");
      return '<span class="num ' + cls + '">' + esc(m.label) + " " + E.fmtMD(m.n) + "</span>";
    }).join("");
    if (!chips && !missingSpec) return '<p class="note">日程：未定</p>';
    return '<div class="dates">' + (missingSpec ? '<span class="missing">仕様提供の期限：未定</span>' : "") + chips + "</div>";
  }

  /* ---------- 制作物カード ---------- */
  function card(it) {
    const cls = it.done ? " complete" : it.cancelled ? " cancelled" : "";
    return '<article class="card' + cls + '" style="--ac:' + areaColor(it.area) + '">'
      + '<div class="hd"><div>' + prioChip(it) + "<h3>" + noTag(it) + esc(it.name) + '</h3><span class="tag area">' + esc(areaOf(it).name) + '</span> <span class="tag">' + esc(it.cat) + "</span></div>" + editBtn(it) + "</div>"
      + stopRow(it) + stateBadge(it)
      + pipe(it)
      + nextBox(it)
      + shipRow(it)
      + (it.size ? '<div class="sizebox"><b>サイズ：</b>' + esc(it.size) + "</div>" : "")
      + fieldsRow(it)
      + linksRow(it)
      + progressBar(it)
      + datesRow(it)
      + '<div class="more"><button type="button" class="btn ghost small" data-open="' + esc(it.id) + '">詳細・タスク' + (Files.count(it.id) ? "（ファイル " + Files.count(it.id) + "）" : "") + '</button></div>'
      + "</article>";
  }

  /* ---------- 絞り込みの適用 ---------- */
  function visibleItems(all) {
    const f = ui.filter;
    const filtered = E.filterItems(all, { area: ui.area, cat: f.cat, person: f.person, title: f.title, showFinished: f.showFinished }, P);
    return E.sortItems(filtered, ui.sort[ui.tab] || "prio", P);
  }


  /** いまの並び順を、言葉で出す */
  const SORT_NOTE = {
    prio: "優先度が高い順（高 → 中 → 低 → なし）。同じ優先度の中は、期限が近い順",
    due: "期限が近い順。同じ期限の中は、優先度が高い順", std: "種類ごと。種類の中は、優先度が高い順", no: "No.の順", ball: "ボールの持ち主ごと。同じ人の中は、優先度が高い順"
  };
  const prioName = function (it) { return it.cancelled ? "中止・廃止" : it.finished ? "完了" : it.priority ? "優先度 " + PRIO[it.priority] : "優先度なし"; };
  const prioClass = function (it) { return it.finished ? "" : it.priority || ""; };

  /* ---------- 領域（大項目）のまとまりと折りたたみ ---------- */
  const collapsed = {};
  let viewKeys = [];
  const areaColor = function (id) { const a = BASE.meta.areas.find(function (x) { return x.id === id; }); return a ? a.color : "var(--none)"; };
  const canFold = function () { return ui.area === "all"; };
  const isOpen = function (key) { return !canFold() || !collapsed[key]; };
  const achip = function (it) { return '<span class="achip" style="--ac:' + areaColor(it.area) + '">' + esc(areaOf(it).name) + "</span>"; };

  function areaSections(list) {
    return BASE.meta.areas.map(function (a) {
      return { area: a, items: list.filter(function (i) { return i.area === a.id; }) };
    }).filter(function (sec) { return sec.items.length; });
  }
  function ast(label, n, cls) { return '<span class="ast ' + (cls || "") + '">' + label + ' <b class="num">' + n + "</b></span>"; }
  function secStats(items) {
    const live = items.filter(function (i) { return !i.finished; });
    const late = live.filter(function (i) { return i.due.level === "over"; }).length;
    const near = live.filter(function (i) { return i.due.level === "today" || i.due.level === "soon"; }).length;
    return ast("進行中", live.length) + (late ? ast("超過", late, "warn") : "") + (near ? ast("期限間近", near, "soon") : "")
      + (items.length > live.length ? ast("完了・中止", items.length - live.length) : "");
  }
  function secHead(key, area, stats) {
    viewKeys.push(key);
    const open = isOpen(key);
    const inner = '<span class="caret" aria-hidden="true">' + (canFold() ? (open ? "▼" : "▶") : "") + '</span><span class="an">' + esc(area.name) + "</span>" + stats;
    return canFold()
      ? '<button type="button" class="asec-head" data-toggle="' + key + '" aria-expanded="' + open + '">' + inner + "</button>"
      : '<div class="asec-head">' + inner + "</div>";
  }
  function foldControls() {
    return canFold() ? '<div class="fold"><button type="button" class="btn ghost small" data-foldall="open">すべて開く</button><button type="button" class="btn ghost small" data-foldall="close">すべて閉じる</button></div>' : "";
  }

  /* ---------- 画面1: 一覧・資料 ---------- */
  function viewItems(all) {
    const list = visibleItems(all), main = $("main");
    const cats = ["提案資料", "進行資料", "入稿フォーマット"];
    const mats = '<details class="mats"' + (main && main.querySelector(".mats[open]") ? " open" : "") + '><summary><b>制作物の共通資料</b>（' + (BASE.materials.length + Files.materialCount()) + "件）</summary><div class=\"matgrid\">"
      + cats.map(function (c) {
        const l = BASE.materials.filter(function (m) { return m.cat === c; });
        return "<div><h4>" + esc(c) + "</h4>" + (l.length ? "<ul>" + l.map(function (m) { return m.url && /^https:\/\//.test(m.url) ? '<li><a href="' + esc(m.url) + '" target="_blank" rel="noopener">' + esc(m.label) + "</a></li>" : "<li>" + esc(m.label) + "</li>"; }).join("") + "</ul>" : Files.materialCount() ? "" : '<p class="empty">なし</p>') + Files.materialSection(c) + "</div>";
      }).join("") + "</div></details>";
    const body = areaSections(list).map(function (sec) {
      const key = "items:" + sec.area.id;
      const head = secHead(key, sec.area, secStats(sec.items));
      return '<section class="asec" style="--ac:' + sec.area.color + '">' + head + (isOpen(key) ? '<div class="items">' + sec.items.map(function (it, i) {
        const name = prioName(it), head = ui.sort.items === "prio" && sec.items.some(function (x) { return x.priority; }) && (!i || prioName(sec.items[i - 1]) !== name);
        return (head ? '<h4 class="pgroup ' + prioClass(it) + '">' + name + ' <span class="num">' + sec.items.filter(function (x) { return prioName(x) === name; }).length + "件</span></h4>" : "") + card(it);
      }).join("") + "</div>" : "") + "</section>";
    }).join("");
    $("f-count").textContent = list.length + " / " + all.length + " 件";
    const more = canWrite() && store.state.me.scope !== "assigned" ? '<div class="row"><button type="button" class="btn ghost small" data-action="tpl-add">＋ ひな形から項目を足す</button></div>' : "";
    return (ui.area === "all" || ui.area === "seisaku" ? mats : "") + more + foldControls() + (body || '<p class="empty">条件に合うものはありません</p>');
  }

  /* ---------- 画面2: いまのボール ---------- */
  function viewBall(all) {
    const list = E.filterItems(all, { area: ui.area, cat: ui.filter.cat, person: ui.filter.person, title: ui.filter.title, showFinished: true }, P);
    const groups = E.groupByBall(list, P, { showFinished: ui.filter.showFinished, sort: ui.sort.ball });
    const live = list.filter(function (i) { return !i.finished; });
    const pills = Object.keys(P).map(function (id) {
      return '<span class="pill"><i class="dot" style="--c:' + color(id) + '"></i>' + esc(P[id].name) + ' <b class="num">' + live.filter(function (i) { return E.holds(i, id); }).length + "</b></span>";
    }).join("") + '<span class="pill"><i class="dot"></i>未設定 <b class="num">' + live.filter(function (i) { return !holdersOf(i).length; }).length + "</b></span>";

    const mini = function (it, key) {
      const late = it.due.level === "over";
      const cur = it.cancelled ? it.stopText : it.returning ? "返送待ち" : it.cur === null ? "完了" : areaOf(it).stages[it.cur] + "：" + stLabel(it, it.cur, it.stages[it.cur]);
      const others = holdersOf(it).filter(function (id) { return id !== key; });
      return '<div class="mini' + (late ? " late" : "") + (it.cancelled ? " cancelled" : "") + '" style="--c:' + color(/^__/.test(key || "") ? null : key) + '" data-open="' + esc(it.id) + '" draggable="' + (it.finished || !canWrite() ? "false" : "true") + '" data-id="' + esc(it.id) + '">'
        + '<div class="mhd"><span>' + prioChip(it) + achip(it) + "</span>" + editBtn(it) + "</div>"
        + '<button type="button" class="t">' + noTag(it) + esc(it.name) + "</button>"
        + (it.next ? '<span class="nx">' + esc(it.next.text) + "</span>" : "")
        + (others.length && !/^__/.test(key || "") ? '<span class="balls"><span class="lb">いっしょに持つ人</span>' + others.map(personBadge).join("") + "</span>" : "")
        + '<span class="meta">' + itemDue(it) + '<span class="st ' + (it.cancelled ? "na" : it.returning ? "review" : it.cur === null ? "done" : it.stages[it.cur]) + '">' + esc(cur) + "</span></span></div>";
    };
    const cols = groups.map(function (g) {
      const isDone = g.key === "__done", isStop = g.key === "__stop";
      const name = isStop ? "中止・廃止" : isDone ? "✓ 完了" : g.key ? P[g.key].name : "ボール未設定";
      const role = isStop ? "取りやめたもの" : isDone ? "全工程が終わったもの" : g.key ? P[g.key].title + (P[g.key].org === "外部" ? "（外部）" : "") : "担当が決まっていないもの";
      return '<section class="col" style="--c:' + (isDone ? "var(--ok)" : isStop ? "var(--none)" : color(g.key)) + '" data-ball="' + (g.key == null ? "" : esc(g.key)) + '">'
        + '<h2><span>' + esc(name) + '<span class="role">' + esc(role) + '</span></span><span class="cnt num">' + g.list.length + "</span></h2>"
        + (g.list.length ? g.list.map(function (it) { return mini(it, g.key); }).join("") : '<p class="empty">いま持っているものはありません</p>') + "</section>";
    }).join("");
    $("f-count").textContent = live.length + " 件が進行中";
    return '<div class="sumbar">' + pills + '</div><div class="cols">' + cols + '</div><p class="note">カードを別の列へドラッグすると、その列の人にボールが移ります。いっしょに持っている人は、そのまま残ります。何人かで持つときは、カードを開いて「ボールの持ち主」で選びます。</p>';
  }

  /* ---------- 画面3: スケジュール ---------- */
  function viewSchedule(all) {
    const list = visibleItems(all);
    const events = BASE.events.map(function (e) { return { s: E.dayNumber(e.start), e: E.dayNumber(e.end), label: e.label }; });
    const r = E.ganttRange(list, BASE.events, today, 6);
    const o = r.start, end = r.end, u = 26, W = (end - o + 1) * u;
    const x = function (n) { return (n - o) * u; };
    let cells = "", offs = "";
    for (let n = o; n <= end; n++) {
      const off = E.isOffDay(n, holidays);
      const d = new Date(n * E.DAY);
      const mark = n === o || d.getUTCDate() === 1 || E.weekday(n) === 1;
      cells += '<div class="g-cell' + (off ? " off" : "") + (mark ? " mark" : "") + (n === today ? " today" : "") + '"' + (n === today ? ' aria-current="date" title="今日"' : "") + ' style="left:' + x(n) + "px;width:" + u + 'px">' + (mark || n === today ? E.fmtMD(n) : d.getUTCDate()) + "<br>" + "日月火水木金土"[E.weekday(n)] + "</div>";
      if (off) offs += '<div class="g-off" style="left:' + x(n) + "px;width:" + u + 'px"></div>';
    }
    events.forEach(function (v) { offs += '<div class="g-event" style="left:' + x(v.s) + "px;width:" + (v.e - v.s + 1) * u + 'px"></div>'; });
    const grid = "background-image:linear-gradient(to right,color-mix(in srgb,var(--line) 70%,transparent) 1px,transparent 1px);background-size:" + u + "px 100%;";

    let rows = '<div class="g-row" style="height:38px"><div class="g-label" style="color:var(--muted)">本番（会場）</div><div class="g-track" style="width:' + W + "px;" + grid + '">'
      + events.map(function (v, i) {
        return '<div class="g-event" style="left:' + x(v.s) + "px;width:" + (v.e - v.s + 1) * u + 'px"></div><span class="g-evlabel" style="left:' + (x(v.s) + 3) + "px;top:" + (i % 2 ? 19 : 3) + 'px">' + E.fmtMD(v.s) + (v.e > v.s ? "-" + E.fmtMD(v.e) : "") + " " + esc(v.label) + "</span>";
      }).join("") + "</div></div>";

    const sym = { spec: "◇", show: "●", back: "○", work: "", submit: "◆", order: "■", due: "◆", deliver: "▲", ret: "↩" };
    const itemRow = function (it) {
      let inner = "";
      const dsg = it.milestones.filter(function (m) { return m.kind === "show" || m.kind === "back"; });
      if (dsg.length > 1) { const a = dsg[0].n, b = dsg[dsg.length - 1].n; inner += '<div class="g-band" style="left:' + x(a) + "px;width:" + (b - a + 1) * u + 'px"></div>'; }
      const w = it.milestones.find(function (m) { return m.kind === "work"; });
      const sb = it.milestones.filter(function (m) { return m.kind === "submit"; }).pop();
      if (w && sb && sb.n > w.n) inner += '<div class="g-band work" style="left:' + x(w.n) + "px;width:" + (sb.n - w.n) * u + 'px"></div>';
      it.milestones.forEach(function (m) {
        if (sym[m.kind]) inner += '<div class="g-mk ' + m.kind + (m.n < today ? " past" : "") + '" style="left:' + (x(m.n) + u / 2) + 'px" title="' + esc(it.name + "：" + m.label + " " + E.fmtMD(m.n)) + '">' + sym[m.kind] + "</div>";
      });
      if (!it.milestones.length) inner += '<span class="g-none">日程未定</span>';
      return '<div class="g-row' + (it.done ? " complete" : it.cancelled ? " cancelled" : "") + '"><div class="g-label click areabar" style="--ac:' + areaColor(it.area) + '" data-open="' + esc(it.id) + '" title="' + esc(it.name) + '">'
        + (it.done ? '<span style="color:var(--ok);font-weight:700">✓</span>' : it.cancelled ? stopBadge(it) : ballDots(it)) + (it.priority && !it.finished ? '<span class="prio ' + it.priority + '" title="優先度">' + PRIO[it.priority] + "</span>" : "") + '<span class="gname">' + noTag(it) + esc(it.name) + "</span>" + editBtn(it) + "</div>"
        + '<div class="g-track" data-open="' + esc(it.id) + '" style="width:' + W + "px;" + grid + 'cursor:pointer">' + offs + inner + "</div></div>";
    };

    areaSections(list).forEach(function (sec) {
      const key = "schedule:" + sec.area.id;
      viewKeys.push(key);
      const open = isOpen(key);
      const live = sec.items.filter(function (i) { return !i.finished; }).length;
      rows += '<div class="g-row area" style="--ac:' + sec.area.color + '"><div class="g-label' + (canFold() ? " click" : "") + '"' + (canFold() ? ' data-toggle="' + key + '"' : "") + ">"
        + (canFold() ? (open ? "▼ " : "▶ ") : "") + esc(sec.area.name) + ' <span class="num" style="font-weight:400;opacity:.85">' + live + '件</span></div><div class="g-track" style="width:' + W + 'px"></div></div>';
      if (!open) return;
      let lastCat = null;
      const by = ui.sort.schedule, headOf = by === "std" ? function (i) { return i.cat || "種類なし"; } : by === "prio" ? prioName : null; // 見出しは、並び順に合わせる
      sec.items.forEach(function (it) {
        if (headOf && headOf(it) !== lastCat) { rows += '<div class="g-row cat" style="--ac:' + sec.area.color + '"><div class="g-label" style="padding-left:18px">' + esc(headOf(it)) + '</div><div class="g-track" style="width:' + W + 'px"></div></div>'; lastCat = headOf(it); }
        rows += itemRow(it);
      });
    });
    const line = today >= o && today <= end ? '<div class="g-today" style="left:' + x(today) + "px;width:" + u + 'px"></div>' : "";
    $("f-count").textContent = list.length + " / " + all.length + " 件";
    return foldControls() + '<div class="gantt"><div class="g-inner" style="width:calc(var(--lw) + ' + W + 'px)">'
      + '<div class="g-row head"><div class="g-label" style="color:var(--muted)">項目（点の色＝いまのボール）</div><div class="g-track" style="width:' + W + 'px">' + cells + "</div></div>"
      + '<div style="position:relative">' + rows + '<div style="position:absolute;left:var(--lw);top:0;bottom:0;width:' + W + 'px;pointer-events:none">' + line + "</div></div></div></div>"
      + '<p class="note">◇ 仕様提供　● 提案・提出　○ お戻し　■ 発注　◆ 入稿・締切　▲ 納品　↩ 返送期限　斜線＝中止・廃止　青い帯＝デザインの往復　橙の帯＝入稿データ作成　赤い列＝今日　ピンクの帯＝本番　グレー＝土日・祝日。領域の見出しを押すと折りたためます。</p>';
  }

  /* ---------- 画面4: タスク ---------- */
  function taskRow(t, withSrc) {
    const p = P[t.assignee];
    return '<div class="trow' + (withSrc ? "" : " nosrc") + (t.status === "done" ? " done" : t.off ? " off" : "") + '"><input type="checkbox" data-task="' + esc(t.id) + '" ' + (t.status === "done" ? "checked" : "") + (canWrite() && !t.off ? "" : " disabled") + ' aria-label="完了にする">'
      + '<span class="ttl">' + esc(t.title) + (t.status === "doing" ? ' <span class="st doing">作業中</span>' : "") + "</span>"
      + (withSrc ? '<span class="src" data-open="' + esc(t.itemId) + '"><span class="achip" style="--ac:' + areaColor(t.area) + '">' + esc((BASE.meta.areas.find(function (a) { return a.id === t.area; }) || { name: "" }).name) + "</span>" + noTag({ no: t.itemNo }) + esc(t.itemName) + "</span>" : "")
      + '<span class="who">' + (p ? '<span class="ball" style="--c:' + color(t.assignee) + '">' + esc(p.name) + "</span>" : '<span class="ball none">担当なし</span>') + "</span>"
      + (t.status === "done" ? '<span class="chip quiet">完了</span>' : t.off ? '<span class="chip quiet">中止</span>' : dueChip(t.dl))
      + (canWrite() ? '<button type="button" class="btn ghost small edit" data-action="task-edit" data-item="' + esc(t.itemId) + '" data-id="' + esc(t.id) + '" aria-label="' + esc(t.title) + ' を編集">✎ 編集</button>' : "<span></span>") + "</div>";
  }
  function viewTasks(all) {
    const list = E.sortItems(E.filterItems(all, { area: ui.area, cat: ui.filter.cat, person: "all", title: "all", showFinished: ui.filter.showFinished }, P), ui.sort.tasks, P);
    const keep = function (t) {
      if (ui.filter.person !== "all" && t.assignee !== ui.filter.person) return false;
      if (ui.filter.title !== "all" && !(P[t.assignee] && P[t.assignee].title === ui.filter.title)) return false;
      return true;
    };
    const modes = [["item", "項目別"], ["person", "担当者別"], ["title", "役職別"]];
    const seg = '<div class="seg" role="group" aria-label="まとめ方">' + modes.map(function (m) { return '<button type="button" data-seg="' + m[0] + '" aria-pressed="' + (ui.taskBy === m[0]) + '">' + m[1] + "</button>"; }).join("") + "</div>";
    let total = 0, body = "";

    if (ui.taskBy === "item") {
      body = areaSections(list).map(function (sec) {
        const groups = sec.items.map(function (it) { return { it: it, tasks: it.tasks.filter(keep) }; }).filter(function (g) { return g.tasks.length; });
        if (!groups.length) return "";
        const ts = [].concat.apply([], groups.map(function (g) { return g.tasks; }));
        total += ts.length;
        const open_ = ts.filter(function (t) { return t.open; });
        const late = open_.filter(function (t) { return t.late; }).length;
        const key = "tasks:" + sec.area.id;
        const head = secHead(key, sec.area, ast("項目", groups.length) + ast("未完了タスク", open_.length) + (late ? ast("超過", late, "warn") : ""));
        const blocks = groups.map(function (g) {
          const ik = "tasks:item:" + g.it.id, io = !collapsed[ik];
          const pr = g.it.progress;
          return '<div class="iblock' + (g.it.cancelled ? " cancelled" : "") + '"><div class="ibar"><button type="button" class="ihead" data-toggle="' + ik + '" aria-expanded="' + io + '"><span class="caret" aria-hidden="true">' + (io ? "▼" : "▶") + "</span>" + prioChip(g.it) + noTag(g.it) + "<b>" + esc(g.it.name) + "</b>"
            + (g.it.cancelled ? stopBadge(g.it) : stateBadge(g.it)) + '<span class="note num" style="margin:0">タスク ' + pr.done + "/" + pr.total + "</span>"
            + (g.it.finished ? "" : itemDue(g.it, "項目の期限 ")) + "</button>" + editBtn(g.it) + "</div>"
            + (io ? g.tasks.map(function (t) { return taskRow(Object.assign({}, t, { itemId: g.it.id, itemName: g.it.name, itemNo: g.it.no, area: g.it.area }), false); }).join("") : "") + "</div>";
        }).join("");
        return '<section class="asec" style="--ac:' + sec.area.color + '">' + head + (isOpen(key) ? '<div class="tgroup">' + blocks + "</div>" : "") + "</section>";
      }).join("");
    } else {
      const tasks = E.flattenTasks(list).filter(keep);
      total = tasks.length;
      body = E.groupTasks(tasks, P, ui.taskBy).map(function (g) {
        const head = g.key === "__none" ? "担当なし" : ui.taskBy === "title" ? g.key : pname(g.key) + "（" + P[g.key].title + "）";
        const open_ = g.tasks.filter(function (t) { return t.open; }).length;
        return '<section class="tgroup"><h3><span>' + esc(head) + '</span><span class="note num" style="margin:0">未完了 ' + open_ + " / " + g.tasks.length + "</span></h3>" + g.tasks.map(function (t) { return taskRow(t, true); }).join("") + "</section>";
      }).join("");
    }
    $("f-count").textContent = total + " 件のタスク";
    return seg + (ui.taskBy === "item" ? foldControls() : "") + (body || '<p class="empty">該当するタスクはありません</p>');
  }

  /* ---------- 画面5: メンバー・役職 ---------- */
  function viewMembers(all) {
    const live = all.filter(function (i) { return !i.finished; });
    const tasks = E.flattenTasks(all);
    const ids = Object.keys(P), admin = isAdmin(), myId = store.state.me.id;
    const rows = ids.map(function (id) {
      const p = P[id];
      return '<tr><td><i class="dot" style="--c:' + esc(p.color) + '"></i> ' + esc(p.name) + (p.client ? ' <span class="tag">クライアント</span>' : "") + (id === myPersonId() ? ' <span class="tag area">あなた</span>' : "") + "</td><td>" + esc(p.title) + "</td><td>" + esc(p.org) + '</td><td><span class="perm ' + esc(p.perm) + '">' + esc(E.PERMS[p.perm] || "") + '</span></td>' + (admin ? '<td class="c">' + (p.login ? esc(p.login) : "－") + '</td><td class="c">' + (p.email ? "○" : "－") + "</td>" : "") + '<td class="c num">'
        + live.filter(function (i) { return E.holds(i, id); }).length + '</td><td class="c num">' + tasks.filter(function (t) { return t.assignee === id && t.open; }).length + "</td>"
        + (admin ? '<td><button type="button" class="btn ghost small" data-action="person-edit" data-id="' + esc(id) + '">✎ 編集</button></td>' : "") + "</tr>";
    }).join("");
    const yes = '<td class="c yes">○</td>', no = '<td class="c no-cell">－</td>';
    const matrix = [
      ["すべての項目を見る", yes, yes, yes, no],
      ["自分の担当の項目だけ見る", yes, yes, yes, yes],
      ["項目・タスクを追加、編集する", yes, yes, no, '<td class="c" style="color:var(--soon)">担当分だけ</td>'],
      ["タスクの完了チェック、ボールを渡す", yes, yes, no, '<td class="c" style="color:var(--soon)">担当分だけ</td>'],
      ["項目を削除する", yes, no, no, no],
      ["メンバー・設定・アクセスを変更する", yes, no, no, no],
      ["期限メールを今すぐ送る", yes, no, no, no],
      ["Excel・CSV に書き出す", yes, yes, yes, no]
    ].map(function (r) { return "<tr><td>" + r[0] + "</td>" + r.slice(1).join("") + "</tr>"; }).join("");
    $("f-count").textContent = ids.length + " 人";
    return '<div class="panel"><div class="panel-head"><h2>メンバーと役職</h2><span>'
      + (admin ? '<button type="button" class="btn small" data-action="person-new">＋ メンバーを追加</button> ' : "")
      + (admin ? '<button type="button" class="btn ghost small" data-action="users">アクセスできる人</button>' : "") + '</span></div>'
      + (ids.length ? '<table class="tbl"><thead><tr><th>名前</th><th>役職</th><th>所属</th><th>想定の権限</th>' + (admin ? '<th class="c">アカウント</th><th class="c">メール</th>' : "") + '<th class="c">ボール</th><th class="c">未完了タスク</th>' + (admin ? "<th></th>" : "") + "</tr></thead><tbody>" + rows + "</tbody></table>" : '<p class="empty">メンバーがまだいません。' + (admin ? "「メンバーを追加」から登録してください。" : "") + "</p>")
      + '<p class="note">役職は表示と通知の振り分け用です。期限メールは、メールアドレスを入れたメンバーに届きます。実際にできること（権限）と、「あなたの担当」の表示は、「アクセスできる人」でアカウントを作って、担当のメンバーを結びつけると決まります。</p></div>'
      + '<div class="panel"><h2>権限ごとにできること</h2><table class="tbl"><thead><tr><th></th><th class="c">管理者</th><th class="c">編集者</th><th class="c">閲覧者</th><th class="c">担当分のみ</th></tr></thead><tbody>' + matrix + "</tbody></table></div>";
  }

  /* ---------- 詳細ダイアログ ---------- */
  function openItem(id) {
    const it = currentItems().find(function (i) { return i.id === id; });
    if (!it) return;
    viewing = id;
    const cw = canWrite();
    $("dlg-title").textContent = (it.no ? "No." + it.no + " " : "") + it.name + "（" + areaOf(it).name + "）";
    const tasks = it.tasks.length ? it.tasks.map(function (t) {
      return '<div class="trow ' + (t.status === "done" ? "done" : "") + '" style="grid-template-columns:28px minmax(0,1fr) auto auto auto"><input type="checkbox" data-task="' + esc(t.id) + '" ' + (t.status === "done" ? "checked" : "") + (cw ? "" : " disabled") + ' aria-label="完了にする"><span class="ttl">' + esc(t.title) + (t.status === "doing" ? ' <span class="st doing">作業中</span>' : "") + '</span><span class="ball" style="--c:' + color(t.assignee) + '">' + esc(pname(t.assignee)) + "</span>" + (t.status === "done" ? '<span class="chip quiet">完了</span>' : t.off ? '<span class="chip quiet">中止</span>' : dueChip(t.dl))
        + (cw ? '<button type="button" class="btn ghost small" data-action="task-edit" data-item="' + esc(it.id) + '" data-id="' + esc(t.id) + '">✎ 編集</button>' : "<span></span>") + "</div>";
    }).join("") : '<p class="empty">タスクはまだありません</p>';
    const ms = it.milestones.length ? '<ul class="mslist">' + it.milestones.map(function (m) { return '<li class="' + (m.n < today ? "past" : "") + '"><span class="d">' + E.fmtMD(m.n) + "</span><span>" + esc(m.label) + '</span><span class="tag">' + esc(E.KINDS[m.kind] || "返送") + "</span></li>"; }).join("") + "</ul>" : '<p class="empty">日程は未定です</p>';
    $("dlg-act").innerHTML = editBtn(it);
    $("dlg-body").innerHTML = stopRow(it) + (it.priority ? "<div>" + prioChip(it) + "</div>" : "")
      + pipe(it)
      + nextBox(it)
      + shipRow(it, true)
      + Day.link(it)
      + (it.size ? '<div class="sizebox"><b>サイズ：</b>' + esc(it.size) + "</div>" : "")
      + fieldsRow(it, true)
      + costTable(it)
      + linksRow(it)
      + (cw ? Editor.ballPick({ item: it.id, sel: holdersOf(it) }) : ballBadges(it))
      + "<h4>タスク</h4>" + tasks
      + (cw ? '<div class="row"><button type="button" class="btn ghost small" data-action="task-new" data-item="' + esc(it.id) + '">＋ タスクを追加</button></div>' : "")
      + Files.itemSection(it.id)
      + "<h4>日程</h4>" + ms
      + (it.note ? '<h4>メモ</h4><p class="note" style="margin:0">' + esc(it.note) + "</p>" : "")
      + (cw && !it.cancelled ? '<div class="row"><button type="button" class="btn ghost small" data-action="stop-open" data-id="' + esc(it.id) + '">中止・廃止にする</button></div>' : "");
    const d = $("dlg");
    if (!d.open) d.showModal();
    Files.hydrate();
  }

  /* ---------- 描画の司令塔 ---------- */
  function fillFilters(all) {
    const set = function (id, first, vals, cur) {
      const el = $(id);
      el.innerHTML = first + vals.map(function (v) { return '<option value="' + esc(v[0]) + '">' + esc(v[1]) + "</option>"; }).join("");
      el.value = cur;
    };
    const cats = Array.from(new Set(BASE.items.filter(function (i) { return ui.area === "all" || i.area === ui.area; }).map(function (i) { return i.cat; })));
    const titles = Array.from(new Set(Object.keys(P).map(function (k) { return P[k].title; })));
    set("f-cat", '<option value="all">すべて</option>', cats.map(function (c) { return [c, c]; }), ui.filter.cat);
    set("f-person", '<option value="all">全員</option>', Object.keys(P).map(function (k) { return [k, P[k].name]; }), ui.filter.person);
    set("f-title", '<option value="all">すべて</option>', titles.map(function (t) { return [t, t]; }), ui.filter.title);
    $("f-showdone").checked = ui.filter.showFinished;
  }

  function renderAreas(all) {
    const mk = function (id, name) {
      const live = all.filter(function (i) { return !i.finished && (id === "all" || i.area === id); });
      const late = live.filter(function (i) { return i.due.level === "over"; }).length;
      return '<button type="button" data-area="' + id + '" style="--ac:' + (id === "all" ? "var(--accent)" : areaColor(id)) + '" aria-pressed="' + (ui.area === id) + '"><i class="dot"></i>' + esc(name) + " <b class=\"num\">" + live.length + "</b>" + (late ? '<b class="late num" title="期限超過">' + late + "</b>" : "") + "</button>";
    };
    $("areas").innerHTML = mk("all", "全体") + BASE.meta.areas.map(function (a) { return mk(a.id, a.name); }).join("");
  }

  function renderMine(all) {
    const el = $("mine"), id = myPersonId();
    if (!id || !state.loaded || state.empty) { el.hidden = true; return; }
    const d = E.digestFor(id, all, today, 3);
    el.hidden = false;
    el.innerHTML = "<b>あなた（" + esc(P[id].name) + "）</b>"
      + '<span class="ast warn" style="background:var(--warn-soft);color:var(--warn)">期限超過 ' + d.overdue.length + "</span>"
      + '<span class="ast soon" style="background:var(--soon-soft);color:var(--soon)">3日以内 ' + d.soon.length + "</span>"
      + '<span class="ast" style="background:var(--off);color:var(--muted)">ボール ' + d.balls.length + "</span>"
      + '<button type="button" class="btn ghost small" data-action="mine-filter">自分の分だけ見る</button>';
  }

  function render() {
    const main = $("main");
    document.body.classList.toggle("prelogin", !state.loaded);
    if (state.switching) { $("main").innerHTML = '<p class="empty" role="status">読み込み中…</p>'; return; }
    if (!state.loaded) {
      if (state.status === "signin") {
        if (!main.querySelector("#login-form")) {
          main.innerHTML = '<div class="panel empty-state"><h2>ログイン</h2><p class="note">管理者から受け取った ID とパスワードを入れてください。</p>'
            + '<form id="login-form" class="loginform"><label class="field">ID<input id="lg-id" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>'
            + '<label class="field">パスワード<input id="lg-pw" type="password" autocomplete="current-password" required></label>'
            + '<label class="check"><input id="lg-keep" type="checkbox" checked> このブラウザでは、ログインしたままにする</label>'
            + '<p class="err" id="lg-err" role="alert" hidden></p><button type="submit" class="btn" id="lg-go">ログイン</button></form></div>';
          $("lg-id").focus();
        }
      } else {
        main.innerHTML = '<p class="empty" role="status">' + (state.status === "slow" ? "読み込みに時間がかかっています。しばらくお待ちください…" : state.status === "error" ? "接続できませんでした。" + esc(state.info) + " ページを開き直してください。" : "読み込み中…") + "</p>";
      }
      return;
    }
    const all = currentItems();
    viewKeys = [];
    renderAreas(all);
    renderMine(all);
    if (state.empty) {
      if (!main.querySelector("#start-panel")) main.innerHTML = Editor.emptyState();
      $("f-count").textContent = "";
      return;
    }
    const views = { schedule: viewSchedule, items: viewItems, ball: viewBall, tasks: viewTasks, gear: Day.viewGear, day: function () { return Day.viewDay(ui.area); }, members: viewMembers };
    const plain = /^(gear|day)$/.test(ui.tab);   // 絞り込みを使わない画面
    document.querySelector(".toolbar").hidden = $("legend").hidden = plain;
    const keepScroll = main.querySelector(".gantt") ? main.querySelector(".gantt").scrollLeft : null;
    // 並び順は、画面ごとに覚える。効かない画面では選べないようにする
    const sorted = ui.sort[ui.tab] && !(ui.tab === "tasks" && ui.taskBy !== "item");
    $("f-sort").innerHTML = sorted ? E.SORTS.filter(function (s) { return ui.tab !== "ball" || /^(prio|due|no)$/.test(s[0]); }).map(function (s) { return '<option value="' + s[0] + '"' + (s[0] === ui.sort[ui.tab] ? " selected" : "") + ">" + s[1] + "</option>"; }).join("") : "<option>" + (ui.tab === "tasks" ? "期限が近い順" : "－") + "</option>";
    $("f-sort").disabled = !sorted;
    main.innerHTML = (sorted ? '<p class="sortnote"><b>並び順：</b>' + SORT_NOTE[ui.sort[ui.tab]] + "</p>" : "") + views[ui.tab](all);
    Files.hydrate();
    document.querySelectorAll(".tabs button").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.tab === ui.tab)); });
    $("f-person").disabled = ui.tab === "members";
    const g = main.querySelector(".gantt");
    if (g) {
      if (keepScroll != null) g.scrollLeft = keepScroll;
      else { const t = g.querySelector(".g-today"); if (t) g.scrollLeft = Math.max(0, parseFloat(t.style.left) - 160); }
    }
  }

  function renderProjectMenu() {
    const box = $("proj-menu"), sp = store.state;
    const show = state.loaded && sp.mode === "remote";
    box.hidden = !show;
    if (!show) return;
    const list = sp.projects || [], cur = list.find(function (p) { return p.id === sp.project; });
    $("proj-name").textContent = cur ? cur.name : (isAdmin() ? "案件を作る" : "案件");
    box.querySelector(".menu-list").innerHTML = list.filter(function (p) { return !p.archived; }).map(function (p) {
      const on = p.id === sp.project;
      return '<button type="button" role="menuitem" data-action="project-open" data-id="' + esc(p.id) + '"' + (on ? ' aria-current="true"' : "") + ">" + (on ? "✓ " : "") + esc(p.name) + "</button>";
    }).join("") + (isAdmin() || list.length ? "" : '<p class="note" style="margin:0;padding:8px 12px">入れる案件がありません</p>') + (isAdmin() ? '<hr><button type="button" role="menuitem" data-action="project-new">＋ 新しい案件を作る</button><button type="button" role="menuitem" data-action="projects">案件の管理</button>' : "");
  }
  /** 案件を切り替える（読み込み中の表示にしてから、読み直す） */
  async function switchTo(id) {
    if (!id || id === store.state.project) return;
    beginSwitch(); ui.area = "all"; ui.filter.cat = "all"; ui.filter.person = "all";
    try { await store.switchProject(id); }
    catch (e) { endSwitch(); toast("案件を開けませんでした：" + (e.message || "")); }
  }
  function beginSwitch() { state.switching = true; render(); }
  function endSwitch() { state.switching = false; render(); }

  function renderChrome() {
    $("board-title").textContent = BASE.meta.title;
    document.title = BASE.meta.title;
    $("board-about").textContent = BASE.meta.about || ""; $("board-about").hidden = !state.loaded || !BASE.meta.about;
    $("board-updated").textContent = BASE.meta.updated ? BASE.meta.updated.replace(/-/g, "/") : "-";
    $("legend").innerHTML = Object.keys(P).map(function (k) { return '<li><i class="dot" style="--c:' + esc(P[k].color) + '"></i>' + esc(P[k].name) + "</li>"; }).join("") + '<li><i class="dot"></i>未設定</li>';
    const me = store.state.me, perms = store.state.perms;
    $("user-chip").hidden = !state.loaded || !(me.name || state.demo);
    $("user-name").textContent = state.demo ? "デモ" : (me.name || "ゲスト");
    $("user-role").textContent = state.demo ? "読み取り専用" : (perms.isAdmin ? "管理者" : perms.canWrite ? "編集者" : "閲覧のみ") + (me.scope === "assigned" ? "・担当分のみ" : "");
    renderProjectMenu();
    $("btn-new").hidden = !canWrite() || state.empty;
    $("btn-settings").hidden = !isAdmin() || state.empty;
    $("btn-minutes").hidden = !canWrite() || state.empty || store.state.me.scope === "assigned"; // 「担当分のみ」の人は、項目を足せない
    $("btn-digest").hidden = !state.loaded || state.empty;
    $("btn-invite").hidden = !isAdmin();
    $("btn-logout").hidden = !state.loaded || state.demo;
    $("btn-pass").hidden = !state.loaded || state.demo;
    $("export-menu").hidden = !state.loaded || state.empty;
    const msgs = [];
    if (state.demo) msgs.push("接続の設定（config.js）が空のため、架空のサンプルを表示しています。保存はできません。");
    if (state.status === "expired") msgs.push("ログインの有効期限が切れました。ページを開き直して、ログインし直してください。");
    if (state.status === "offline") msgs.push("サーバーに繋がっていません。表示が最新でない可能性があります。");
    if (state.status === "slow" && state.loaded) msgs.push("共有データの更新に時間がかかっています。表示が最新でない可能性があります。");
    if (state.loaded && !state.empty && BASE.meta.updated) { const age = today - E.dayNumber(BASE.meta.updated); if (age >= 14) msgs.push("設定の最終更新は " + age + " 日前です。"); }
    if (state.loaded && !state.empty) { const errs = E.validate(BASE).filter(function (x) { return !/people にいません/.test(x); }); if (errs.length) msgs.push("データに問題があります：" + errs.slice(0, 3).join(" / ")); }
    const lost = state.loaded && !state.empty ? Editor.lostPeople() : [];
    if (lost.length) msgs.push("担当やボールの人が「メンバー・役職」にいない項目が、" + new Set([].concat.apply([], lost.map(function (l) { return l.items; }))).size + " 件あります。いまは「未設定」として表示しています。");
    $("banner").hidden = !msgs.length;
    $("banner").textContent = msgs.join(" ");
    if (lost.length && canWrite()) $("banner").insertAdjacentHTML("beforeend", ' <button type="button" class="btn ghost small" data-action="lost-open">担当を選び直す</button>');
    fillFilters();
  }

  /* ---------- 書き出し ---------- */
  async function runExport(kind) {
    const ctx = { E: E, BASE: BASE, P: P, items: currentItems(), today: today };
    try {
      let r;
      if (kind === "xlsx") { toast("Excel を作っています…"); r = await Exporter.xlsx(ctx); }
      else if (kind === "csv-items") r = await Exporter.csv(ctx, "項目");
      else if (kind === "csv-tasks") r = await Exporter.csv(ctx, "タスク");
      else if (kind === "csv-costs") r = await Exporter.csv(ctx, "金額");
      else if (kind === "json") r = await Exporter.json(ctx);
      if (r && r.status === "saved") toast("書き出しました");
    } catch (e) {
      if (e && e.code === "declined") return;
      toast("書き出せませんでした" + (e && e.message ? "：" + e.message : ""));
    }
  }

  let toastTimer;
  /** 画面の上に、結果を出す。できた（緑）・できなかった（赤）は、文から見分ける */
  function toast(msg, keep) {
    const t = $("toast"), ng = /ませんでした|権限|ものがあります/.test(msg), ok = !ng && !keep && /ました/.test(msg);
    ($("dlg").open ? $("dlg") : document.body).appendChild(t); // 開いている画面の後ろに隠れないように、その中に置く
    t.className = "toast" + (ng ? " ng" : ok ? " ok" : "");
    t.textContent = (ng ? "！ " : ok ? "✓ " : "") + msg; t.hidden = false;
    clearTimeout(toastTimer); if (!keep) toastTimer = setTimeout(function () { t.hidden = true; }, ng ? 8000 : 4000);
  }

  /* ---------- 共有データの受け取り ---------- */
  function applyData(d, opts) {
    opts = opts || {};
    const meta = d.meta || {};
    BASE.meta = Object.assign({ title: "案件ボード", updated: "", areas: [], holidays: [] }, meta);
    BASE.meta.areas = meta.areas || [];
    BASE.items = d.items || [];
    BASE.events = d.events || [];
    BASE.materials = d.materials || [];
    BASE.files = d.files || [];
    BASE.rows = d.rows || [];
    BASE.access = d.access || {};
    Object.keys(P).forEach(function (k) { delete P[k]; });
    Object.assign(P, d.people || {});
    holidays.length = 0;
    (BASE.meta.holidays || []).forEach(function (h) { const n = typeof h === "number" ? h : E.dayNumber(h); if (n !== null) holidays.push(n); });
    state.loaded = true;
    state.empty = !!opts.noProject;
    state.switching = false;
    state.demo = !!opts.demo;
    if (ui.area !== "all" && !BASE.meta.areas.some(function (a) { return a.id === ui.area; })) ui.area = "all";
    renderChrome();
    if (picking && picking.isConnected && document.activeElement === picking) { late = true; return; }          // 状態を選んでいる間は、描き直さない（開いたプルダウンが閉じてしまうため）
    redraw();
  }
  let picking = null, late = false;
  function redraw() {
    late = false;
    render();
    if ($("dlg").open && viewing && BASE.items.some(function (i) { return i.id === viewing; })) openItem(viewing);
  }

  const mainMenu = function () { return $("export-menu").querySelector(".menu-list"); };

  /* ---------- イベント ---------- */
  document.addEventListener("click", function (e) {
    const t = e.target;
    const tg = t.closest("[data-toggle]");
    if (tg) { collapsed[tg.dataset.toggle] = !collapsed[tg.dataset.toggle]; render(); return; }
    const fa = t.closest("[data-foldall]");
    if (fa) { viewKeys.forEach(function (k) { collapsed[k] = fa.dataset.foldall === "close"; }); render(); return; }
    const ar = t.closest("[data-area]");
    if (ar) { ui.area = ar.dataset.area; ui.filter.cat = "all"; fillFilters(); render(); return; }
    const tab = t.closest("[data-tab]");
    if (tab) { ui.tab = tab.dataset.tab; history.replaceState(null, "", "#" + ui.tab); render(); return; }
    const seg = t.closest("[data-seg]");
    if (seg) { ui.taskBy = seg.dataset.seg; render(); return; }
    const act = t.closest("[data-action]");
    document.querySelectorAll(".menu .menu-list").forEach(function (l) { if (!l.parentElement.contains(t)) l.hidden = true; });
    if (act) {
      const a = act.dataset.action;
      if (a === "export-toggle" || a === "proj-toggle") { const l = act.parentElement.querySelector(".menu-list"); l.hidden = !l.hidden; act.setAttribute("aria-expanded", String(!l.hidden));
        l.style.transform = ""; const q = l.getBoundingClientRect(), dx = q.left < 8 ? 8 - q.left : Math.min(0, document.documentElement.clientWidth - 8 - q.right); // 画面の外にはみ出したら、中に戻す
        if (!l.hidden && dx) l.style.transform = "translateX(" + dx + "px)"; return; }
      if (a === "project-open") { document.querySelectorAll(".menu .menu-list").forEach(function (l) { l.hidden = true; }); switchTo(act.dataset.id); return; }
      if (/^export-/.test(a)) { mainMenu().hidden = true; runExport(a.slice(7)); return; }
      if (a === "logout") { store.logout(); return; }
      if (a === "mine-filter") { ui.filter.person = myPersonId() || "all"; fillFilters(); render(); return; }
      Editor.handle(act);
      return;
    }
    if (t.closest("input[data-task]")) return; // チェックは change で処理
    const open = t.closest("[data-open]");
    if (open) openItem(open.dataset.open);
  });

  const isStage = function (t) { return !!(t && t.matches && t.matches("select[data-stage]")); };
  ["pointerdown", "keydown"].forEach(function (n) { document.addEventListener(n, function (e) { if (isStage(e.target) && e.key !== "Tab") picking = e.target; }); });
  document.addEventListener("focusout", function (e) { if (picking === e.target) { picking = null; if (late) setTimeout(function () { if (late && !picking) redraw(); }, 300); } });
  document.addEventListener("change", function (e) {
    const t = e.target;
    if (isStage(t)) {
      const q = 'select[data-stage="' + t.dataset.stage + '"][data-id="' + t.dataset.id + '"]', box = t.closest("#dlg") ? $("dlg") : $("main");
      picking = null;
      Editor.setStage(t.dataset.id, Number(t.dataset.stage), t.value);
      const n = box.querySelector(q); if (n) n.focus({ preventScroll: true });   // 描き直したあとも、同じ場所から続けられるように
      return;
    }
    if (Editor.onChange(e)) return;
    const map = { "f-cat": "cat", "f-person": "person", "f-title": "title" };
    if (t.id === "f-sort") { ui.sort[ui.tab] = t.value; render(); return; }
    if (map[t.id]) { ui.filter[map[t.id]] = t.value; render(); return; }
    if (t.id === "f-showdone") { ui.filter.showFinished = t.checked; render(); return; }
    if (t.dataset && t.dataset.task) { Editor.setTaskStatus(t.dataset.task, t.checked ? "done" : "todo"); return; }
  });
  document.addEventListener("input", function (e) { Editor.onInput(e); });
  document.addEventListener("submit", async function (e) {
    if (e.target.id !== "login-form") return;
    e.preventDefault();
    const btn = $("lg-go"), er = $("lg-err");
    btn.disabled = true; er.hidden = true;
    try { await store.login($("lg-id").value, $("lg-pw").value, $("lg-keep").checked); }
    catch (x) { er.textContent = x.message || "ログインできませんでした"; er.hidden = false; btn.disabled = false; $("lg-pw").value = ""; $("lg-pw").focus(); }
  });

  // ドラッグでボールを渡す（編集できる人だけ）
  document.addEventListener("dragstart", function (e) {
    const m = e.target.closest && e.target.closest(".mini[data-id]");
    if (m && canWrite()) { const c = m.closest(".col"); e.dataTransfer.setData("text/plain", m.dataset.id); e.dataTransfer.setData("text/x-from", c ? c.dataset.ball : ""); e.dataTransfer.effectAllowed = "move"; }
  });
  document.addEventListener("dragover", function (e) {
    const c = e.target.closest && e.target.closest(".col");
    if (c) { e.preventDefault(); c.classList.add("over"); }
  });
  document.addEventListener("dragleave", function (e) {
    const c = e.target.closest && e.target.closest(".col");
    if (c) c.classList.remove("over");
  });
  document.addEventListener("drop", function (e) {
    const c = e.target.closest && e.target.closest(".col");
    if (!c) return;
    e.preventDefault(); c.classList.remove("over");
    const id = e.dataTransfer.getData("text/plain");
    const to = c.dataset.ball;
    if (!id || /^__/.test(to) || !canWrite()) return;
    const from = e.dataTransfer.getData("text/x-from"), it = currentItems().find(function (i) { return i.id === id; });
    if (!it || from === to) return;
    // 元の列の人から、この列の人へ。いっしょに持っている人は残す
    const rest = holdersOf(it).filter(function (p) { return p !== from && p !== to; });
    Editor.setBall(id, to === "" ? rest : [to].concat(rest));
  });

  $("dlg").addEventListener("close", function () { viewing = null; if (!$("dlg").open) document.body.appendChild($("toast")); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") document.querySelectorAll(".menu .menu-list").forEach(function (l) { l.hidden = true; }); });
  window.addEventListener("hashchange", function () { const h = location.hash.slice(1); if (/^(schedule|items|ball|tasks|gear|day|members)$/.test(h)) { ui.tab = h; render(); } });

  const ctx = {
    E: E, BASE: BASE, P: P, store: store, today: today, toast: toast, render: render, openItem: openItem, leaveView: function () { viewing = null; },
    isAdmin: isAdmin, canWrite: canWrite, allItems: currentItems, beginSwitch: beginSwitch, endSwitch: endSwitch,
    showTab: function (t) { ui.tab = t; ui.area = "all"; history.replaceState(null, "", "#" + t); render(); window.scrollTo(0, 0); },
    currentArea: function () { return ui.area; },
    demo: function () { return window.BOARD_DATA; }
  };
  Editor.init(ctx);
  Files.init(ctx, Editor.ui);
  window.BoardTemplate.init(ctx, Editor.ui);
  Day.init(ctx, Editor.ui);
  window.BoardMinutes.init(ctx, Editor.ui);

  renderChrome();
  render();
  store.init({
    onData: function (d, o) { state.status = ""; applyData(d, o); },
    onStatus: function (st, info) { state.status = st === "ok" ? "" : st; state.info = info || ""; renderChrome(); if (!state.loaded) render(); },
    onPerms: function () { if (state.loaded) { renderChrome(); render(); } }
  });
})();
