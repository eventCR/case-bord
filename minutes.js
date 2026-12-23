/*
 * minutes.js — 議事録から作成。
 * 名前・社名・連絡先は、記号に置き換えてから渡す（mask.js）。画像・PDF は渡さない。
 * 議事録を入れてボタンを押すと、サーバー経由で Gemini に渡し、確認画面に並べる。
 * 送る前に人は見ないので、名前や社名かもしれない言葉は、すべて伏せてから送る。
 * 選んだファイル（または URL の一覧）は、項目名と照らして当てこみ、登録のときにアップロードする。
 * 議事録そのもの（文章・画像など）も、ドライブに保存できる。
 * このページから Gemini や Google ドライブへ、直接は繋がない（サーバーを通す）。登録は、確認画面でチェックしたものだけ。
 */
(function () {
  "use strict";
  let ctx = null, ui = null;
  const EMPTY = function () { return { answer: "", files: [], src: "", srcId: null, srcSaved: "", srcFiles: [], newFiles: [], accounts: null, people: [], orgs: [], sent: null, dict: null }; };
  let text = EMPTY();                     // 貼り付けた内容と選んだファイル（登録が終わるまで残す）。srcFiles・newFiles は { id, file, saved }
  let draft = null;                       // 確認中の内容 { project, cards, files }
  let busy = false, project = null;
  const Rows = window.BoardRows;
  const $ = function (id) { return document.getElementById(id); };
  const clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  const esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  };
  const str = function (v, max) { return (typeof v === "string" || typeof v === "number" ? String(v) : "").trim().slice(0, max || 500); };
  const norm = function (s) { return String(s || "").normalize("NFKC").toLowerCase().replace(/[\s　_\-・.,、。「」『』【】()\/]/g, ""); };

  function init(c, editorUi) { ctx = c; ui = editorUi; }
  const items = function () { return ctx.BASE.items; };
  const findItem = function (id) { return items().find(function (i) { return i.id === id; }); };

  /* ---------- Gemini に渡す指示文 ---------- */
  function prompt() {
    const B = ctx.BASE, E = ctx.E;
    const today = E.toIso(ctx.today) + "（" + "日月火水木金土"[E.weekday(ctx.today)] + "）";
    const L = [
      "あなたは、イベント案件の進行管理の担当です。最後に渡す議事録から、進行管理表に登録する内容を抜き出し、下の形式の JSON だけを出力してください。",
      "",
      "# 守ること",
      "- 議事録に書かれていることだけを使う。書かれていない担当・期限・内容は推測せず、null にする。",
      "- 1つの制作物・発注物・手配ごとに、1つの項目にまとめる。細かい作業は、その項目の tasks に入れる。",
      "- 「登録済みの項目」に同じものがあれば、existing にその行の「No.」と名前をそのまま書く。なければ null にする。",
      "- area は「領域」の名前から選ぶ。迷うときは一番近いものを選び、理由を unsure に書く。",
      "- 人の名前・会社名・連絡先は、PSN01・ORG01・CNT01 のような記号に置き換えてある。記号は変えず、そのまま書く。元の名前を推測しない。",
      "- 日付は YYYY-MM-DD にする。年がなければ、議事録の開催日（分からなければ今日）に一番近い、これから来る日付にする。",
      "- 「来週の金曜」のような書き方は日付に直し、unsure に元の表現を書く。「月末ごろ」「なるべく早く」など、日付が決まらないものは null にして、unsure に元の表現を書く。",
      "- 金額は、議事録に書かれているときだけ costs に入れる。単価と個数があれば price と qty、「一式」や総額だけなら amount に、数字で書く。計算や推測はしない。",
      "- 決定していない案、すでに終わった話、雑談は入れない。",
      "- source には、根拠になった議事録の文を短くそのまま書く。",
      "- JSON の前後に、説明を書かない。",
      "",
      "# 形式",
      "```json",
      JSON.stringify({
        items: [{
          existing: "No.3 のれん（登録済みにあるとき。なければ null）",
          name: "項目の名前",
          area: "領域の名前",
          cat: "種類（備品・台本など。なければ null）",
          ball: ["いま対応する番の人の記号（はっきり書かれているときだけ。何人でもよい。なければ空の []）"],
          next: { text: "次にやること", due: "YYYY-MM-DD または null" },
          schedule: [{ label: "日程の名前", date: "YYYY-MM-DD", kind: "日程の種類" }],
          tasks: [{ title: "作業の内容", assignee: "PSN01 のような記号 または null", due: "YYYY-MM-DD または null" }],
          costs: [{ name: "品目", price: "単価の数字 または null", qty: "個数の数字 または null", unit: "単位 または null", amount: "一式・総額の数字 または null" }],
          note: "残しておくべき決定事項や条件（なければ null）",
          source: "根拠になった議事録の文",
          unsure: ["人が確認したほうがよい点"]
        }]
      }, null, 2),
      "```",
      "",
      "# 日程の種類（kind はこの中から）",
      Object.keys(E.KINDS).map(function (k) { return E.KINDS[k]; }).join("、"),
      "",
      "# 今日",
      today
    ];
    if (B.events.length) L.push("本番：" + B.events.map(function (e) { return e.start + (e.end !== e.start ? "〜" + e.end : ""); }).join("、")); // 本番の名前は送らない
    L.push("", "# 領域", B.meta.areas.map(function (a) { return a.name; }).join("、"), "");
    return L.join("\n");
  }
  /** 登録済みの項目の一覧（名前を伏せてから送る） */
  function itemList() {
    const list = ctx.allItems().filter(function (i) { return !i.cancelled; });
    return list.length ? list.map(function (i) {
      const a = ctx.BASE.meta.areas.find(function (x) { return x.id === i.area; });
      return "- " + (i.no == null ? "" : "No." + i.no + " ") + i.name + "［" + (a ? a.name : "") + "］";
    }).join("\n") : "（まだありません）";
  }

  /* ---------- 名前・社名を伏せる ---------- */
  const Mask = window.BoardMask;
  const notOrg = function (w) { return /(部|課|係|長|担当)$|^(営業|制作|運営|進行|会場|デザイン|施工|兼任)$/.test(w); };
  function dict() {
    const P = ctx.P, people = [], orgs = [], linked = {}, byName = {};
    Object.keys(P).forEach(function (k) {
      people.push({ id: k, name: P[k].name, login: P[k].login });
      if (P[k].login) linked[P[k].login] = 1;
      byName[norm(P[k].name)] = 1;
      const n = String(P[k].name).normalize("NFKC"), re = /\(([^)]+)\)/g; let m;
      while ((m = re.exec(n))) if (!notOrg(m[1])) orgs.push(m[1]);
      if (P[k].org && !notOrg(P[k].org)) orgs.push(P[k].org);
    });
    // 登壇者・当日スタッフの名前
    (ctx.BASE.rows || []).forEach(function (r) { const nm = r.k === "cast" || r.k === "staff" ? r.name : r.k === "col" ? r.who : ""; if (nm && !byName[norm(nm)]) { byName[norm(nm)] = 1; people.push({ id: "d:" + nm, name: nm }); } });
    (text.accounts || []).forEach(function (u) { if (!linked[u.login] && !byName[norm(u.name)]) people.push({ id: "u:" + u.login, name: u.name, login: u.login }); });
    items().forEach(function (i) {
      orgs.push.apply(orgs, ctx.E.vendorNames(i.vendor)); // 納品元の社名
      Object.keys(i.fields || {}).forEach(function (k) { const v = String(i.fields[k]).trim(); if (/発注先|会社|業者|取引先|クライアント|仕入|施工|印刷所|社名|客先|先方/.test(k) && v.length >= 2 && v.length <= 30) orgs.push.apply(orgs, ctx.E.vendorNames(v)); });
    });
    // 場所の名前も伏せる（「本社」「第2倉庫」のような、社名の入りようがない呼び方は除く）
    ctx.E.placesOf(ctx.BASE.meta).forEach(function (p) { if (!/^(第?[0-9０-９一二三]*)?(本社|支社|会社|会場|倉庫|事務所|事務局|控室|控え室|工場|店舗|屋外|屋内|楽屋|受付|搬入口)$/.test(p.name)) orgs.push(p.name); });
    return Mask.dictionary({ people: people, extraPeople: text.people, orgs: orgs.concat(ctx.BASE.meta.hide || [], text.orgs) });
  }
  /** 送る文章を作る。名前や社名かもしれない言葉が見つからなくなるまで、伏せる */
  function outgoing() {
    const ok = ctx.BASE.meta.areas.map(function (a) { return a.name; }).concat(items().map(function (i) { return i.name; })).map(function (w) { return w.normalize("NFKC").trim(); });
    let o, more;
    for (let i = 0; i < 6; i++) {
      const d = dict(), list = Mask.apply(itemList(), d), src = Mask.apply(text.src.trim(), d);
      o = { dict: d, list: list, src: src, head: prompt(), body: "# 登録済みの項目\n" + list + "\n\n# 議事録\n" + src };
      more = 0;
      Mask.suspects(src + "\n\n" + list, ok).forEach(function (x) { const l = x.kind === "ORG" ? text.orgs : text.people; if (l.indexOf(x.word) < 0) { l.push(x.word); more += 1; } });
      if (!more) break;
    }
    return o;
  }

  /* ---------- Gemini の答えを読む ---------- */
  /** Gemini の答えから JSON を取り出す。前後の説明や ``` があってもよい。 */
  function parseAnswer(src) {
    const s = src.replace(/[\u200b\ufeff]/g, "").replace(/\u00a0/g, " ");
    const starts = [s.indexOf("{"), s.indexOf("[")].filter(function (n) { return n >= 0; });
    if (!starts.length) throw new Error("Gemini の答えに、登録できる内容がありませんでした。もう一度押してください");
    const from = Math.min.apply(null, starts), to = Math.max(s.lastIndexOf("}"), s.lastIndexOf("]"));
    const body = s.slice(from, to + 1);
    let o;
    try { o = JSON.parse(body); }
    catch (e) {
      try { o = JSON.parse(body.replace(/,(\s*[}\]])/g, "$1")); }
      catch (e2) { throw new Error("Gemini の答えを読み取れませんでした。もう一度押してください。続くときは、議事録を短く分けてください"); }
    }
    const list = Array.isArray(o) ? o : o && Array.isArray(o.items) ? o.items : null;
    if (!list) throw new Error("Gemini の答えの形が違いました。もう一度押してください");
    const good = list.filter(function (x) { return x && typeof x === "object" && !Array.isArray(x); });
    if (good.length > 200) throw new Error("項目が多すぎます（200件まで）。議事録を分けてください。");
    return good;
  }
  /** 日付を YYYY-MM-DD にそろえる。ありえない日付は null */
  function isoDate(v) {
    const m = /^(\d{4})[-\/.年](\d{1,2})[-\/.月](\d{1,2})日?$/.exec(str(v).normalize("NFKC"));
    if (!m) return null;
    const iso = m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2), n = ctx.E.dayNumber(iso);
    return n !== null && ctx.E.toIso(n) === iso ? iso : null;
  }
  const blank = function (v) { return !str(v) || /^(null|なし|未定|不明)$/i.test(str(v)); };
  function findPerson(v) {
    const clean = function (s) { return norm(String(s).normalize("NFKC").replace(/\(.*?\)/g, "").trim().replace(/(さん|さま|様|氏|くん|君)$/, "")); };
    const P = ctx.P, q = clean(v), keys = Object.keys(P);
    if (!q) return null;
    const exact = keys.filter(function (k) { return clean(P[k].name) === q || norm(P[k].name) === norm(v); });
    if (exact.length === 1) return exact[0];
    if (exact.length || q.length < 2) return null;
    const part = keys.filter(function (k) { const n = clean(P[k].name); return n.length >= 2 && (n.indexOf(q) === 0 || q.indexOf(n) === 0); }); // 名字だけ・フルネームの違い
    return part.length === 1 ? part[0] : null;
  }

  function toCard(x, i, all, d) {
    const E = ctx.E, areas = ctx.BASE.meta.areas, warn = [], lost = Mask.unknown(x);
    if (lost.length) warn.push("元に戻せない記号があります：" + lost.join("、"));
    x = Mask.deep(x, ["assignee", "ball", "existing"]);
    const date = function (v, what) {
      if (blank(v)) return "";
      const d = isoDate(v);
      if (!d) warn.push(what + "の日付「" + str(v, 40) + "」を読めなかったので、空にしました");
      return d || "";
    };
    const person = function (v, what) {
      if (blank(v)) return "";
      const tk = Mask.person(v);
      if (tk) {
        if (tk.ids.length === 1 && ctx.P[tk.ids[0]]) return tk.ids[0];
        warn.push(what + "「" + str(tk.label, 40) + "」" + (tk.ids.length > 1 ? "に当てはまる人が、複数います。選んでください" : /^u:/.test(tk.ids[0] || "") ? "は、この案件のメンバーに入っていません" : "は、メンバーから1人に決められませんでした"));
        return "";
      }
      const p = findPerson(v);
      if (!p) warn.push(what + "「" + str(v, 40) + "」は、メンバーから1人に決められませんでした");
      return p || "";
    };
    const name = str(x.name, 200), exRaw = blank(x.existing) ? "" : str(x.existing, 240);
    let target = "";
    if (exRaw) {
      const m = /^No\.?\s*([\d.]+)\s*(.*)$/i.exec(exRaw.normalize("NFKC")), nm = norm((m ? m[2] : exRaw).replace(/[［\[].*$/, ""));
      let hit = items().filter(function (i) { return norm(i.name) === nm || norm(Mask.apply(i.name, d)) === nm; }); // 伏せた名前どうしで比べる
      if (hit.length > 1 && m) hit = hit.filter(function (i) { return Number(i.no) === Number(m[1]); });
      if (hit.length === 1) target = hit[0].id;
      else warn.push("登録済みの「" + Mask.restore(exRaw) + "」が見つかりませんでした。登録先を確認してください");
    } else {
      const same = items().filter(function (i) { return norm(i.name) === norm(name); });
      if (same.length === 1) target = same[0].id;
      else {
        const near = items().filter(function (i) { const a = norm(i.name), b = norm(name); return a.length >= 2 && b.length >= 2 && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0); });
        if (near.length) warn.push("似た項目があります：" + near.slice(0, 3).map(function (i) { return i.name; }).join("、"));
      }
    }
    const old = target && findItem(target);
    if (old && E.isCancelled(old)) warn.push("登録済みの「" + old.name + "」は、" + E.stopLabel(old) + "になっています。登録しても、元には戻りません");
    const area = areas.find(function (a) { return norm(a.name) === norm(x.area) || a.id === x.area; });
    if (!area && !target) warn.push(blank(x.area) ? "領域が決まっていません" : "領域「" + str(x.area, 40) + "」は、この案件にありません");
    const next = x.next && typeof x.next === "object" ? x.next : {};
    const kinds = {}; Object.keys(E.KINDS).forEach(function (k) { kinds[E.KINDS[k]] = k; kinds[k] = k; });
    const ms = [];
    (Array.isArray(x.schedule) ? x.schedule : []).slice(0, 50).forEach(function (m) {
      if (!m || typeof m !== "object") return;
      const label = str(m.label, 60).replace(/\n/g, " ") || str(m.kind, 20), d = date(m.date, "日程「" + label + "」");
      if (!label || !d) { if (label && blank(m.date)) warn.push("日程「" + label + "」は、日付がないので入れていません"); return; }
      let k = kinds[str(m.kind)];
      if (!k) { k = "due"; warn.push("日程「" + label + "」の種類が分からないので、「締切」にしました"); }
      ms.push({ label: label, date: d, kind: k });
    });
    const tasks = (Array.isArray(x.tasks) ? x.tasks : []).slice(0, 100).map(function (t) {
      const title = t && typeof t === "object" ? str(t.title, 200) : str(t, 200);
      if (!title) return null;
      return { id: ctx.store.newId("t"), title: title, assignee: person(t.assignee, "担当"), due: date(t.due, "「" + title.slice(0, 20) + "」") };
    }).filter(Boolean);
    const costs = [];
    (Array.isArray(x.costs) ? x.costs : []).slice(0, 50).forEach(function (c) {
      if (!c || typeof c !== "object") return;
      const cname = blank(c.name) ? "" : str(c.name, 100), v = {};
      ["price", "qty", "amount"].forEach(function (k) {
        v[k] = blank(c[k]) ? null : Rows.num(c[k]);
        if (Number.isNaN(v[k])) { v[k] = null; warn.push("「" + (cname || "金額") + "」の数字「" + str(c[k], 30) + "」を読めなかったので、空にしました"); }
      });
      if (v.price === null && v.amount === null) { if (cname && v.qty !== null) costs.push({ name: cname, mode: "unit", price: "", qty: v.qty, unit: blank(c.unit) ? "" : str(c.unit, 20) }); return; }
      costs.push(v.price !== null ? { name: cname, mode: "unit", price: v.price, qty: v.qty, unit: blank(c.unit) ? "" : str(c.unit, 20) } : { name: cname, mode: "set", amount: v.amount });
    });
    const nextText = blank(next.text) ? "" : str(next.text, 300), nextDue = date(next.due, "次の期限");
    const balls = (Array.isArray(x.ball) ? x.ball.slice(0, 20) : String(x.ball == null ? "" : x.ball).split(/[、,，\/]/)).map(function (b) { return person(b, "ボールの持ち主"); }).filter(function (b, i, l) { return b && l.indexOf(b) === i; });
    (Array.isArray(x.unsure) ? x.unsure : blank(x.unsure) ? [] : [x.unsure]).slice(0, 10).forEach(function (u) { if (!blank(u)) warn.push(str(u, 200)); });
    return {
      id: ctx.store.newId("i"), on: !warn.length, warn: warn, target: target, name: name, area: area ? area.id : "",
      cat: blank(x.cat) ? "" : str(x.cat, 60), balls: balls, nextText: nextText, nextDue: nextDue, ms: ms, costs: costs, tasks: tasks,
      note: blank(x.note) ? "" : str(x.note, 2000), source: blank(x.source) ? "" : str(x.source, 400)
    };
  }

  /** 付けるファイル（URL と、選んだファイル） */
  function parseFiles(links, cards) {
    const out = [], seen = {};
    links.forEach(function (l) {
      if (seen[l.url]) return;
      seen[l.url] = 1;
      out.push({ label: l.label, url: l.url, to: guessTarget(l.label, cards) });
    });
    text.newFiles.forEach(function (n) { out.push({ label: n.file.name, file: n.file, id: n.id, to: guessTarget(n.file.name, cards) }); });
    out.forEach(function (f) { f.on = !!f.to; });
    return out.slice(0, 300);
  }
  /** ファイル名に入っている、いちばん長い項目名を選ぶ。同じ長さで並んだら決めない。 */
  function guessTarget(label, cards) {
    const n = norm(label);
    let best = [], len = 1;
    const test = function (value, name) {
      const k = norm(name);
      if (k.length < 2 || n.indexOf(k) < 0 || k.length < len) return;
      if (k.length > len) { best = []; len = k.length; }
      if (best.indexOf(value) < 0) best.push(value);
    };
    items().forEach(function (i) { test("i:" + i.id, i.name); });
    cards.forEach(function (c) { if (!c.target) test("c:" + c.id, c.name); });
    return best.length === 1 ? best[0] : "";
  }

  /* ---------- 画面1：議事録を入れる ---------- */
  function open() {
    if (!ui.guard(false)) return;
    if (!ctx.BASE.meta.areas.length) { ctx.toast("先に「設定」で、使う領域を選んでください"); return; }
    if (draft && draft.project === ctx.store.state.project) { renderReview(); return; }
    if (project !== ctx.store.state.project) { draft = null; text = EMPTY(); project = ctx.store.state.project; }
    Mask.load(project);
    renderPaste();
  }
  const keepPaste = function () {
    if ($("mn-files")) text.files = Rows.raw("mn-files");
    if ($("mn-src")) text.src = $("mn-src").value;
  };
  const picked = function (list, kind) {
    return list.map(function (x) {
      return '<span class="mn-pick">' + esc(x.file.name) + ' <span class="note">' + window.BoardFiles.sizeText(x.file.size) + (x.saved ? "・保存済み" : "") + '</span><button type="button" class="btn ghost small" data-min="unpick" data-kind="' + kind + '" data-id="' + esc(x.id) + '" aria-label="' + esc(x.file.name) + ' を外す">外す</button></span>';
    }).join("");
  };
  /** 自動で整理できない理由と、直し方。使えるときは空 */
  function notReady() {
    const ai = ctx.store.state.ai;
    if (ai) return "";
    if (!ctx.isAdmin()) return "<b>まだ自動で整理できません。</b>管理者に、Gemini の設定を頼んでください。";
    return ai === null
      ? "<b>まだ自動で整理できません。Apps Script が古いままです。</b><ol><li>Apps Script の Code.gs を、新しいものに貼り替えて保存する</li><li>「デプロイを管理」→ 編集 → 新バージョン → デプロイ</li><li>この画面で、もう一度「整理する」を押す</li></ol>"
      : "<b>まだ自動で整理できません。Gemini のキーがありません。</b><ol><li>Google AI Studio で、キーを作る</li><li>Apps Script の「プロジェクトの設定」→「スクリプト プロパティ」に、GEMINI_API_KEY という名前でキーを入れて保存する</li><li>Apps Script で checkGemini を実行して、許可する</li><li>この画面で、もう一度「整理する」を押す</li></ol>";
  }
  function renderPaste() {
    const off = notReady();
    ui.openDialog("議事録から作成",
      '<p class="note" style="margin:0">議事録を入れて「整理する」を押すと、確認画面まで自動で進みます。確認するまで、何も登録されません。名前・社名・連絡先は、記号に置き換えてから Gemini に送ります。</p>'
      + '<div class="mn-warnbox" id="mn-off"' + (off ? "" : " hidden") + ">" + off + "</div>"
      + '<label class="field">議事録の文章<textarea id="mn-src" rows="7" placeholder="ここに議事録を貼り付け">' + esc(text.src) + "</textarea></label>"
      + '<label class="field">議事録のファイル（Word・文章のファイルは、上の欄に読み込みます）<input type="file" multiple class="mn-pickfile" data-kind="srcFiles"></label>'
      + '<div id="mn-srcFiles">' + picked(text.srcFiles, "srcFiles") + "</div>"
      + (text.srcFiles.length ? '<p class="note" style="margin:0">画像・PDF は保存だけします。中の名前を伏せられないので、Gemini には送りません。</p>' : "")
      + '<label class="field">項目に付ける画像・ファイル（なくてもよい。1つ 10MB まで）<input type="file" multiple class="mn-pickfile" data-kind="newFiles"></label>'
      + '<div id="mn-newFiles">' + picked(text.newFiles, "newFiles") + "</div>"
      + '<details' + (text.files.length ? " open" : "") + '><summary class="note">URL で付ける</summary>' + Rows.html("mn-files", "links", text.files) + "</details>"
      + '<p class="note" style="margin:0">ファイル名に項目の名前が入っていると、付ける項目を自動で選びます。議事録とファイルは、登録するときに保存されます。</p>'
      + '<p class="err" id="mn-err" role="alert" hidden></p>'
      + '<div class="row"><button type="button" class="btn" data-min="next" id="mn-next">整理する</button><button type="button" class="btn ghost" data-min="keep">議事録だけ保存</button><button type="button" class="btn ghost" data-action="close-dialog">閉じる</button></div>'
      + '<div id="mn-saved">' + window.BoardFiles.minutesSection() + "</div>");
    window.BoardFiles.hydrate();
  }

  /* ---------- 名前・社名を伏せて Gemini に渡し、確認画面へ進む ---------- */
  async function run(btn) {
    if (busy) return ui.err("mn-err", "いま、前の議事録を整理しています。終わるまでお待ちください");
    keepPaste();
    const urls = Rows.read("mn-files");
    if (urls.error) return ui.err("mn-err", urls.error);
    if (!text.src.trim()) {
      if (text.newFiles.length || text.files.length) { text.answer = ""; text.sent = null; const bad = build(); if (bad) return ui.err("mn-err", bad); return renderReview(); } // ファイルを付けるだけ
      return ui.err("mn-err", text.srcFiles.length ? "画像・PDF の中の文章は読み取れません。議事録の文章を貼り付けるか、Word のファイルを選んでください。保存だけなら「議事録だけ保存」を押してください" : "議事録の文章を貼り付けるか、ファイルを選んでください");
    }
    const at = ctx.store.state.project, here = function () { return btn.isConnected && $("dlg").open; };
    let fail = "";
    busy = true; btn.disabled = true; btn.textContent = "整理しています…（1分ほどかかることがあります）"; $("mn-err").hidden = true;
    try {
      if (!ctx.store.state.ai) await ctx.store.reload();                 // 設定を直した直後かもしれないので、確かめ直す
      if (!ctx.store.state.ai) fail = "まだ自動で整理できません。上の手順を確かめてください";
      else {
        if (ctx.isAdmin() && !text.accounts) text.accounts = await ctx.store.listUsers(); // 「アクセス」に登録した人の名前も伏せる
        let o, answer = null;
        for (let i = 0; answer === null; i++) {
          o = outgoing();
          try { answer = await ctx.store.askGemini(o.head, o.body); }
          catch (e) {                                                    // サーバーが名前を見つけて止めたら、それも伏せて送り直す
            if (!e.words || !e.words.length || i >= 3) throw e;
            e.words.forEach(function (w) { if (text.people.indexOf(w) < 0) text.people.push(w); });
          }
        }
        if (ctx.store.state.project !== at || project !== at) return;    // 待つ間に案件が切り替わった
        text.answer = answer; text.sent = { list: o.list, src: o.src }; text.dict = o.dict;
        fail = build();
      }
    } catch (e) {
      fail = (e.message || "Gemini に渡せませんでした").replace(/。$/, "");
      if (e.code === "ai_busy" && ctx.isAdmin()) fail += "。何度も続くときは、Apps Script で checkGemini を実行して、許可してください";
    } finally { busy = false; }
    if (!here()) { ctx.toast(fail ? "議事録を整理できませんでした：" + fail : "議事録の整理が終わりました。「議事録から作成」を開いて確認してください"); return; }
    if (!fail) { renderReview(); return; }
    const off = notReady();
    $("mn-off").innerHTML = off; $("mn-off").hidden = !off;
    btn.disabled = false; btn.textContent = "整理する";
    ui.err("mn-err", fail);
    (off ? $("mn-off") : $("mn-err")).scrollIntoView({ block: "center" });
  }
  /** 伏せた文章を、記号に色を付けて出す */
  function paint(t) {
    return t.split(/((?:PSN|ORG|CNT)\d{2,4})/).map(function (x, i) { return i % 2 ? '<mark class="ok" title="元の言葉：' + esc(Mask.label(x)) + '">' + x + "</mark>" : esc(x); }).join("");
  }
  /** ファイルを選んだとき。議事録の文章ファイルは、中身を文章の欄に入れる。 */
  async function onPick(input) {
    const kind = input.dataset.kind, files = Array.from(input.files);
    keepPaste();
    const bad = files.map(window.BoardFiles.problem).filter(Boolean);
    for (const f of files) {
      if (window.BoardFiles.problem(f)) continue;
      if (kind === "srcFiles" && (/^text\/plain/.test(f.type) || /\.(txt|md|docx)$/i.test(f.name))) {
        try { text.src = (text.src ? text.src + "\n\n" : "") + (/\.docx$/i.test(f.name) ? await readDocx(f) : await readText(f)); }
        catch (e) { bad.push("「" + f.name + "」の文章を読めませんでした。中身をコピーして貼り付けてください"); }
        continue;
      }
      if (!text[kind].some(function (x) { return x.file.name === f.name && x.file.size === f.size && x.file.lastModified === f.lastModified; })) text[kind].push({ id: ctx.store.newId("f"), file: f });
    }
    const top = $("dlg-body").scrollTop;
    renderPaste();
    $("dlg-body").scrollTop = top;
    if (bad.length) ui.err("mn-err", bad.join(" / "));
  }
  /** 文字コードは UTF-8、だめなら Shift_JIS（Windows のメモ帳の古い形式）で読む */
  async function readText(f) {
    const b = await f.arrayBuffer();
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch (e) { return new TextDecoder("shift_jis").decode(b); }
  }
  /** Word（.docx）から文章だけを取り出す。.docx は zip なので、中の word/document.xml を開く。 */
  async function readDocx(f) {
    const b = new Uint8Array(await f.arrayBuffer()), v = new DataView(b.buffer), name = "word/document.xml";
    let e = b.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error("zip");
    let p = v.getUint32(e + 16, true);
    for (let i = v.getUint16(e + 10, true); i > 0; i--) {
      const len = v.getUint16(p + 28, true), n = new TextDecoder().decode(b.subarray(p + 46, p + 46 + len));
      if (n === name) {
        const h = v.getUint32(p + 42, true), from = h + 30 + v.getUint16(h + 26, true) + v.getUint16(h + 28, true);
        const raw = new Blob([b.subarray(from, from + v.getUint32(p + 20, true))]);
        const xml = v.getUint16(p + 10, true) === 0 ? await raw.text() : await new Response(raw.stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
        const doc = new DOMParser().parseFromString(xml, "application/xml"), lines = [];
        Array.from(doc.getElementsByTagName("w:p")).forEach(function (el) {
          let s = "";
          Array.from(el.getElementsByTagName("*")).forEach(function (t) { if (t.tagName === "w:t") s += t.textContent; else if (t.tagName === "w:tab") s += "\t"; else if (t.tagName === "w:br") s += "\n"; });
          lines.push(s);
        });
        const out = lines.join("\n").trim();
        if (!out) throw new Error("empty");
        return out;
      }
      p += 46 + len + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    throw new Error("no document");
  }
  /** 議事録そのものをドライブに保存する。保存したものは、もう一度送らない。 */
  async function saveMinutes() {
    const src = text.src.trim();
    let n = 0;
    if (src && src !== text.srcSaved) {
      const f = new File([src], "議事録_" + ctx.E.toIso(ctx.today) + ".txt", { type: "text/plain" });
      if (!text.srcId || text.srcId.src !== src) text.srcId = { src: src, id: ctx.store.newId("f") };
      await window.BoardFiles.send(f, { kind: "minutes", id: text.srcId.id });
      text.srcSaved = src; n += 1;
    }
    for (const x of text.srcFiles) { if (!x.saved) { await window.BoardFiles.send(x.file, { kind: "minutes", id: x.id }); x.saved = true; n += 1; } }
    return n;
  }
  async function keepMinutes(btn) {
    keepPaste();
    if (!text.src.trim() && !text.srcFiles.length) return ui.err("mn-err", "保存する議事録を入れてください");
    btn.disabled = true; btn.textContent = "保存しています…";
    try {
      const n = await saveMinutes();
      await ctx.store.reload();
      ctx.toast(n ? "議事録を保存しました" : "この議事録は、もう保存してあります");
      if ($("mn-src")) { keepPaste(); renderPaste(); }
    } catch (e) { btn.disabled = false; btn.textContent = "議事録だけ保存"; if ($("mn-err")) ui.err("mn-err", "保存できませんでした：" + (e.message || "")); else ctx.toast("議事録を保存できませんでした"); }
  }
  /** 答えとファイルから、確認する内容を作る。問題があれば、その文を返す。 */
  function build() {
    let cards = [];
    try { if (text.answer.trim()) { const d = text.dict || dict(); cards = parseAnswer(text.answer).map(function (x, i, a) { return toCard(x, i, a, d); }); } }
    catch (e) { return e.message; }
    const files = parseFiles(Rows.check("links", text.files).value || [], cards);
    if (!cards.length && !files.length) return "登録できる内容がありませんでした";
    draft = { project: ctx.store.state.project, cards: cards, files: files };
    return "";
  }
  /* ---------- 画面2：確認 ---------- */
  const people = function (first) { return first.concat(Object.keys(ctx.P).map(function (k) { return [k, ctx.P[k].name]; })); };
  const itemLabel = function (i) { return (i.no == null ? "" : "No." + i.no + " ") + i.name; };

  function cardHtml(c) {
    const opt = ui.opt, ex = c.target ? findItem(c.target) : null;
    const areas = ctx.BASE.meta.areas.map(function (a) { return [a.id, a.name]; });
    const taskRows = c.tasks.map(function (t, i) {
      const same = ex && (ex.tasks || []).some(function (e) { return norm(e.title) === norm(t.title); });
      return '<div class="mn-task"><input class="mn-tt" data-i="' + i + '" value="' + esc(t.title) + '" aria-label="タスク">'
        + '<select class="mn-tw" data-i="' + i + '" aria-label="担当">' + opt(people([["", "担当なし"]]), t.assignee) + "</select>"
        + '<input class="mn-td" data-i="' + i + '" type="date" value="' + esc(t.due) + '" aria-label="期限">'
        + (same ? '<span class="tag">更新</span>' : "")
        + '<button type="button" class="btn ghost small" data-min="task-del" data-i="' + i + '" aria-label="このタスクを外す">外す</button></div>';
    }).join("");
    return '<section class="mn-card' + (c.warn.length ? " warn" : "") + '" data-card="' + esc(c.id) + '">'
      + '<label class="check mn-on"><input type="checkbox" class="mn-chk" ' + (c.on ? "checked" : "") + "> <b>" + esc(ex ? ex.name : c.name || "（名前なし）") + '</b> <span class="tag">' + (ex ? "既存を更新" : "新規") + "</span></label>"
      + (c.warn.length ? '<ul class="mn-warn">' + c.warn.map(function (w) { return "<li>" + esc(w) + "</li>"; }).join("") + "</ul>" : "")
      + (c.source ? '<p class="note mn-src">議事録：「' + esc(c.source) + "」</p>" : "")
      + '<label class="field">登録先<select class="mn-target">' + opt([["", "新しい項目として作る"]].concat(items().map(function (i) { return [i.id, "更新：" + itemLabel(i)]; })), c.target) + "</select></label>"
      + (ex ? "" : '<div class="grid2"><label class="field">名前<input class="mn-name" value="' + esc(c.name) + '"></label>'
        + '<label class="field">領域<select class="mn-area">' + opt((c.area ? [] : [["", "選んでください"]]).concat(areas), c.area) + "</select></label>"
        + '<label class="field">種類<input class="mn-cat" value="' + esc(c.cat) + '"></label></div>')
      + '<div class="grid2"><label class="field">次にやること<input class="mn-nt" value="' + esc(c.nextText) + '"></label>'
      + '<label class="field">その期限<input class="mn-nd" type="date" value="' + esc(c.nextDue) + '"></label></div>'
      + '<div class="mn-ball">' + ui.ballPick({ sel: c.balls, note: ex ? "誰も選ばないと、いまの持ち主のままです。" : "誰も選ばないと、自動になります。" }) + "</div>"
      + (ex && ex.next && ex.next.text ? '<p class="note" style="margin:0">いまの「次にやること」：' + esc(ex.next.text) + (ex.next.due ? "（" + esc(ex.next.due) + "）" : "") + "</p>" : "")
      + (taskRows ? '<div class="mn-tasks"><span class="mn-cap">タスク</span>' + taskRows + "</div>" : "")
      + '<div class="mn-tasks"><span class="mn-cap">日程</span>' + Rows.html("", "ms", c.ms, "mn-ms") + "</div>"
      + '<div class="mn-tasks"><span class="mn-cap">金額</span>' + Rows.html("", "costs", c.costs, "mn-costs") + "</div>"
      + (c.note ? '<label class="field">メモ' + (ex ? "（いまのメモの後ろに足す）" : "") + '<textarea class="mn-note" rows="2">' + esc(c.note) + "</textarea></label>" : "")
      + "</section>";
  }
  function renderReview(keepScroll) {
    const top = keepScroll ? $("dlg-body").scrollTop : 0;
    const cs = draft.cards.map(function (c) { if (c.target && !findItem(c.target)) c.target = ""; return c; });
    const group = function (title, list, note) { return list.length ? "<h4 class=\"mn-h\">" + title + "（" + list.length + "件）</h4>" + (note ? '<p class="note" style="margin:0">' + note + "</p>" : "") + list.map(cardHtml).join("") : ""; };
    const targets = [["", "選んでください"]].concat(cs.filter(function (c) { return !c.target; }).map(function (c) { return ["c:" + c.id, "新規：" + (c.name || "（名前なし）")]; }), items().map(function (i) { return ["i:" + i.id, itemLabel(i)]; }));
    const files = draft.files.map(function (f, i) {
      if (!targets.some(function (t) { return t[0] === f.to; })) { const c = cs.find(function (x) { return "c:" + x.id === f.to; }); f.to = c && c.target ? "i:" + c.target : ""; if (!f.to) f.on = false; }
      return '<div class="mn-file" data-file="' + i + '"><label class="check"><input type="checkbox" class="mn-fchk" ' + (f.on ? "checked" : "") + "> " + (f.url ? '<a href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer">' + esc(f.label) + "</a>" : esc(f.label) + ' <span class="note">' + window.BoardFiles.sizeText(f.file.size) + "</span>") + "</label>"
        + '<select class="mn-fto" aria-label="当てこむ項目">' + ui.opt(targets, f.to) + "</select></div>";
    }).join("");
    ui.openDialog("登録する内容を確認",
      '<p class="note" style="margin:0">チェックが付いたものだけを登録します。内容はここで直せます。登録したあとも、いつもどおり手で編集できます。</p>'
      + group("要確認", cs.filter(function (c) { return c.warn.length; }), "はっきりしない点があります。確かめてから、チェックを付けてください。")
      + group("新規", cs.filter(function (c) { return !c.warn.length && !c.target; }))
      + group("既存の更新", cs.filter(function (c) { return !c.warn.length && c.target; }), "同じ名前のタスク・日程・品目は上書きし、ほかは足します。工程の状態は変えません。")
      + (files ? '<h4 class="mn-h">ファイル（' + draft.files.length + '件）</h4><p class="note" style="margin:0">選んだ項目に付けます。ファイル名に項目の名前が入っていれば、自動で選んであります。</p>' + files : "")
      + (text.sent ? '<details id="mn-sent"><summary class="note">Gemini に送った文章を見る</summary><p class="note">緑の記号が、伏せた言葉です（重ねると、元の言葉が出ます）。伏せもれがあれば、「設定」の「Gemini に送らない言葉」に足すと、次から伏せます。</p><div class="mn-prev">' + paint(text.sent.src) + '</div><p class="note">いっしょに送った、登録済みの項目名</p><div class="mn-prev small">' + paint(text.sent.list) + "</div></details>" : "")
      + '<div class="dlg-foot"><p class="err" id="mn-err" role="alert" hidden></p>'
      + '<div class="row"><button type="button" class="btn" data-min="save" id="mn-save">チェックしたものを登録</button>'
      + '<button type="button" class="btn ghost" data-min="back">議事録に戻る</button>'
      + '<button type="button" class="btn ghost" data-action="close-dialog">閉じる</button></div></div>');
    if (keepScroll) $("dlg-body").scrollTop = top;
  }
  /** 画面の入力を draft に写す */
  function sync() {
    if (!draft) return;
    document.querySelectorAll("#dlg-body [data-card]").forEach(function (el) {
      const c = draft.cards.find(function (x) { return x.id === el.dataset.card; });
      if (!c) return;
      const get = function (cls, key) { const n = el.querySelector(cls); if (n) c[key] = n.value.trim(); };
      c.on = el.querySelector(".mn-chk").checked;
      get(".mn-target", "target"); get(".mn-name", "name"); get(".mn-area", "area"); get(".mn-cat", "cat"); get(".mn-nt", "nextText");
      get(".mn-nd", "nextDue"); get(".mn-note", "note");
      c.balls = ui.pickedBalls(el.querySelector(".mn-ball"));
      c.ms = Rows.raw(el.querySelector(".mn-ms")); c.costs = Rows.raw(el.querySelector(".mn-costs"));
      el.querySelectorAll(".mn-tt").forEach(function (n) { c.tasks[n.dataset.i].title = n.value.trim(); });
      el.querySelectorAll(".mn-tw").forEach(function (n) { c.tasks[n.dataset.i].assignee = n.value; });
      el.querySelectorAll(".mn-td").forEach(function (n) { c.tasks[n.dataset.i].due = n.value; });
    });
    document.querySelectorAll("#dlg-body [data-file]").forEach(function (el) {
      const f = draft.files[el.dataset.file];
      if (f) { f.on = el.querySelector(".mn-fchk").checked; f.to = el.querySelector(".mn-fto").value; }
    });
  }

  /* ---------- 登録 ---------- */
  /** 確認した内容を、項目に重ねる（やり直しても二重にならないように、ID と名前で突き合わせる） */
  function merge(it, c, got, isNew) {
    if (c.nextText || c.nextDue) it.next = { text: c.nextText || (it.next && it.next.text) || "", due: c.nextDue || (!c.nextText && it.next && it.next.due) || null };
    if (c.balls.length) it.ball = ctx.E.packBall(c.balls);
    it.tasks = it.tasks || [];
    c.tasks.forEach(function (t) {
      if (!t.title) return;
      const cur = it.tasks.find(function (e) { return e.id === t.id || norm(e.title) === norm(t.title); });
      if (cur) { if (t.assignee) cur.assignee = t.assignee; if (t.due) cur.due = t.due; }
      else it.tasks.push({ id: t.id, title: t.title, assignee: t.assignee || null, due: t.due || null, status: "todo" });
    });
    it.ms = it.ms || [];
    got.ms.forEach(function (m) {
      const cur = it.ms.find(function (e) { return norm(e[0]) === norm(m[0]); });
      if (cur) { cur[1] = m[1]; cur[2] = m[2]; } else it.ms.push(m);
    });
    it.ms.sort(function (a, b) { return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0; });
    if (got.costs.length) {
      const old = Rows.costsOf(it);                   // 補足項目に書いてあった金額は、明細に移してから足す
      it.costs = clone(old.costs);
      if (old.moved) { if (Object.keys(old.fields).length) it.fields = old.fields; else delete it.fields; }
      got.costs.forEach(function (n) {
        const i = it.costs.findIndex(function (e) { return norm(e.name) === norm(n.name); });
        if (i >= 0) it.costs[i] = n; else it.costs.push(n);
      });
    }
    if (c.note && (it.note || "").indexOf(c.note) < 0) it.note = (it.note && !isNew ? it.note + "\n" : "") + c.note;
  }
  async function save() {
    if (busy || !ui.guard(false)) return;
    sync();
    if (draft.project !== ctx.store.state.project) return ui.err("mn-err", "案件が切り替わっています。元の案件に戻してから登録してください");
    const cards = draft.cards.filter(function (c) { return c.on; }), files = draft.files.filter(function (f) { return f.on; });
    if (!cards.length && !files.length) return ui.err("mn-err", "登録するものに、チェックを付けてください");
    const gotOf = {};
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i], who = "「" + (c.name || "名前なし") + "」";
      if (!c.target && !c.name) return ui.err("mn-err", "名前が空の項目があります");
      if (!c.target && !c.area) return ui.err("mn-err", who + "の領域を選んでください");
      const el = document.querySelector('[data-card="' + c.id + '"]'), ms = Rows.read(el.querySelector(".mn-ms")), costs = ms.error ? ms : Rows.read(el.querySelector(".mn-costs"));
      if (costs.error) return ui.err("mn-err", who + "：" + costs.error);
      gotOf[c.id] = { ms: ms.value, costs: costs.value };
    }
    for (let i = 0; i < files.length; i++) {
      if (!files[i].to) return ui.err("mn-err", "「" + files[i].label + "」を当てこむ項目を選んでください");
      if (files[i].to.indexOf("c:") === 0 && !cards.some(function (c) { return "c:" + c.id === files[i].to; })) return ui.err("mn-err", "「" + files[i].label + "」の当てこみ先が、登録するものに入っていません");
    }
    const btn = $("mn-save");
    busy = true; btn.disabled = true; btn.textContent = "登録しています…"; $("mn-err").hidden = true;
    try {
      await ctx.store.reload();                       // ほかの人の変更を消さないように、最新に重ねる
      const out = {};
      let no = items().reduce(function (m, i) { return Math.max(m, Math.floor(i.no || 0)); }, 0);
      const pick = function (id) {
        if (!out[id]) { const cur = findItem(id); if (!cur) throw new Error("更新先の項目が、削除されています。登録先を選び直してください"); out[id] = clone(cur); }
        return out[id];
      };
      cards.forEach(function (c) {
        if (c.target) { merge(pick(c.target), c, gotOf[c.id], false); return; }
        if (findItem(c.id)) { merge(pick(c.id), c, gotOf[c.id], false); return; } // 前回の登録が途中まで届いていた
        const area = ctx.BASE.meta.areas.find(function (a) { return a.id === c.area; });
        if (!area) throw new Error("「" + c.name + "」の領域が、この案件にありません");
        no += 1;
        const it = { id: c.id, no: no, area: area.id, name: c.name, cat: c.cat, stages: area.stages.map(function () { return "todo"; }), tasks: [], ms: [], next: null };
        merge(it, c, gotOf[c.id], true);
        out[c.id] = it;
      });
      files.forEach(function (f) {
        if (!f.url) return;
        const it = pick(f.to.slice(2));
        it.links = it.links || [];
        if (!it.links.some(function (l) { return l.url === f.url; })) it.links.push({ label: f.label, url: f.url });
      });
      const list = Object.keys(out).map(function (k) { return out[k]; });
      if (list.length) await ctx.store.saveItems(list, function (n) { btn.textContent = "登録しています… " + n + " / " + list.length; });
      const ups = files.filter(function (f) { return f.file; });
      for (let i = 0; i < ups.length; i++) {
        if (ups[i].done) continue;
        btn.textContent = "ファイルを保存しています… " + (i + 1) + " / " + ups.length;
        await window.BoardFiles.send(ups[i].file, { kind: "item", item: ups[i].to.slice(2), id: ups[i].id });
        ups[i].done = true;
      }
      btn.textContent = "議事録を保存しています…";
      const kept = await saveMinutes();
      if (ups.length || kept) await ctx.store.reload();
      draft = null; text = EMPTY();
      ui.closeDialog();
      ctx.toast((list.length ? list.length + " 件の項目に登録しました" : "") + (ups.length ? (list.length ? "。" : "") + "ファイル " + ups.length + " 件を保存しました" : ""));
    } catch (e) {
      ui.err("mn-err", "登録できませんでした：" + (e.message || "") + "。もう一度押すと、続きから登録します（二重にはなりません）");
      btn.disabled = false; btn.textContent = "チェックしたものを登録";
    } finally { busy = false; }
  }

  /* ---------- イベント ---------- */
  document.addEventListener("click", function (e) {
    const b = e.target.closest("[data-min]");
    if (!b) return;
    const a = b.dataset.min;
    if (a === "open") open();
    else if (a === "keep") keepMinutes(b);
    else if (a === "unpick") { keepPaste(); text[b.dataset.kind] = text[b.dataset.kind].filter(function (x) { return x.id !== b.dataset.id; }); const top = $("dlg-body").scrollTop; renderPaste(); $("dlg-body").scrollTop = top; }
    else if (a === "next") run(b);
    else if (a === "back") { if (window.confirm("議事録の画面に戻ります。確認画面で直した内容は消えます。よろしいですか？")) { draft = null; renderPaste(); } }
    else if (a === "save") save();
    else if (a === "task-del") {
      sync();
      const c = draft.cards.find(function (x) { return x.id === b.closest("[data-card]").dataset.card; });
      c.tasks.splice(Number(b.dataset.i), 1);
      renderReview(true);
    }
  });
  document.addEventListener("change", function (e) {
    if (!e.target.classList) return;
    if (e.target.classList.contains("mn-pickfile")) { onPick(e.target); return; }
    if (!draft) return;
    if (e.target.classList.contains("mn-target")) { sync(); renderReview(true); }
    else if (e.target.classList.contains("mn-fto") && e.target.value) e.target.closest("[data-file]").querySelector(".mn-fchk").checked = true;
  });
  // 途中で閉じても、直した内容を残す
  $("dlg").addEventListener("close", function () {
    if ($("mn-src")) keepPaste();
    else sync();
  });

  window.BoardMinutes = { init: init, open: open };
})();
