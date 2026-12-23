/*
 * minutes.js — 議事録から作成。
 * 名前・社名・連絡先は、記号に置き換えてから渡す（mask.js）。画像・PDF は渡さない。
 * サーバーに Gemini のキーがあれば、議事録を自動で渡して確認画面に進む。なければ、指示文をコピーして手で貼り付ける。
 * どちらも、確認してから一括で登録する。
 * 選んだファイル（または URL の一覧）は、項目名と照らして当てこみ、登録のときにアップロードする。
 * 議事録そのもの（文章・画像など）も、ドライブに保存できる。
 * このページから Gemini や Google ドライブへ、直接は繋がない（サーバーを通す）。登録は、確認画面でチェックしたものだけ。
 */
(function () {
  "use strict";
  let ctx = null, ui = null;
  const EMPTY = function () { return { answer: "", files: "", src: "", srcId: null, srcSaved: "", srcFiles: [], newFiles: [], step: 1, accounts: null, people: [], orgs: [], ignore: [] }; };
  let text = EMPTY();                     // 貼り付けた内容と選んだファイル（登録が終わるまで残す）。srcFiles・newFiles は { id, file, saved }
  let draft = null;                       // 確認中の内容 { project, cards, files }
  let busy = false, project = null;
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
          ball: "いま対応する番の人の記号（はっきり書かれているときだけ。なければ null）",
          next: { text: "次にやること", due: "YYYY-MM-DD または null" },
          schedule: [{ label: "日程の名前", date: "YYYY-MM-DD", kind: "日程の種類" }],
          tasks: [{ title: "作業の内容", assignee: "PSN01 のような記号 または null", due: "YYYY-MM-DD または null" }],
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
    (text.accounts || []).forEach(function (u) { if (!linked[u.login] && !byName[norm(u.name)]) people.push({ id: "u:" + u.login, name: u.name, login: u.login }); });
    items().forEach(function (i) {
      Object.keys(i.fields || {}).forEach(function (k) { const v = String(i.fields[k]).trim(); if (/発注先|会社|業者|取引先|クライアント|仕入|施工|印刷所|社名|客先|先方/.test(k) && v.length >= 2 && v.length <= 30) orgs.push(v); });
    });
    return Mask.dictionary({ people: people, extraPeople: text.people, orgs: orgs.concat(ctx.BASE.meta.hide || [], text.orgs) });
  }
  const NOW_ITEMS = "# 登録済みの項目", NOW_MIN = "# 議事録";
  /** 送る文章。head は決まった指示、list と src は伏せたあとの項目名と議事録 */
  function outgoing() {
    const d = dict(), list = Mask.apply(itemList(), d), src = Mask.apply(text.src.trim(), d);
    return { head: prompt(), list: list, src: src, body: NOW_ITEMS + "\n" + list + "\n\n" + NOW_MIN + "\n" + src };
  }

  /* ---------- 貼り付けた内容を読む ---------- */
  /** Gemini の答えから JSON を取り出す。前後の説明や ``` があってもよい。 */
  function parseAnswer(src) {
    const s = src.replace(/[\u200b\ufeff]/g, "").replace(/\u00a0/g, " ");
    const starts = [s.indexOf("{"), s.indexOf("[")].filter(function (n) { return n >= 0; });
    if (!starts.length) throw new Error("答えの中に、登録用のデータが見つかりません。Gemini の答えをまるごと使うか、もう一度出してもらってください。");
    const from = Math.min.apply(null, starts), to = Math.max(s.lastIndexOf("}"), s.lastIndexOf("]"));
    const body = s.slice(from, to + 1);
    let o;
    try { o = JSON.parse(body); }
    catch (e) {
      try { o = JSON.parse(body.replace(/,(\s*[}\]])/g, "$1")); }
      catch (e2) { throw new Error("読み取れませんでした。答えが途中で切れていないか確認してください。切れているときは、Gemini に「JSON を最初から全部出して」と頼んでください。"); }
    }
    const list = Array.isArray(o) ? o : o && Array.isArray(o.items) ? o.items : null;
    if (!list) throw new Error("形式が違います。「指示文と議事録をコピー」でコピーした内容を Gemini に渡して、もう一度出してもらってください。");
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
    const area = areas.find(function (a) { return norm(a.name) === norm(x.area) || a.id === x.area; });
    if (!area && !target) warn.push(blank(x.area) ? "領域が決まっていません" : "領域「" + str(x.area, 40) + "」は、この案件にありません");
    const next = x.next && typeof x.next === "object" ? x.next : {};
    const kinds = {}; Object.keys(E.KINDS).forEach(function (k) { kinds[E.KINDS[k]] = k; kinds[k] = k; });
    const ms = [];
    (Array.isArray(x.schedule) ? x.schedule : []).slice(0, 50).forEach(function (m) {
      if (!m || typeof m !== "object") return;
      const label = str(m.label, 60).replace(/[,，\n]/g, " ") || str(m.kind, 20), d = date(m.date, "日程「" + label + "」");
      if (!label || !d) { if (label && blank(m.date)) warn.push("日程「" + label + "」は、日付がないので入れていません"); return; }
      let k = kinds[str(m.kind)];
      if (!k) { k = "due"; warn.push("日程「" + label + "」の種類が分からないので、「締切」にしました"); }
      ms.push(label + ", " + d + ", " + E.KINDS[k]);
    });
    const tasks = (Array.isArray(x.tasks) ? x.tasks : []).slice(0, 100).map(function (t) {
      const title = t && typeof t === "object" ? str(t.title, 200) : str(t, 200);
      if (!title) return null;
      return { id: ctx.store.newId("t"), title: title, assignee: person(t.assignee, "担当"), due: date(t.due, "「" + title.slice(0, 20) + "」") };
    }).filter(Boolean);
    const nextText = blank(next.text) ? "" : str(next.text, 300), nextDue = date(next.due, "次の期限");
    const ball = person(x.ball, "ボールの持ち主");
    (Array.isArray(x.unsure) ? x.unsure : blank(x.unsure) ? [] : [x.unsure]).slice(0, 10).forEach(function (u) { if (!blank(u)) warn.push(str(u, 200)); });
    return {
      id: ctx.store.newId("i"), on: !warn.length, warn: warn, target: target, name: name, area: area ? area.id : "",
      cat: blank(x.cat) ? "" : str(x.cat, 60), ball: ball, nextText: nextText, nextDue: nextDue, ms: ms.join("\n"), tasks: tasks,
      note: blank(x.note) ? "" : str(x.note, 2000), source: blank(x.source) ? "" : str(x.source, 400)
    };
  }

  /** 1行に1つ「名前 URL」（区切りはタブ・空白・カンマ・| のどれでも） */
  function parseFiles(src, cards) {
    const out = [], seen = {};
    src.split("\n").forEach(function (line) {
      const m = /https:\/\/[^\s,|"<>]+/.exec(line);
      if (!m || seen[m[0]]) return;
      seen[m[0]] = 1;
      const label = (line.slice(0, m.index) + " " + line.slice(m.index + m[0].length)).replace(/^[\s,|"]+|[\s,|"]+$/g, "").slice(0, 200);
      out.push({ label: label || "ファイル", url: m[0], to: label ? guessTarget(label, cards) : "" });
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

  /* ---------- 画面1：貼り付け ---------- */
  function open() {
    if (!ui.guard(false)) return;
    if (!ctx.BASE.meta.areas.length) { ctx.toast("先に「設定」で、使う領域を選んでください"); return; }
    if (draft && draft.project === ctx.store.state.project) { renderReview(); return; }
    if (project !== ctx.store.state.project) { draft = null; text = EMPTY(); project = ctx.store.state.project; }
    Mask.load(project);
    if (text.step === 2) renderSend(); else renderPaste();
  }
  const keepPaste = function () {
    if ($("mn-answer")) text.answer = $("mn-answer").value;
    if ($("mn-files")) text.files = $("mn-files").value;
    if ($("mn-src")) text.src = $("mn-src").value;
  };
  const picked = function (list, kind) {
    return list.map(function (x) {
      return '<span class="mn-pick">' + esc(x.file.name) + ' <span class="note">' + window.BoardFiles.sizeText(x.file.size) + (x.saved ? "・保存済み" : "") + '</span><button type="button" class="btn ghost small" data-min="unpick" data-kind="' + kind + '" data-id="' + esc(x.id) + '" aria-label="' + esc(x.file.name) + ' を外す">外す</button></span>';
    }).join("");
  };
  function renderPaste() {
    text.step = 1;
    ui.openDialog("議事録から作成",
      '<p class="note" style="margin:0">議事録を Gemini が整理して、確認画面に並べます。確認するまで、何も登録されません。</p>'
      + '<label class="field">議事録の文章<textarea id="mn-src" rows="7" placeholder="ここに議事録を貼り付け">' + esc(text.src) + "</textarea></label>"
      + '<label class="field">議事録のファイル（Word・文章のファイルは、上の欄に読み込みます）<input type="file" multiple class="mn-pickfile" data-kind="srcFiles"></label>'
      + '<div id="mn-srcFiles">' + picked(text.srcFiles, "srcFiles") + "</div>"
      + (text.srcFiles.length ? '<p class="note" style="margin:0">画像・PDF は保存だけします。中の名前を伏せられないので、Gemini には送りません。</p>' : "")
      + '<label class="field">項目に付ける画像・ファイル（なくてもよい。1つ 10MB まで）<input type="file" multiple class="mn-pickfile" data-kind="newFiles"></label>'
      + '<div id="mn-newFiles">' + picked(text.newFiles, "newFiles") + "</div>"
      + '<details' + (text.files ? " open" : "") + '><summary class="note">URL で付ける</summary><label class="field">1行に1つ「ファイル名 URL」<textarea id="mn-files" rows="4" spellcheck="false" placeholder="のれん_入稿データ.pdf https://drive.google.com/…">' + esc(text.files) + "</textarea></label></details>"
      + '<p class="note" style="margin:0">ファイル名に項目の名前が入っていると、付ける項目を自動で選びます。議事録とファイルは、登録するときに保存されます。</p>'
      + '<p class="err" id="mn-err" role="alert" hidden></p>'
      + '<div class="row"><button type="button" class="btn" data-min="next" id="mn-next">次へ（名前・社名を伏せる）</button><button type="button" class="btn ghost" data-min="keep">議事録だけ保存</button><button type="button" class="btn ghost" data-action="close-dialog">閉じる</button></div>'
      + '<div id="mn-saved">' + window.BoardFiles.minutesSection() + "</div>");
    window.BoardFiles.hydrate();
  }

  /* ---------- 画面1の次：名前・社名を伏せて、送る文章を確かめる ---------- */
  async function toSend(btn) {
    keepPaste();
    if (!text.src.trim()) {
      if (text.newFiles.length || text.files.trim()) { text.answer = ""; const bad = build(); if (bad) return ui.err("mn-err", bad); return renderReview(); } // ファイルを付けるだけ
      return ui.err("mn-err", text.srcFiles.length ? "画像・PDF は Gemini に送らないので、議事録の文章も貼り付けてください。保存だけなら「議事録だけ保存」を押してください" : "議事録の文章を貼り付けるか、ファイルを選んでください");
    }
    if (ctx.isAdmin() && !text.accounts) { // 「アクセス」に登録した人の名前も伏せる
      btn.disabled = true;
      try { text.accounts = await ctx.store.listUsers(); }
      catch (e) { btn.disabled = false; return ui.err("mn-err", "アカウントの一覧を読めませんでした：" + (e.message || "") + "。もう一度押してください"); }
      if (!btn.isConnected) return;
    }
    renderSend();
  }
  /** 伏せた文章を、記号と「残っていそうなもの」に色を付けて出す */
  function paint(t, sus) {
    const words = sus.map(function (x) { return x.word; }).sort(function (a, b) { return b.length - a.length; }).map(function (w) { return w.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&"); });
    const re = new RegExp("(?:PSN|ORG|CNT)\\d{2,4}" + (words.length ? "|" + words.join("|") : ""), "g");
    let out = "", at = 0;
    t.replace(re, function (m, i) {
      const tok = /^(PSN|ORG|CNT)\d{2,4}$/.test(m);
      out += esc(t.slice(at, i)) + (tok ? '<mark class="ok" title="元の言葉：' + esc(Mask.label(m)) + '">' + m + "</mark>" : '<mark class="ng">' + esc(m) + "</mark>");
      at = i + m.length; return m;
    });
    return out + esc(t.slice(at));
  }
  function renderSend(manualOpen) {
    text.step = 2;
    const auto = !!ctx.store.state.ai, o = outgoing(), sus = Mask.suspects(o.src + "\n" + o.list, text.ignore), top = $("mn-prev") ? $("dlg-body").scrollTop : 0;
    const rows = sus.map(function (x) {
      const b = function (act, label) { return '<button type="button" class="btn ghost small" data-min="' + act + '" data-word="' + esc(x.word) + '">' + label + "</button>"; };
      return '<div class="mn-sus"><b>' + esc(x.word) + "</b><span>" + b("hide-p", "人の名前") + b("hide-o", "社名") + b("skip", "問題ない") + "</span></div>";
    }).join("");
    const manual = '<div class="row"><button type="button" class="btn' + (auto ? " ghost" : "") + '" data-min="copy">指示文と議事録をコピー</button></div>'
      + '<p style="margin:0">コピーしたものを Gemini に貼り付けて送り、返ってきた答えをここに貼ります。</p>'
      + '<label class="field">Gemini の答えを貼り付ける<textarea id="mn-answer" rows="6" spellcheck="false" placeholder="Gemini の答えを、そのまま貼り付け">' + esc(text.answer) + "</textarea></label>"
      + '<p class="note" style="margin:0">答えは、まるごと貼るだけです。ファイルにしたり、GitHub にアップロードしたりする必要はありません。</p>'
      + '<div class="row"><button type="button" class="btn' + (auto ? " ghost" : "") + '" data-min="review">貼り付けた答えで確認画面へ</button></div>';
    ui.openDialog("送る前に確認",
      '<p style="margin:0">名前・社名・連絡先を記号に置き換えました。Gemini に送るのは、下の文章と、決まった指示文だけです。答えが返ったら、ボードが元の名前に戻します。</p>'
      + (rows ? '<div class="mn-warnbox"><b>名前や社名が残っていないか、見てください（' + sus.length + "件）</b>" + rows + '<button type="button" class="btn ghost small" data-min="skip-all">残りは全部、問題ない</button></div>' : "")
      + '<div class="mn-hide"><input id="mn-word" aria-label="ほかに伏せる言葉" placeholder="ほかに伏せる言葉（下の文章で選ぶと入ります）"><button type="button" class="btn ghost small" data-min="hide-p">人の名前</button><button type="button" class="btn ghost small" data-min="hide-o">社名</button></div>'
      + (ctx.isAdmin() ? '<p class="note" style="margin:0">社名として伏せた言葉は、この案件の「設定」に覚えて、次からも伏せます。</p>' : "")
      + '<h4>送る議事録</h4><div class="mn-prev" id="mn-prev">' + paint(o.src, sus) + "</div>"
      + '<h4>いっしょに送る、登録済みの項目名</h4><div class="mn-prev small">' + paint(o.list, sus) + "</div>"
      + '<label class="check"><input type="checkbox" id="mn-sure"> 名前と社名が残っていないことを確かめました</label>'
      + '<p class="err" id="mn-err" role="alert" hidden></p>'
      + (auto ? '<div class="row"><button type="button" class="btn" data-min="auto" id="mn-auto">Gemini に送って整理する</button><button type="button" class="btn ghost" data-min="edit">議事録に戻る</button><button type="button" class="btn ghost" data-action="close-dialog">閉じる</button></div>'
        + '<details id="mn-manual"' + (manualOpen ? " open" : "") + '><summary class="note">うまくいかないとき：自分で Gemini に貼り付ける</summary>' + manual + "</details>"
        : manual + '<div class="row"><button type="button" class="btn ghost" data-min="edit">議事録に戻る</button><button type="button" class="btn ghost" data-action="close-dialog">閉じる</button></div>'));
    $("dlg-body").scrollTop = top;
  }
  function hideWord(word, kind) {
    keepPaste();
    const w = String(word || $("mn-word").value).normalize("NFKC").trim();
    if (!w) return ui.err("mn-err", "伏せる言葉を入れてください");
    if (w.length > 60) return ui.err("mn-err", "伏せる言葉は、60文字までにしてください");
    const list = text[kind]; if (list.indexOf(w) < 0) list.push(w);
    renderSend();
  }
  /** 送ってよいかを確かめる。だめなら理由を出して false */
  function sure() {
    const o = outgoing();
    if (Mask.suspects(o.src + "\n" + o.list, text.ignore).length) { ui.err("mn-err", "名前や社名かもしれない言葉が残っています。上の一覧で、1つずつ選んでください"); return null; }
    if (!$("mn-sure").checked) { ui.err("mn-err", "文章を見て、「名前と社名が残っていないことを確かめました」にチェックを付けてください"); return null; }
    return o;
  }
  /** 社名として伏せた言葉を、案件の設定に覚える（管理者だけ） */
  function rememberOrgs() {
    if (!ctx.isAdmin()) return;
    const cur = ctx.BASE.meta.hide || [], add = text.orgs.filter(function (w) { return cur.indexOf(w) < 0; });
    if (!add.length) return;
    ctx.store.setConfig({ meta: Object.assign({}, ctx.BASE.meta, { hide: cur.concat(add).slice(-300) }), events: ctx.BASE.events, materials: ctx.BASE.materials }).catch(function () { /* 覚えられなくても、今回は伏せてある */ });
  }

  /* ---------- 自動：伏せた議事録を、サーバー経由で Gemini に渡す ---------- */
  async function autoRun() {
    if (busy) return ui.err("mn-err", "いま、前の議事録を整理しています。終わるまでお待ちください");
    keepPaste();
    const o = sure(), at = ctx.store.state.project;
    if (!o) return;
    const btn = $("mn-auto");
    busy = true; btn.disabled = true; btn.textContent = "Gemini が読んでいます…"; $("mn-err").hidden = true;
    const here = function () { return btn.isConnected && $("dlg").open; };
    let fail = "", leak = false;
    try {
      const answer = await ctx.store.askGemini(o.head, o.body);
      if (ctx.store.state.project !== at || project !== at) return;      // 待つ間に案件が切り替わった
      text.answer = answer;
      rememberOrgs();
      fail = build();
    } catch (e) {
      fail = e.message || "Gemini に渡せませんでした";
      if (e.words) { leak = true; e.words.forEach(function (w) { if (text.people.indexOf(w) < 0) text.people.push(w); }); }
    } finally { busy = false; }
    if (!here()) { ctx.toast(fail ? "議事録を整理できませんでした：" + fail : "議事録の整理が終わりました。「議事録から作成」を開いて確認してください"); return; }
    if (!fail) { renderReview(); return; }
    renderSend(!leak);
    ui.err("mn-err", fail.replace(/。$/, "") + (leak ? "" : "。下の「自分で Gemini に貼り付ける」でも進められます"));
    $("mn-err").scrollIntoView({ block: "center" });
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
  async function copyPrompt() {
    keepPaste();
    const o = sure();
    if (!o) return;
    const all = o.head + "\n" + o.body;
    let ok = false;
    try { await navigator.clipboard.writeText(all); ok = true; }
    catch (e) {
      const el = document.createElement("textarea");
      el.value = all; $("dlg-body").appendChild(el); el.select();
      try { ok = document.execCommand("copy"); } catch (e2) { /* 下で案内 */ }
      el.remove();
    }
    if (ok) rememberOrgs();
    ctx.toast(ok ? "コピーしました。Gemini に貼り付けてください" : "コピーできませんでした。ブラウザの設定で、コピーを許可してください");
  }
  /** 答えとファイルから、確認する内容を作る。問題があれば、その文を返す。 */
  function build() {
    let cards = [];
    try { if (text.answer.trim()) { const d = dict(); cards = parseAnswer(text.answer).map(function (x, i, a) { return toCard(x, i, a, d); }); } }
    catch (e) { return e.message; }
    const files = parseFiles(text.files, cards);
    if (text.files.trim() && files.length === text.newFiles.length) return "「URL で付ける」の欄に、https:// から始まる URL がありません";
    if (!cards.length && !files.length) return "登録できる内容がありませんでした";
    draft = { project: ctx.store.state.project, cards: cards, files: files };
    return "";
  }
  function toReview() {
    keepPaste();
    if (!text.answer.trim() && !text.files.trim() && !text.newFiles.length) return ui.err("mn-err", "Gemini の答えを貼り付けるか、項目に付けるファイルを選んでください");
    const bad = build();
    if (bad) return ui.err("mn-err", bad);
    renderReview();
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
      + '<label class="field">その期限<input class="mn-nd" type="date" value="' + esc(c.nextDue) + '"></label>'
      + '<label class="field">ボールの持ち主<select class="mn-ball">' + opt(people([["", ex ? "変えない" : "自動"]]), c.ball) + "</select></label></div>"
      + (ex && ex.next && ex.next.text ? '<p class="note" style="margin:0">いまの「次にやること」：' + esc(ex.next.text) + (ex.next.due ? "（" + esc(ex.next.due) + "）" : "") + "</p>" : "")
      + (taskRows ? '<div class="mn-tasks"><span class="mn-cap">タスク</span>' + taskRows + "</div>" : "")
      + (c.ms ? '<label class="field">日程（名前, 日付, 種類）<textarea class="mn-ms" rows="' + Math.min(6, c.ms.split("\n").length + 1) + '" spellcheck="false">' + esc(c.ms) + "</textarea></label>" : "")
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
      + group("既存の更新", cs.filter(function (c) { return !c.warn.length && c.target; }), "同じ名前のタスクと日程は上書きし、ほかは足します。工程の状態は変えません。")
      + (files ? '<h4 class="mn-h">ファイル（' + draft.files.length + '件）</h4><p class="note" style="margin:0">選んだ項目に付けます。ファイル名に項目の名前が入っていれば、自動で選んであります。</p>' + files : "")
      + '<p class="err" id="mn-err" role="alert" hidden></p>'
      + '<div class="row"><button type="button" class="btn" data-min="save" id="mn-save">チェックしたものを登録</button>'
      + '<button type="button" class="btn ghost" data-min="back">貼り付けに戻る</button>'
      + '<button type="button" class="btn ghost" data-action="close-dialog">閉じる</button></div>');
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
      get(".mn-nd", "nextDue"); get(".mn-ball", "ball"); get(".mn-ms", "ms"); get(".mn-note", "note");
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
  function merge(it, c, ms, isNew) {
    if (c.nextText || c.nextDue) it.next = { text: c.nextText || (it.next && it.next.text) || "", due: c.nextDue || (!c.nextText && it.next && it.next.due) || null };
    if (c.ball) it.ball = c.ball;
    it.tasks = it.tasks || [];
    c.tasks.forEach(function (t) {
      if (!t.title) return;
      const cur = it.tasks.find(function (e) { return e.id === t.id || norm(e.title) === norm(t.title); });
      if (cur) { if (t.assignee) cur.assignee = t.assignee; if (t.due) cur.due = t.due; }
      else it.tasks.push({ id: t.id, title: t.title, assignee: t.assignee || null, due: t.due || null, status: "todo" });
    });
    it.ms = it.ms || [];
    ms.forEach(function (m) {
      const cur = it.ms.find(function (e) { return norm(e[0]) === norm(m[0]); });
      if (cur) { cur[1] = m[1]; cur[2] = m[2]; } else it.ms.push(m);
    });
    it.ms.sort(function (a, b) { return a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0; });
    if (c.note && (it.note || "").indexOf(c.note) < 0) it.note = (it.note && !isNew ? it.note + "\n" : "") + c.note;
  }
  async function save() {
    if (busy || !ui.guard(false)) return;
    sync();
    if (draft.project !== ctx.store.state.project) return ui.err("mn-err", "案件が切り替わっています。元の案件に戻してから登録してください");
    const cards = draft.cards.filter(function (c) { return c.on; }), files = draft.files.filter(function (f) { return f.on; });
    if (!cards.length && !files.length) return ui.err("mn-err", "登録するものに、チェックを付けてください");
    const msOf = {};
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i], who = "「" + (c.name || "名前なし") + "」";
      if (!c.target && !c.name) return ui.err("mn-err", "名前が空の項目があります");
      if (!c.target && !c.area) return ui.err("mn-err", who + "の領域を選んでください");
      const r = ui.parseMs(c.ms);
      if (r.error) return ui.err("mn-err", who + "の" + r.error);
      msOf[c.id] = r.value;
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
        if (c.target) { merge(pick(c.target), c, msOf[c.id], false); return; }
        if (findItem(c.id)) { merge(pick(c.id), c, msOf[c.id], false); return; } // 前回の登録が途中まで届いていた
        const area = ctx.BASE.meta.areas.find(function (a) { return a.id === c.area; });
        if (!area) throw new Error("「" + c.name + "」の領域が、この案件にありません");
        no += 1;
        const it = { id: c.id, no: no, area: area.id, name: c.name, cat: c.cat, stages: area.stages.map(function () { return "todo"; }), tasks: [], ms: [], next: null };
        merge(it, c, msOf[c.id], true);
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
    else if (a === "copy") copyPrompt();
    else if (a === "keep") keepMinutes(b);
    else if (a === "unpick") { keepPaste(); text[b.dataset.kind] = text[b.dataset.kind].filter(function (x) { return x.id !== b.dataset.id; }); const top = $("dlg-body").scrollTop; renderPaste(); $("dlg-body").scrollTop = top; }
    else if (a === "next") toSend(b);
    else if (a === "edit") { keepPaste(); renderPaste(); }
    else if (a === "hide-p") hideWord(b.dataset.word, "people");
    else if (a === "hide-o") hideWord(b.dataset.word, "orgs");
    else if (a === "skip") { keepPaste(); text.ignore.push(b.dataset.word); renderSend(); }
    else if (a === "skip-all") { keepPaste(); document.querySelectorAll("#dlg-body [data-min=skip]").forEach(function (x) { text.ignore.push(x.dataset.word); }); renderSend(); }
    else if (a === "auto") autoRun();
    else if (a === "review") toReview();
    else if (a === "back") { if (window.confirm("貼り付けの画面に戻ります。確認画面で直した内容は消えます。よろしいですか？")) { draft = null; if (text.step === 2) renderSend(); else renderPaste(); } }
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
  // 送る文章の中で選んだ言葉を、「ほかに伏せる言葉」に入れる
  document.addEventListener("mouseup", function (e) {
    const box = e.target.closest && e.target.closest(".mn-prev"), w = box && String(window.getSelection()).trim();
    if (w && w.length <= 60 && w.indexOf("\n") < 0 && $("mn-word")) $("mn-word").value = w;
  });
  // 途中で閉じても、直した内容を残す
  $("dlg").addEventListener("close", function () {
    if ($("mn-src") || $("mn-answer")) keepPaste();
    else sync();
  });

  window.BoardMinutes = { init: init, open: open };
})();
