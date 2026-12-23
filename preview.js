/*
 * preview.js — ファイルの中身を、画面の中に出す。
 * 外部のサービスには送らず、すべてこのブラウザの中で処理する。
 * Word・Excel・CSV は、文字と表だけを取り出して作り直す（HTML としては読み込まないので、中のスクリプトは動かない）。
 *   show(box, { name, type, bytes }) … 出せたら { note, tab } を返す。出せない種類なら null。壊れていれば Error。
 */
(function () {
  "use strict";
  const IMAGES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
  const VIDEOS = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/mp4", webm: "video/webm" };
  const AUDIOS = { mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav" };
  const MAX_ROWS = 1000, MAX_CELLS = 30000, MAX_TEXT = 500000, MAX_UNZIP = 80 * 1048576;
  const ext = function (name) { return (/\.([a-z0-9]{1,5})$/i.exec(name) || ["", ""])[1].toLowerCase(); };
  const make = function (tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  /* ---------- 種類を見分ける ---------- */
  function kindOf(f) {
    const e = ext(f.name), b = f.bytes, head = String.fromCharCode.apply(null, b.subarray(0, 1024));
    if (/^\s*%PDF-/.test(head)) return "pdf";                 // Illustrator の .ai も、多くは PDF として読める
    if (IMAGES[e] || Object.values(IMAGES).indexOf(f.type) >= 0) return "image";
    if (VIDEOS[e]) return "video";
    if (AUDIOS[e]) return "audio";
    if (e === "docx") return "word";
    if (/^(xlsx|xlsm|xls)$/.test(e)) return "sheet";
    if (/^(csv|tsv)$/.test(e)) return "csv";
    if (/^(txt|md|log|json)$/.test(e) || f.type === "text/plain") return "text";
    return "";
  }

  /* ---------- 文章・CSV ---------- */
  function decode(b) {
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch (e) { return new TextDecoder("shift_jis").decode(b); }
  }
  function parseCsv(s, sep) {
    const rows = []; let row = [], cell = "", q = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else if (c === '"' && cell === "") q = true;
      else if (c === sep) { row.push(cell); cell = ""; }
      else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; if (rows.length > MAX_ROWS) return rows; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  /* ---------- 表 ---------- */
  const colName = function (n) { let s = ""; for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
  /** rows は文字の二次元配列、merges は [{ s: {r, c}, e: {r, c} }]。戻り値は、途中で切ったかどうか */
  function grid(box, rows, merges, more) {
    const cols = Math.min(100, rows.reduce(function (m, r) { return Math.max(m, r.length); }, 0));
    const n = Math.min(rows.length, MAX_ROWS, Math.max(20, Math.floor(MAX_CELLS / Math.max(1, cols))));
    const span = {}, skip = {};
    (merges || []).forEach(function (m) {
      if (m.s.r >= n || m.s.c >= cols) return;
      const er = Math.min(m.e.r, n - 1), ec = Math.min(m.e.c, cols - 1);
      span[m.s.r + ":" + m.s.c] = [er - m.s.r + 1, ec - m.s.c + 1];
      for (let r = m.s.r; r <= er; r++) for (let c = m.s.c; c <= ec; c++) if (r !== m.s.r || c !== m.s.c) skip[r + ":" + c] = 1;
    });
    const table = make("table", "pv-grid"), head = make("tr");
    head.appendChild(make("th"));
    for (let c = 0; c < cols; c++) head.appendChild(make("th", "", colName(c)));
    table.appendChild(make("thead")).appendChild(head);
    const body = table.appendChild(make("tbody"));
    for (let r = 0; r < n; r++) {
      const tr = make("tr"); tr.appendChild(make("th", "", String(r + 1)));
      for (let c = 0; c < cols; c++) {
        if (skip[r + ":" + c]) continue;
        const v = rows[r][c] == null ? "" : String(rows[r][c]), td = make("td", /^[-−¥￥]?[\d,]+(\.\d+)?[%円]?$/.test(v) ? "n" : "", v.slice(0, 2000)), s = span[r + ":" + c];
        if (s) { td.rowSpan = s[0]; td.colSpan = s[1]; }
        tr.appendChild(td);
      }
      body.appendChild(tr);
    }
    const wrap = make("div", "pv-scroll");
    if (rows.length) wrap.appendChild(table); else wrap.appendChild(make("p", "empty", "このシートは空です"));
    box.replaceChildren(wrap);
    if (more || rows.length > n) box.appendChild(make("p", "note", "長いので、はじめの " + n + " 行だけを出しています。全部見るには、ダウンロードしてください。"));
  }

  /* ---------- Excel：別の作業場（Worker）で読む。壊れたファイルで画面が固まらないように、時間を区切る ---------- */
  function readBook(bytes) {
    const lib = new URL("xlsx.core.min.js", location.href).href;
    const job = function (LIB, ROWS) {
      self.onmessage = function (e) {
        try {
          importScripts(LIB);
          const wb = XLSX.read(e.data, { type: "array", sheetRows: ROWS + 1, cellFormula: false, cellHTML: false, bookVBA: false });
          const info = (wb.Workbook && wb.Workbook.Sheets) || [];
          self.postMessage({ sheets: wb.SheetNames.map(function (name, i) {
            const ws = wb.Sheets[name] || {}, rows = [];
            if (info[i] && info[i].Hidden) return null;
            if (ws["!ref"]) {
              const g = XLSX.utils.decode_range(ws["!ref"]), C = Math.min(g.e.c, 99), R = Math.min(g.e.r, ROWS);
              for (let r = 0; r <= R; r++) { const l = []; for (let c = 0; c <= C; c++) { const x = ws[XLSX.utils.encode_cell({ r: r, c: c })]; l.push(x && x.v != null ? String(XLSX.utils.format_cell(x)) : ""); } rows.push(l); }
              while (rows.length && rows[rows.length - 1].every(function (v) { return !v; })) rows.pop();
            }
            return { name: String(name), rows: rows, merges: (ws["!merges"] || []).slice(0, 5000).map(function (m) { return { s: { r: m.s.r, c: m.s.c }, e: { r: m.e.r, c: m.e.c } }; }) };
          }).filter(Boolean) });
        } catch (x) { self.postMessage({ error: /password|encrypt/i.test(String(x && x.message)) ? "パスワードがかかっているので、中身を出せません" : "中身を読み取れませんでした" }); }
      };
    };
    const url = URL.createObjectURL(new Blob(["(" + job + ")(" + JSON.stringify(lib) + "," + MAX_ROWS + ")"], { type: "text/javascript" }));
    return new Promise(function (ok, ng) {
      const w = new Worker(url);
      const end = function (fn, v) { clearTimeout(t); w.terminate(); URL.revokeObjectURL(url); fn(v); };
      const t = setTimeout(function () { end(ng, new Error("大きすぎて、中身を出せませんでした")); }, 20000);
      w.onmessage = function (e) { if (e.data.error) end(ng, new Error(e.data.error)); else end(ok, e.data.sheets); };
      w.onerror = function () { end(ng, new Error("中身を読み取れませんでした")); };
      w.postMessage(bytes);
    });
  }
  async function sheet(box, f) {
    const sheets = await readBook(f.bytes);
    if (!sheets.length) throw new Error("表示できるシートがありません");
    const tabs = make("div", "pv-tabs"), area = make("div", "pv-sheet");
    const pick = function (i) {
      Array.from(tabs.children).forEach(function (b, k) { b.setAttribute("aria-pressed", String(k === i)); });
      grid(area, sheets[i].rows, sheets[i].merges);
    };
    sheets.forEach(function (s, i) { const b = make("button", "", s.name); b.type = "button"; b.onclick = function () { pick(i); }; tabs.appendChild(b); });
    if (sheets.length > 1) box.appendChild(tabs);
    box.appendChild(area);
    pick(0);
    return { note: "文字と表だけを出しています。色や図は、元のファイルで確かめてください。" };
  }

  /* ---------- Word ---------- */
  /** .docx は zip。中のファイルを、名前で取り出せるようにする */
  function unzip(b) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), at = {};
    let e = b.length - 22, used = 0;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error(b[0] === 0xd0 && b[1] === 0xcf ? "パスワードがかかっているので、中身を出せません" : "中身を読み取れませんでした");
    let p = v.getUint32(e + 16, true);
    for (let i = v.getUint16(e + 10, true); i > 0; i--) {
      const n = v.getUint16(p + 28, true);
      at[new TextDecoder().decode(b.subarray(p + 46, p + 46 + n))] = { how: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), pos: v.getUint32(p + 42, true) };
      p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return async function (name) {
      const x = Object.prototype.hasOwnProperty.call(at, name) ? at[name] : null;
      if (!x) return null;
      const from = x.pos + 30 + v.getUint16(x.pos + 26, true) + v.getUint16(x.pos + 28, true), raw = b.subarray(from, from + x.size);
      if (x.how === 0) return raw;
      const rd = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader(), parts = [];
      for (;;) { // 広げると極端に大きくなるファイルは、途中でやめる
        const c = await rd.read();
        if (c.done) break;
        used += c.value.length; parts.push(c.value);
        if (used > MAX_UNZIP) { rd.cancel(); throw new Error("大きすぎて、中身を出せませんでした"); }
      }
      return new Uint8Array(await new Blob(parts).arrayBuffer());
    };
  }
  async function word(box, f, keep) {
    const get = unzip(f.bytes);
    const xml = async function (name) { const b = await get(name); return b ? new DOMParser().parseFromString(new TextDecoder().decode(b), "application/xml") : null; };
    const doc = await xml("word/document.xml"), rels = {}, heads = {}, lists = {};
    const root = doc && doc.getElementsByTagName("w:body")[0];
    if (!root) throw new Error("中身を読み取れませんでした");
    const rx = await xml("word/_rels/document.xml.rels"), sx = await xml("word/styles.xml");
    if (rx) Array.from(rx.getElementsByTagName("Relationship")).forEach(function (r) { if (r.getAttribute("TargetMode") !== "External") rels[r.getAttribute("Id")] = r.getAttribute("Target"); });
    if (sx) Array.from(sx.getElementsByTagName("w:style")).forEach(function (s) {
      const n = s.getElementsByTagName("w:name")[0], m = /^(?:heading (\d)|(title))$/i.exec(n ? n.getAttribute("w:val") : "");
      if (s.getElementsByTagName("w:numPr")[0]) lists[s.getAttribute("w:styleId")] = 1;
      if (m) heads[s.getAttribute("w:styleId")] = m[2] ? 1 : Math.min(6, Number(m[1]) + 1);
    });
    const kid = function (n, tag) { return n ? Array.from(n.children).find(function (c) { return c.tagName === tag; }) : null; };
    const val = function (n, tag) { const k = kid(n, tag); return k ? k.getAttribute("w:val") || "" : null; };
    const on = function (n, tag) { const v = val(n, tag); return v !== null && !/^(0|false|none)$/.test(v); };
    const pics = [];

    /** 文字・画像などを out に足す。枠の中の文章（テキストボックス）は boxes に分ける */
    function inline(n, out, boxes, style) {
      Array.from(n.children).forEach(function (c) {
        const t = c.tagName;
        if (t === "w:r") {
          const pr = kid(c, "w:rPr");
          if (on(pr, "w:vanish")) return;
          const s = make("span"), color = val(pr, "w:color");
          if (on(pr, "w:b")) s.style.fontWeight = "700";
          if (on(pr, "w:i")) s.style.fontStyle = "italic";
          s.style.textDecoration = [on(pr, "w:u") ? "underline" : "", on(pr, "w:strike") ? "line-through" : ""].join(" ").trim();
          if (/^[0-9a-f]{6}$/i.test(color || "") && !/^(0{6}|f{6})$/i.test(color)) s.style.color = "#" + color;
          inline(c, s, boxes, true);
          if (s.childNodes.length) out.appendChild(s);
        } else if (t === "w:t") out.appendChild(document.createTextNode(c.textContent));
        else if (t === "w:tab") out.appendChild(document.createTextNode("\t"));
        else if (t === "w:br" || t === "w:cr") out.appendChild(make("br"));
        else if (t === "w:txbxContent") { const b = make("div", "pv-box"); blocks(c, b); boxes.push(b); }
        else if (t === "a:blip" || t === "v:imagedata") {
          const target = rels[c.getAttribute("r:embed") || c.getAttribute("r:id")];
          if (target) { const i = make("img"); i.alt = "画像"; pics.push([i, target]); out.appendChild(i); }
        } else if (!/^(w:rPr|w:pPr|w:del|w:moveFrom|mc:Fallback|w:instrText|w:delText)$/.test(t)) inline(c, out, boxes, style);
      });
    }
    function blocks(n, out) {
      Array.from(n.children).forEach(function (c) {
        if (c.tagName === "w:p") {
          const pr = kid(c, "w:pPr"), h = heads[val(pr, "w:pStyle")], num = kid(pr, "w:numPr"), p = make(h ? "h" + h : "p"), boxes = [];
          if (num ? val(num, "w:numId") !== "0" : lists[val(pr, "w:pStyle")] && !h) { p.className = "pv-li"; p.style.marginLeft = (Number((num && val(num, "w:ilvl")) || 0) + 1) * 1.4 + "em"; }
          const jc = val(pr, "w:jc");
          if (/^(center|right|end)$/.test(jc || "")) p.style.textAlign = jc === "center" ? "center" : "right";
          inline(c, p, boxes);
          if (!p.childNodes.length) p.appendChild(make("br"));
          out.appendChild(p);
          boxes.forEach(function (b) { out.appendChild(b); });
        } else if (c.tagName === "w:tbl") {
          const table = make("table", "pv-tbl"), body = table.appendChild(make("tbody"));
          (function rowsIn(x) {
            Array.from(x.children).forEach(function (r) {
              if (r.tagName === "w:sdt" || r.tagName === "w:sdtContent") return rowsIn(r);
              if (r.tagName !== "w:tr") return;
              const tr = body.appendChild(make("tr"));
              (function cellsIn(y) {
                Array.from(y.children).forEach(function (d) {
                  if (d.tagName === "w:sdt" || d.tagName === "w:sdtContent") return cellsIn(d);
                  if (d.tagName !== "w:tc") return;
                  const td = tr.appendChild(make("td")), span = Number(val(kid(d, "w:tcPr"), "w:gridSpan"));
                  if (span > 1 && span < 100) td.colSpan = span;
                  blocks(d, td);
                });
              })(r);
            });
          })(c);
          const w = make("div", "pv-wide"); w.appendChild(table); out.appendChild(w);
        } else if (!/^(w:sectPr|w:tcPr|w:del|w:moveFrom|mc:Fallback)$/.test(c.tagName)) blocks(c, out);
      });
    }
    const page = make("div", "pv-page");
    blocks(root, page);
    for (const x of pics.slice(0, 100)) {
      const type = IMAGES[ext(x[1])], b = type && await get(x[1].charAt(0) === "/" ? x[1].slice(1) : "word/" + x[1]);
      if (b) x[0].src = keep(new Blob([b], { type: type })); else x[0].replaceWith(make("span", "note", "［この画像は出せません］"));
    }
    box.appendChild(page);
    return { note: "文章・表・画像を読みやすく並べ直しています。改ページや細かい配置は、元のファイルと違います。" };
  }

  /* ---------- 入口 ---------- */
  /** keep(blob) は、閉じるときに片付ける URL を作る関数 */
  async function show(box, f, keep) {
    const kind = kindOf(f), e = ext(f.name);
    box.className = "pv pv-k-" + (kind || "none");
    box.replaceChildren();
    if (kind === "pdf") {
      const url = keep(new Blob([f.bytes], { type: "application/pdf" }));
      if (navigator.pdfViewerEnabled === false) box.appendChild(make("p", "pv-msg", "このブラウザでは、画面の中に PDF を出せません。「別のタブで開く」か「ダウンロード」を押してください。"));
      else { const i = make("iframe"); i.title = f.name; i.src = url; box.appendChild(i); }
      return { tab: url };
    }
    if (kind === "image" || kind === "video" || kind === "audio") {
      const n = make(kind === "image" ? "img" : kind), type = (kind === "image" ? IMAGES : kind === "video" ? VIDEOS : AUDIOS)[e] || f.type;
      if (kind === "image") n.alt = f.name; else n.controls = true;
      n.onerror = function () { box.replaceChildren(make("p", "pv-msg", "このブラウザでは表示できませんでした。ダウンロードして開いてください。")); };
      n.src = keep(new Blob([f.bytes], { type: type }));
      box.appendChild(n);
      return {};
    }
    if (kind === "word") return word(box, f, keep);
    if (kind === "sheet") return sheet(box, f);
    if (kind === "csv") {
      const rows = parseCsv(decode(f.bytes).replace(/^\ufeff/, ""), e === "tsv" ? "\t" : ",");
      grid(box, rows.slice(0, MAX_ROWS), null, rows.length > MAX_ROWS);
      return {};
    }
    if (kind === "text") {
      const t = decode(f.bytes);
      box.appendChild(make("pre", "", t.slice(0, MAX_TEXT)));
      return { note: t.length > MAX_TEXT ? "長いので、途中までを出しています。" : "" };
    }
    return null;
  }
  window.BoardPreview = { show: show };
})();
