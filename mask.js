/*
 * mask.js — Gemini に送る前に、人の名前・社名・連絡先を記号に置き換え、答えが返ったら元に戻す。
 *   PSN01 … 人（メンバー・アカウント）／ ORG01 … 会社 ／ CNT01 … メール・電話・URL
 * 記号と元の言葉の対応は、このブラウザの中だけに置き、Gemini には送らない。
 * 登録のない名前や社名は自動では分からないので、「残っていそうなもの」として人に見せる。
 */
(function () {
  "use strict";
  const TOKEN = /(PSN|ORG|CNT)\s?(\d{2,4})(?!\d)/g;
  const HONOR = "さん|さま|様|氏|くん|君|ちゃん|殿|社長|部長|課長|係長|店長|主任|専務|常務|先生";
  // 名前や社名として登録されていても、ふつうの言葉なので伏せないもの
  const GENERIC = ["管理者", "担当", "担当者", "編集者", "閲覧者", "ゲスト", "スタッフ", "社員", "取引先", "クライアント", "業者", "テスト", "自社", "社内", "社外", "外部", "他社", "当社", "弊社", "未定", "なし", "未割当", "admin", "guest", "staff", "user", "test"];
  const nf = function (s) { return String(s == null ? "" : s).normalize("NFKC"); };
  const rx = function (s) { return s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&"); };
  const generic = function (s) { return GENERIC.indexOf(s.toLowerCase()) >= 0; };
  const HAN = /^[\p{Script=Han}々ヶ]+$/u;

  let reg = { n: { PSN: 0, ORG: 0, CNT: 0 }, codes: {}, keys: {} }, key = null; // 記号の台帳。同じ言葉には、いつも同じ記号を使う
  function load(project) {
    if (key === "board.mask." + project) return;
    key = "board.mask." + project;
    reg = { n: { PSN: 0, ORG: 0, CNT: 0 }, codes: {}, keys: {} };
    try { const s = JSON.parse(sessionStorage.getItem(key)); if (s && s.codes && s.keys && s.n) reg = s; } catch (e) { /* 新しく作る */ }
  }
  function persist() { try { sessionStorage.setItem(key, JSON.stringify(reg)); } catch (e) { /* 覚えられなくても動く */ } }
  function codeFor(kind, id, info) {
    const k = kind + ":" + id;
    if (!reg.keys[k]) { reg.n[kind] += 1; reg.keys[k] = kind + ("0" + reg.n[kind]).slice(-Math.max(2, String(reg.n[kind]).length)); reg.codes[reg.keys[k]] = info; }
    return reg.keys[k];
  }

  /** 名前から、文章に出てきそうな書き方を作る。{ s: 書き方, honor: 敬称が付くときだけ } */
  function forms(name) {
    const n = nf(name).replace(/\(.*?\)|\[.*?\]/g, " ").trim(), out = [];
    const add = function (s, honor) { if (s && !generic(s) && !out.some(function (o) { return o.s === s; })) out.push({ s: s, honor: !!honor }); };
    const part = n.split(/[\s・]+/).filter(Boolean);
    if (!part.length || generic(n)) return out;
    if (part.length > 1) { add(part.join(" ")); part.forEach(function (p) { add(p, p.length < 2 || (/^[a-z]+$/i.test(p) && p.length < 3)); }); return out; }
    add(n, n.length < 2);
    if (HAN.test(n) && n.length >= 3) { // 区切りのない漢字の名前：前から2文字以上を、名字の候補にする
      for (let i = Math.min(n.length - 1, 4); i >= 2; i--) add(n.slice(0, i));
      if (n.length === 3) add(n.slice(0, 1), true);
    }
    return out;
  }

  /** 伏せる言葉の一覧。people は [{ id, name, login }]、orgs・words は社名など、extra は人が足した名前 */
  function dictionary(src) {
    const by = {};
    const put = function (kind, form, id, label) {
      const k = form.s.toLowerCase();
      const e = by[k] = by[k] || { s: form.s, honor: form.honor, kind: kind, ids: [], label: form.s };
      if (!form.honor) e.honor = false;
      if (kind === "PSN" && e.kind === "PSN" && e.ids.indexOf(id) < 0) e.ids.push(id);
    };
    src.people.forEach(function (p) {
      forms(p.name).forEach(function (f) { put("PSN", f, p.id); });
      const lg = nf(p.login || "").trim();
      if (lg.length >= 3 && !generic(lg)) put("PSN", { s: lg }, p.id);
    });
    (src.extraPeople || []).forEach(function (w) { const s = nf(w).trim(); if (s) put("PSN", { s: s }, "x:" + s); });
    src.orgs.forEach(function (w) { const s = nf(w).trim(); if (s.length >= 2 && !generic(s)) { put("ORG", { s: s }); const bare = s.replace(/株式会社|有限会社|合同会社|\((?:株|有|同)\)/g, "").trim(); if (bare.length >= 2 && bare !== s) put("ORG", { s: bare }); } });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.s.length - a.s.length; });
  }

  /** 文章の中の名前・社名・連絡先を、記号に置き換える */
  function apply(text, dict) {
    let t = nf(text);
    const contact = function (m) { return codeFor("CNT", m, { kind: "CNT", label: m }); };
    t = t.replace(/https?:\/\/[^\s<>"「」、。)]+/g, contact)
      .replace(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g, contact)
      .replace(/(?<![\d\-])(?:\+81[\s\-]?|0)\d{1,4}[\s\-(]{0,2}\d{1,4}[\s\-)]{0,2}\d{3,4}(?![\d\-])/g, function (m) { const d = m.replace(/\D/g, "").length; return d >= 10 && d <= 12 ? contact(m) : m; });
    if (dict.length) {
      const idx = {};
      const alt = dict.map(function (e) {
        idx[e.s.toLowerCase().replace(/\s/g, "")] = e;
        // 日本語の名前は「佐藤　太郎」のように間が空いていても見つける
        let r = (/[^\x20-\x7e]/.test(e.s) ? Array.from(e.s.replace(/\s/g, "")) : e.s.split(/\s+/)).map(rx).join("\\s*");
        if (/^[A-Za-z0-9]/.test(e.s)) r = "(?<![A-Za-z0-9])" + r;
        if (/[A-Za-z0-9]$/.test(e.s)) r += "(?![A-Za-z0-9])";
        return e.honor ? "(?<!\\p{Script=Han})" + r + "(?=\\s?(?:" + HONOR + "|:))" : r;
      }).join("|");
      // すでに置き換えた記号の中は、触らない
      t = t.split(/((?:PSN|ORG|CNT)\d{2,4})/).map(function (seg, i) {
        return i % 2 ? seg : seg.replace(new RegExp(alt, "giu"), function (m) {
          const e = idx[m.toLowerCase().replace(/\s/g, "")];
          if (!e) return m;
          const id = e.kind === "PSN" ? e.ids.slice().sort().join("+") : e.s;
          return codeFor(e.kind, id, { kind: e.kind, label: m.replace(/\n/g, ""), ids: e.ids });
        });
      }).join("");
    }
    persist();
    return t;
  }

  /** 名前・社名が残っていそうな言葉を探す（置き換えたあとの文章に使う） */
  function suspects(text, ignore) {
    const out = {};
    const add = function (w, kind) {
      w = String(w || "").trim();
      if (!w || generic(w) || /(PSN|ORG|CNT)\d/.test(w) || /^\d+$/.test(w) || (ignore || []).indexOf(w) >= 0) return;
      out[w] = out[w] || kind;
    };
    const each = function (re, fn) { let m; re.lastIndex = 0; while ((m = re.exec(text))) { fn(m); if (m[0] === "") re.lastIndex += 1; } };
    const C = "株式会社|有限会社|合同会社|\\((?:株|有|同)\\)";
    each(new RegExp("(?:" + C + ")\\s?[\\p{Script=Han}ぁ-んァ-ヶーA-Za-z0-9&・]{1,15}?(?=[がのをにはへとでもや、。,()\\s「」\\/]|$)", "gmu"), function (m) { add(m[0], "ORG"); });
    each(new RegExp("[\\p{Script=Han}ァ-ヶーA-Za-z0-9&・]{1,15}(?:" + C + ")", "gu"), function (m) { add(m[0], "ORG"); });
    each(/[A-Za-z][A-Za-z0-9&.\- ]{0,30}(?:Inc|Co\., ?Ltd|Ltd|LLC|Corp)\b\.?/g, function (m) { add(m[0], "ORG"); });
    each(/[\p{Script=Han}ぁ-んァ-ヶーA-Za-z]{1,8}(?:商店|商事|工業|製作所|工務店|興業|物産|銀行|ホールディングス)/gu, function (m) { add(m[0].replace(/^.*[がのをにはへとでもや](?=.{3})/, ""), "ORG"); });
    each(/([\p{Script=Han}ァ-ヶーA-Za-z]{1,10})社(?![員内外長会名用製団交風])/gu, function (m) { if (!/(会|弊|当|御|貴|自|他|各|本|支|神|入|出|退|来|両|同|商|公|数|複数|協力|全)$/.test(m[1])) add(m[0], "ORG"); });
    each(new RegExp("([\\p{Script=Han}々ァ-ヶーA-Za-z]{1,10}|[ぁ-ん]{2,4})(" + HONOR + ")", "gu"), function (m) {
      if (m[2] === "様" && /^[々子式相]/.test(text.slice(m.index + m[0].length))) return;
      if (/^(皆|みな|お客|客|仕|同|模|多|異|有|各|左|神|王|業者|お|ご|担当|担当者|取引先|先方|奥|たく|関係者|来場者|出演者|参加者|諸|主|営業|制作|副|総務|会|代表|司会者|施工|警備|受付)$/.test(m[1]) || /(お客|仕|同|模|皆)$/.test(m[1])) return;
      add(m[1], "PSN");
    });
    const LABEL = /^(日時|日程|日付|場所|会場|議題|期限|納期|決定|決定事項|備考|件名|内容|次回|概要|目的|資料|宿題|予算|課題|報告|連絡|共有|確認|確認事項|結論|補足|注意|時間|案件|項目|作業|制作物|発注物|進行|運営|サイズ|数量|金額|状況|対応|議事録|出席|出席者|参加|参加者|欠席|欠席者|作成|作成者|記録|記録者|担当|担当者|司会)$/;
    each(/^[\s・\-*]*([\p{Script=Han}々ァ-ヶー]{1,6})\s?:/gmu, function (m) { if (!LABEL.test(m[1])) add(m[1], "PSN"); });
    each(/(?:出席者?|参加者?|欠席者?|作成者?|記録者?|担当者?|司会者?)\s*:\s*([^\n。]+)/g, function (m) {
      m[1].split(/[、,・\/\s]+/).forEach(function (w) { w = w.replace(/\(.*$|\).*$/g, "").replace(new RegExp("(" + HONOR + ")$"), ""); if (/^[\p{Script=Han}々ぁ-んァ-ヶーA-Za-z]{1,10}$/u.test(w)) add(w, "PSN"); });
    });
    return Object.keys(out).map(function (w) { return { word: w, kind: out[w] }; }).slice(0, 60);
  }

  /** 記号を、元の言葉に戻す */
  const restore = function (s) {
    return String(s).replace(/[Ａ-Ｚ]{3}\s?[０-９\d]{2,4}/g, nf).replace(TOKEN, function (m, k, n) { const c = reg.codes[k + n]; return c ? c.label : m; });
  };
  function deep(o, skip) {
    if (typeof o === "string") return restore(o);
    if (Array.isArray(o)) return o.map(function (x) { return deep(x, skip); });
    if (o && typeof o === "object") { const r = {}; Object.keys(o).forEach(function (k) { r[k] = skip.indexOf(k) >= 0 ? o[k] : deep(o[k], skip); }); return r; }
    return o;
  }
  /** 担当の欄の記号から、人を引く。記号でなければ null。 */
  function person(v) {
    const all = nf(v).match(TOKEN);
    if (!all) return null;
    const c = reg.codes[all[0].replace(/\s/g, "")];
    return { ids: c && c.kind === "PSN" && all.length === 1 ? c.ids : [], label: restore(v) };
  }
  /** 元に戻せない記号（台帳にないもの） */
  function unknown(o) {
    const s = nf(JSON.stringify(o)), out = [];
    (s.match(TOKEN) || []).forEach(function (t) { t = t.replace(/\s/g, ""); if (!reg.codes[t] && out.indexOf(t) < 0) out.push(t); });
    return out;
  }
  window.BoardMask = { load: load, dictionary: dictionary, apply: apply, suspects: suspects, restore: restore, deep: deep, person: person, unknown: unknown, forms: forms, label: function (c) { return reg.codes[c] ? reg.codes[c].label : ""; } };
})();
