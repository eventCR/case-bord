/*
 * export.js — Excel（.xlsx）・CSV・JSON への書き出し。
 * いま画面に出ている領域・絞り込みではなく、案件ボード全体を出す（完了したものも含む）。
 * Excel は Google スプレッドシートにそのまま取り込める。
 */
(function () {
  "use strict";
  const XLSX_URL = "xlsx.core.min.js";

  /** 備品リストと当日の表。中身があるものだけ */
  function dayTables(ctx) {
    const D = window.BoardDay, out = {}, z = function (v) { return v == null ? "" : v; }, ok = function (v) { return v ? "済" : ""; };
    const made = D.madeRows().filter(function (m) { return !m.s.off && !m.it.cancelled; }), gear = D.list("gear");
    if (gear.length) out["備品リスト"] = [["セクション", "備品名", "内容", "数", "単位", "手配", "準備", "当日"]].concat(made.map(function (m) { return ["制作物", m.r.name, m.r.detail, m.r.qty, "", m.r.by, ok(m.r.ready), ok(m.r.seen)]; }), gear.map(function (r) { return [z(r.sec), z(r.name), z(r.detail), z(r.qty), z(r.unit), z(r.by), ok(r.ready), ok(r.seen)]; }));
    const put = function (name, rows, heads, f) { if (rows.length) out[name] = [heads].concat(rows.map(f)); };
    put("プログラム", D.progTimes(D.list("prog")), ["開始", "終了", "長さ（分）", "内容", "詳細", "出演", "ステージ"], function (x) { const r = x.r; return [x.from, x.to, z(r.lap), z(r.name), z(r.detail), z(r.cast), z(r.stage)]; });
    put("登壇者", D.list("cast"), ["アジェンダ", "名前", "読みがな", "肩書き", "投影資料", "アニメーション", "動画", "動画の音", "比率", "フォントの埋め込み", "PDF", "備考"], function (r) { return ["agenda", "name", "kana", "post", "doc", "anim", "movie", "sound", "ratio", "font", "pdf", "note"].map(function (k) { return z(r[k]); }); });
    [["当日香盤表", "day"], ["スタッフ香盤表", "shift"]].forEach(function (t) {
      const cols = D.list("col", t[1]), rows = [];
      cols.forEach(function (c) { D.list("ent", t[1]).filter(function (e) { return e.col === c.id; }).sort(function (a, b) { return (a.pre ? 0 : 1) - (b.pre ? 0 : 1) || (z(a.from) < z(b.from) ? -1 : 1); }).forEach(function (e) { rows.push([c.name, z(c.who), e.pre ? "前日" : z(e.from), z(e.to), z(e.text)]); }); });
      put(t[0], rows, ["列", "担当", "開始", "終了", "内容"], function (r) { return r; });
    });
    put("スタッフ", D.list("staff"), ["業務内容", "氏名", "種別", "人数", "インカム", "クリアカム", "Tシャツ", "備考"], function (r) { return ["role", "name", "type", "qty", "radio", "clear", "shirt", "note"].map(function (k) { return z(r[k]); }); });
    return out;
  }

  function tables(ctx) {
    const Rows = window.BoardRows;
    const E = ctx.E, P = ctx.P, areas = ctx.BASE.meta.areas;
    const area = function (id) { return areas.find(function (a) { return a.id === id; }) || { name: id || "", stages: [] }; };
    const pn = function (id) { return id && P[id] ? P[id].name : ""; };
    const prio = { high: "高", mid: "中", low: "低" };
    const items = ctx.items;

    const itemRows = [["No", "領域", "種類", "名前", "優先度", "ボール", "現在の工程", "各工程の状態", "次にやること", "次の期限", "入稿日", "タスク（完了/全体）", "サイズ・補足", "メモ", "金額（合計）", "納品元", "納品先", "返送", "返送先", "返送期限", "中止・廃止の理由"]];
    const costRows = [["項目No", "領域", "項目", "品目", "計算", "単価", "個数", "単位", "金額"]];
    items.forEach(function (it) {
      const a = area(it.area);
      const cur = it.cancelled ? it.stopText : it.returning ? "返送待ち" : it.cur === null ? "完了" : a.stages[it.cur] || "";
      const stages = it.stages.map(function (s, i) { return (a.stages[i] || "") + ":" + E.STATUS[s]; }).join(" / ");
      const cost = Rows.costsOf(it), sum = Rows.total(cost.costs).sum; // 以前の書き方の金額も、明細として出す
      cost.costs.forEach(function (c) {
        const v = Rows.amount(c), z = function (n) { return n == null ? "" : n; };
        costRows.push([z(it.no), a.name, it.name, c.name || "", c.mode === "set" ? "一式" : "単価×個数", z(c.price), z(c.qty), c.unit || "", z(v)]);
      });
      const extra = [it.size].concat(Object.keys(cost.fields).map(function (k) { return k + "：" + cost.fields[k]; })).filter(Boolean).join(" / ");
      itemRows.push([
        it.no == null ? "" : it.no, a.name, it.cat || "", it.name, prio[it.priority] || "", it.balls.map(pn).filter(Boolean).join("、"), cur, stages,
        it.next ? it.next.text : "", it.next && it.next.due ? it.next.due : "", it.submitDay != null ? E.toIso(it.submitDay) : "",
        it.progress.total ? it.progress.done + "/" + it.progress.total : "", extra, it.note || "", sum === null ? "" : sum,
        it.vendor || "", it.toNames.join("、"), it.ret ? (it.ret.need ? (it.ret.done ? "あり（返送済み）" : "あり") : "なし") : "", it.retNames.join("、"), it.ret && it.ret.due ? it.ret.due : "", it.stop && it.stop.why ? it.stop.why : ""
      ]);
    });

    const taskRows = [["項目No", "領域", "項目", "タスク", "担当", "役職", "期限", "状態"]];
    items.forEach(function (it) {
      it.tasks.forEach(function (t) {
        const p = P[t.assignee];
        taskRows.push([it.no == null ? "" : it.no, area(it.area).name, it.name, t.title, p ? p.name : "", p ? p.title : "", t.due || "", E.TASK_STATUS[t.status] || t.status]);
      });
    });

    const msRows = [["項目No", "領域", "項目", "日程", "日付", "種類"]];
    items.forEach(function (it) {
      it.milestones.forEach(function (m) { msRows.push([it.no == null ? "" : it.no, area(it.area).name, it.name, m.label, m.iso, E.KINDS[m.kind] || (m.kind === "ret" ? "返送" : m.kind)]); });
    });

    const memberRows = [["名前", "役職", "所属", "想定の権限"]];
    Object.keys(P).forEach(function (k) { memberRows.push([P[k].name, P[k].title || "", P[k].org || "", E.PERMS[P[k].perm] || ""]); });

    const extra = dayTables(ctx);
    return Object.assign({ "項目": itemRows, "タスク": taskRows, "日程": msRows, "金額": costRows, "メンバー": memberRows }, extra);
  }

  /* ---------- 保存（Claude の downloads、無ければブラウザ標準） ---------- */
  async function save(filename, data) {
    const c = window.claude;
    if (c && c.use) {
      const dl = await c.use("downloads");
      if (dl) return dl.save({ filename: filename, data: data });
    }
    const blob = data instanceof Blob ? data : new Blob([data]);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1500);
    return { status: "saved" };
  }

  function loadXlsx() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise(function (resolve, reject) {
      const s = document.createElement("script");
      const t = setTimeout(function () { reject(new Error("Excelライブラリを読み込めませんでした")); }, 15000);
      s.src = XLSX_URL;
      s.onload = function () { clearTimeout(t); window.XLSX ? resolve(window.XLSX) : reject(new Error("Excelライブラリを読み込めませんでした")); };
      s.onerror = function () { clearTimeout(t); reject(new Error("Excelライブラリを読み込めませんでした")); };
      document.head.appendChild(s);
    });
  }

  const stamp = function (ctx) { return ctx.E.toIso(ctx.today); };

  async function xlsx(ctx) {
    const X = await loadXlsx();
    const wb = X.utils.book_new();
    const t = tables(ctx);
    Object.keys(t).forEach(function (name) {
      const ws = X.utils.aoa_to_sheet(t[name]);
      ws["!cols"] = t[name][0].map(function (_, c) {
        const w = t[name].reduce(function (m, r) { return Math.max(m, String(r[c] == null ? "" : r[c]).length); }, 4);
        return { wch: Math.min(48, w * 1.6 + 2) };
      });
      X.utils.book_append_sheet(wb, ws, name);
    });
    const out = X.write(wb, { bookType: "xlsx", type: "array" });
    return save("案件ボード_" + stamp(ctx) + ".xlsx", out);
  }

  function csvText(rows) {
    return "\uFEFF" + rows.map(function (r) {
      return r.map(function (v) {
        const s = String(v == null ? "" : v);
        return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(",");
    }).join("\r\n");
  }
  function csv(ctx, which) {
    const t = tables(ctx);
    return save("案件ボード_" + which + "_" + stamp(ctx) + ".csv", csvText(t[which]));
  }
  function json(ctx) {
    const d = { meta: ctx.BASE.meta, events: ctx.BASE.events, materials: ctx.BASE.materials, people: ctx.P, items: ctx.BASE.items };
    return save("案件ボード_バックアップ_" + stamp(ctx) + ".json", JSON.stringify(d, null, 2));
  }

  window.BoardExport = { tables: tables, xlsx: xlsx, csv: csv, json: json };
})();
