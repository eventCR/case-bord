/*
 * rows.js — 「1つずつ入力して、＋で増やす」欄と、金額（単価×個数・一式）の計算。
 * 日程・金額・補足項目・リンク・本番・休日・共通資料などの入力で、共通に使う。
 *   html(id, 種類, 行)  … 欄を作る　　raw(id)  … 入力のまま読む　　read(id) … 確かめて、保存する形で読む
 */
(function () {
  "use strict";
  let E = null;
  const esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  };
  const el = function (x) { return typeof x === "string" ? document.getElementById(x) : x; };

  /* ---------- 金額 ---------- */
  /** 「1,200円」「¥1200」「１２００」→ 1200。空は null、読めないものは NaN */
  function num(v) {
    const s = String(v == null ? "" : v).normalize("NFKC").replace(/[,\s円¥]/g, "").replace(/^[−ー▲△]/, "-");
    if (s === "") return null;
    return /^-?\d{1,12}(\.\d{1,4})?$/.test(s) ? Number(s) : NaN;
  }
  const yen = function (n) { return n.toLocaleString("ja-JP") + "円"; };
  /** 1行の金額。決まっていなければ null */
  function amount(c) {
    if (c.mode === "set") return typeof c.amount === "number" ? c.amount : null;
    return typeof c.price === "number" && typeof c.qty === "number" ? Math.round(c.price * c.qty) : null;
  }
  /** 合計。{ sum, open: 金額が未定の行があるか } */
  function total(costs) {
    const a = (costs || []).map(amount), known = a.filter(function (x) { return x !== null; });
    return { sum: known.length ? known.reduce(function (x, y) { return x + y; }, 0) : null, open: known.length < a.length };
  }
  function totalText(costs) {
    const t = total(costs);
    return t.sum === null ? "未定" : yen(t.sum) + (t.open ? "（未定のものを除く）" : "");
  }
  /**
   * 以前の書き方（補足項目の「金額: 126,000円」）を、金額の明細として読む。元の項目は変えない。
   * 読み取れない金額（「約10万円」など）は、補足項目のまま残す。
   */
  function costsOf(it) {
    const f = Object.assign({}, it.fields || {});
    if (Array.isArray(it.costs)) return { costs: it.costs, fields: f, moved: false };
    const t = String(f["金額"] || "").normalize("NFKC").trim();
    if (!/^¥?\s*\d[\d,]*\s*円?$/.test(t)) return { costs: [], fields: f, moved: false };
    const line = { name: "", mode: "set", amount: num(t) };
    delete f["金額"];
    if (f["数量"]) { line.name = String(f["数量"]); delete f["数量"]; }   // 「テント5・長机10」は、品目の欄へ
    return { costs: [line], fields: f, moved: true };
  }

  /* ---------- 欄の種類 ---------- */
  const inp = function (key, label, v, attrs) { return '<input data-k="' + key + '" aria-label="' + label + '" placeholder="' + label + '" value="' + esc(v) + '"' + (attrs || "") + ">"; };
  const date = function (key, label, v) { return '<input type="date" data-k="' + key + '" aria-label="' + label + '" title="' + label + '" value="' + esc(v) + '">'; };
  const sel = function (key, label, list, v) { return '<select data-k="' + key + '" aria-label="' + label + '">' + list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === v ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select>"; };
  const bad = function (key, msg) { return { error: msg, key: key }; };
  const isDate = function (v) { return E.dayNumber(v) !== null; };
  const https = function (v) { return /^https:\/\/\S+$/.test(v); };
  const CATS = ["提案資料", "進行資料", "入稿フォーマット"];
  const FIELD_NAMES = ["使用箇所", "形式", "部数", "加工・仕上げ", "見積への反映", "入稿データの場所", "発注先", "担当者", "連絡先", "素材", "色", "数量"];
  const show = function (n) { return typeof n === "number" ? n.toLocaleString("ja-JP", { maximumFractionDigits: 4 }) : n == null ? "" : n; };

  const TYPES = {
    ms: {
      add: "日程を追加", blank: { label: "", date: "", kind: "due" },
      row: function (r) { return inp("label", "日程の名前（例：初稿の提案）", r.label, ' class="w3"') + date("date", "日付", r.date) + sel("kind", "種類", Object.keys(E.KINDS).map(function (k) { return [k, E.KINDS[k]]; }), r.kind); },
      empty: function (r) { return !r.label && !r.date; },
      check: function (r) {
        if (!r.date) return bad("date", "日程「" + r.label + "」の日付を入れてください");
        if (!isDate(r.date)) return bad("date", "日程「" + r.label + "」の日付が正しくありません");
        return { value: [r.label || E.KINDS[r.kind], r.date, r.kind] };
      },
      done: function (l) { return l.sort(function (a, b) { return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0; }); }
    },
    costs: {
      add: "品目を追加", blank: { name: "", mode: "unit", price: "", qty: "", unit: "", amount: "" },
      row: function (r) {
        return inp("name", "品目（例：テント）", r.name, ' class="w3"') + sel("mode", "計算のしかた", [["unit", "単価×個数"], ["set", "一式"]], r.mode)
          + '<span class="rl-unit">' + inp("price", "単価", show(r.price), ' inputmode="decimal" class="n"') + "<i>円 ×</i>" + inp("qty", "個数", show(r.qty), ' inputmode="decimal" class="n s"') + inp("unit", "単位", r.unit, ' class="s" list="rl-units"') + '<b class="rl-sum"></b></span>'
          + '<span class="rl-set">' + inp("amount", "金額", show(r.amount), ' inputmode="decimal" class="n"') + "<i>円（一式）</i></span>";
      },
      empty: function (r) { return !r.name && !r.unit && (r.mode === "set" ? r.amount === "" : r.price === "" && r.qty === ""); },
      check: function (r) {
        const who = r.name ? "「" + r.name + "」の" : "", v = function (k) { return num(r[k]); };
        const ng = (r.mode === "set" ? [["amount", "金額"]] : [["price", "単価"], ["qty", "個数"]]).find(function (k) { return Number.isNaN(v(k[0])); });
        if (ng) return bad(ng[0], who + ng[1] + "は、数字で入れてください");
        return { value: r.mode === "set" ? { name: r.name, mode: "set", amount: v("amount") } : { name: r.name, mode: "unit", price: v("price"), qty: v("qty"), unit: r.unit } };
      },
      foot: '<p class="rl-total" aria-live="polite"></p>'
    },
    fields: {
      add: "補足を追加", blank: { name: "", value: "" },
      row: function (r) { return inp("name", "名前（例：発注先）", r.name, ' list="rl-names"') + inp("value", "内容", r.value, ' class="w3"'); },
      empty: function (r) { return !r.value && (!r.name || FIELD_NAMES.indexOf(r.name) >= 0); }, // 「いつもの欄」は、書かなければ残さない
      check: function (r) { return r.name ? { value: [r.name, r.value] } : bad("name", "「" + r.value + "」の名前を入れてください（例：発注先）"); },
      same: function (v) { return v[0]; }, sameMsg: "補足項目に、同じ名前が2つあります："
    },
    links: {
      add: "リンクを追加", blank: { label: "", url: "" },
      row: function (r) { return inp("label", "名前（例：入稿データ）", r.label) + inp("url", "https://…", r.url, ' class="w3" inputmode="url"'); },
      empty: function (r) { return !r.label && !r.url; },
      check: function (r) { return https(r.url) ? { value: { label: r.label || "ファイル", url: r.url } } : bad("url", "リンク" + (r.label ? "「" + r.label + "」" : "") + "の URL は、https:// から入れてください"); },
      paste: function (line) { const m = /https:\/\/[^\s,|"<>]+/.exec(line); return m ? { label: (line.slice(0, m.index) + " " + line.slice(m.index + m[0].length)).replace(/^[\s,|"]+|[\s,|"]+$/g, "").slice(0, 200), url: m[0] } : null; }
    },
    events: {
      add: "本番を追加", blank: { label: "", start: "", end: "" },
      row: function (r) { return inp("label", "名前（例：冬のマルシェ）", r.label, ' class="w3"') + date("start", "開始日", r.start) + "<i>〜</i>" + date("end", "終了日（1日だけなら空）", r.end); },
      empty: function (r) { return !r.label && !r.start && !r.end; },
      check: function (r) {
        if (!r.label) return bad("label", "本番の名前を入れてください");
        if (!isDate(r.start)) return bad("start", "本番「" + r.label + "」の開始日を入れてください");
        if (r.end && r.end < r.start) return bad("end", "本番「" + r.label + "」の終了日が、開始日より前です");
        return { value: { start: r.start, end: r.end || r.start, label: r.label } };
      }
    },
    days: {
      add: "休日を追加", blank: { date: "" },
      row: function (r) { return date("date", "休日", r.date); },
      empty: function (r) { return !r.date; },
      check: function (r) { return isDate(r.date) ? { value: r.date } : bad("date", "休日の日付が正しくありません"); },
      done: function (l) { return l.filter(function (d, i) { return l.indexOf(d) === i; }).sort(); }
    },
    words: {
      add: "言葉を追加", blank: { word: "" },
      row: function (r) { return inp("word", "社名・取引先名など", r.word, ' maxlength="60"'); },
      empty: function (r) { return !r.word; },
      check: function (r) { return { value: r.word }; },
      done: function (l) { return l.filter(function (d, i) { return l.indexOf(d) === i; }); },
      paste: function (line) { return line.trim() ? { word: line.trim().slice(0, 60) } : null; }
    },
    places: {
      add: "場所を追加", blank: { name: "", note: "", id: "" },
      row: function (r) { return inp("name", "場所の名前（例：会場・本社・倉庫）", r.name, ' maxlength="60"') + inp("note", "住所・搬入口など（任意）", r.note, ' class="w3" maxlength="200"') + '<input type="hidden" data-k="id" value="' + esc(r.id) + '">'; },
      empty: function (r) { return !r.name && !r.note; },
      check: function (r) {
        if (!r.name) return bad("name", "場所「" + r.note + "」の名前を入れてください");
        const v = { id: r.id || window.BoardStore.newId("pl"), name: r.name };
        if (r.note) v.note = r.note;
        return { value: v };
      },
      same: function (v) { return v.name; }, sameMsg: "場所に、同じ名前が2つあります："
    },
    materials: {
      add: "資料を追加", blank: { cat: CATS[0], label: "", url: "" },
      row: function (r) { return sel("cat", "分類", CATS.map(function (c) { return [c, c]; }), r.cat) + inp("label", "名前", r.label) + inp("url", "https://…（あとからでもよい）", r.url, ' class="w3" inputmode="url"'); },
      empty: function (r) { return !r.label && !r.url; },
      check: function (r) {
        if (!r.label) return bad("label", "共通資料の名前を入れてください");
        if (r.url && !https(r.url)) return bad("url", "共通資料「" + r.label + "」の URL は、https:// から入れてください");
        return { value: { cat: r.cat, label: r.label, url: r.url || null } };
      }
    }
  };

  /* ---------- 作る・読む ---------- */
  function rowHtml(type, r) {
    const t = TYPES[type];
    r = Object.assign({}, t.blank, r);
    return '<div class="rl-row' + (r.mode ? " m-" + esc(r.mode) : "") + '">' + t.row(r) + '<button type="button" class="btn ghost small rl-del" aria-label="この行を消す" title="この行を消す">✕</button></div>';
  }
  function html(id, type, rows, cls) {
    const t = TYPES[type];
    const box = '<div class="rl rl-' + type + (cls ? " " + cls : "") + '"' + (id ? ' id="' + esc(id) + '"' : "") + ' data-rl="' + type + '"><div class="rl-list">' + (rows || []).map(function (r) { return rowHtml(type, r); }).join("") + "</div>"
      + '<div class="rl-bar"><button type="button" class="btn ghost small rl-add">＋ ' + t.add + "</button>" + (t.foot || "") + "</div>"
      + (type === "fields" ? '<datalist id="rl-names">' + FIELD_NAMES.map(function (n) { return '<option value="' + n + '">'; }).join("") + "</datalist>" : "")
      + (type === "costs" ? '<datalist id="rl-units">' + ["個", "枚", "台", "張", "本", "部", "名", "食", "日", "時間"].map(function (n) { return '<option value="' + n + '">'; }).join("") + "</datalist>" : "") + "</div>";
    setTimeout(function () { document.querySelectorAll(".rl-costs").forEach(sums); }, 0);
    return box;
  }
  function rawRow(row) {
    const o = {};
    row.querySelectorAll("[data-k]").forEach(function (n) { o[n.dataset.k] = n.value.trim(); });
    return o;
  }
  /** 入力のまま（途中のものも）読む。空の行は除く */
  function raw(box) {
    box = el(box);
    const t = TYPES[box.dataset.rl];
    return Array.from(box.querySelectorAll(".rl-row")).map(rawRow).filter(function (r) { return !t.empty(r); });
  }
  /** 確かめて、保存する形にする。{ value } か { error, i, key } */
  function check(type, rows) {
    const t = TYPES[type], out = [], seen = {};
    for (let i = 0; i < rows.length; i++) {
      const r = Object.assign({}, t.blank, rows[i]);
      if (t.empty(r)) continue;
      const c = t.check(r);
      if (c.error) return { error: c.error, key: c.key, i: i };
      if (t.same) { const k = "k:" + t.same(c.value); if (seen[k]) return { error: t.sameMsg + t.same(c.value), key: "name", i: i }; seen[k] = 1; }
      out.push(c.value);
    }
    return { value: t.done ? t.done(out) : out };
  }
  /** 欄を確かめて読む。だめなときは、その欄に印を付けて移動する */
  function read(box) {
    box = el(box);
    const rows = Array.from(box.querySelectorAll(".rl-row")), r = check(box.dataset.rl, rows.map(rawRow));
    box.querySelectorAll(".bad").forEach(function (n) { n.classList.remove("bad"); });
    if (r.error) {
      const n = rows[r.i].querySelector('[data-k="' + r.key + '"]'), d = box.closest("details");
      if (d) d.open = true;
      n.classList.add("bad"); n.focus(); n.scrollIntoView({ block: "center" });
    }
    return r;
  }
  /** 金額の行と合計を計算して出す */
  function sums(box) {
    const list = [];
    box.querySelectorAll(".rl-row").forEach(function (row) {
      const r = rawRow(row), ok = function (v) { const n = num(v); return Number.isNaN(n) ? null : n; };
      const c = { mode: r.mode, price: ok(r.price), qty: ok(r.qty), amount: ok(r.amount) }, a = amount(c);
      row.querySelector(".rl-sum").textContent = a === null ? "" : "＝ " + yen(a);
      if (!TYPES.costs.empty(r)) list.push(c);
    });
    box.querySelector(".rl-total").textContent = list.length ? "合計 " + totalText(list) : "";
  }

  /* ---------- 操作 ---------- */
  function addRow(box, r, focus) {
    const l = box.querySelector(".rl-list");
    l.insertAdjacentHTML("beforeend", rowHtml(box.dataset.rl, r));
    if (focus) l.lastElementChild.querySelector("[data-k]").focus();
    box.dispatchEvent(new Event("input", { bubbles: true }));
  }
  document.addEventListener("click", function (e) {
    const b = e.target.closest(".rl-add, .rl-del"), box = b && b.closest(".rl");
    if (!box) return;
    if (b.classList.contains("rl-add")) { addRow(box, null, true); return; }
    b.closest(".rl-row").remove();
    box.querySelector(".rl-add").focus();
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  document.addEventListener("input", function (e) {
    if (e.target.classList) e.target.classList.remove("bad");
    const box = e.target.closest && e.target.closest(".rl-costs");
    if (box) sums(box);
  });
  document.addEventListener("change", function (e) {
    const t = e.target, row = t.closest && t.closest(".rl-costs .rl-row");
    if (!row) return;
    const at = function (k) { return row.querySelector('[data-k="' + k + '"]'); };
    if (t.dataset.k === "mode") { // 切り替えても、入れた金額が無駄にならないように引き継ぐ
      row.className = "rl-row m-" + t.value;
      if (t.value === "set" && !at("amount").value) { const a = amount({ mode: "unit", price: num(at("price").value), qty: num(at("qty").value) }); if (a !== null && !Number.isNaN(a)) at("amount").value = show(a); }
      if (t.value === "unit" && !at("price").value && at("amount").value) { at("price").value = at("amount").value; at("qty").value = at("qty").value || "1"; }
    } else if (/^(price|qty|amount)$/.test(t.dataset.k)) { const n = num(t.value); if (n !== null && !Number.isNaN(n)) t.value = show(n); }
    sums(row.closest(".rl"));
  });
  // 一覧をまとめて貼り付けたら、行に分ける（リンク・言葉）
  document.addEventListener("paste", function (e) {
    const row = e.target.closest && e.target.closest(".rl-row"), box = row && row.closest(".rl"), t = box && TYPES[box.dataset.rl];
    if (!t || !t.paste) return;
    const lines = (e.clipboardData.getData("text") || "").split(/\r?\n/).filter(function (l) { return l.trim(); });
    if (lines.length < 2) return;
    const list = lines.map(t.paste).filter(Boolean);
    if (!list.length) return;
    e.preventDefault();
    if (t.empty(rawRow(row))) row.remove();
    list.forEach(function (r) { addRow(box, r, false); });
  });

  /** 欄の行を、まるごと入れ替える */
  function fill(box, rows) { box = el(box); box.querySelector(".rl-list").innerHTML = rows.map(function (r) { return rowHtml(box.dataset.rl, r); }).join(""); box.dispatchEvent(new Event("input", { bubbles: true })); }

  window.BoardRows = {
    fill: fill,
    init: function (engine) { E = engine; }, html: html, raw: raw, read: read, check: check,
    num: num, yen: yen, amount: amount, total: total, totalText: totalText, costsOf: costsOf
  };
})();
