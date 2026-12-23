/*
 * mask.js — Gemini に送る前に、人の名前・社名・連絡先を記号に置き換え、答えが返ったら元に戻す。
 *   PSN01 … 人（メンバー・アカウント）／ ORG01 … 会社 ／ CNT01 … メール・電話・URL
 * 記号と元の言葉の対応は、このブラウザの中だけに置き、Gemini には送らない。
 * 登録のない名前や社名は、書き方から見つけて伏せる（suspects）。迷うものは伏せる側に寄せる。答えが返れば元に戻る。
 */
(function () {
  "use strict";
  const TOKEN = /(PSN|ORG|CNT)\s?(\d{2,4})(?!\d)/g;
  const HONOR = "さん|さま|様|氏|くん|君|ちゃん|殿|社長|部長|課長|係長|店長|主任|専務|常務|先生";
  // 名前や社名として登録されていても、ふつうの言葉なので伏せないもの
  const GENERIC = ["管理者", "担当", "担当者", "編集者", "閲覧者", "ゲスト", "スタッフ", "社員", "取引先", "クライアント", "主催者", "主催者担当", "自社担当", "業者", "テスト", "自社", "社内", "社外", "外部", "他社", "当社", "弊社", "未定", "なし", "未割当", "admin", "guest", "staff", "user", "test"];
  // よくある名字。登録がなくても、文章に出てきたら伏せる（地名などに当たっても、答えが返れば元に戻る）
  const SURNAMES = "久保田|五十嵐|佐々木|佐久間|大久保|大和田|小笠原|小野寺|新井田|長谷川|三上|三好|三宅|三木|三浦|三谷|三輪|上原|上杉|上村|上田|上野|下田|中井|中尾|中山|中島|中嶋|中川|中村|中沢|中澤|中田|中西|中野|丸山|丹羽|久保|久米|久野|亀井|亀田|二宮|五味|井上|井出|井口|井手|井田|今井|今村|今泉|今野|仲村|伊東|伊藤|伊達|会田|佐々|佐伯|佐竹|佐藤|佐野|保坂|倉田|児玉|入江|八木|八田|内山|内田|内藤|冨田|前田|加納|加藤|勝又|勝田|北島|北川|北村|北野|千田|千葉|南雲|原口|原島|原田|及川|友田|古屋|古川|古田|古谷|古賀|吉井|吉原|吉岡|吉川|吉本|吉村|吉沢|吉澤|吉田|吉野|向井|和田|土井|土屋|土田|坂井|坂口|坂本|坂東|坂田|堀内|堀口|堀川|堀江|堀田|塚本|塚田|増田|夏目|大友|大城|大場|大塚|大山|大島|大川|大平|大木|大森|大橋|大沢|大澤|大田|大石|大竹|大西|大谷|大野|太田|奥山|奥村|奥田|奥野|宇野|安井|安倍|安川|安田|安藤|安達|安部|宮下|宮内|宮城|宮崎|宮川|宮本|宮沢|宮澤|宮田|宮﨑|富樫|富永|富田|寺島|寺本|寺田|小倉|小出|小原|小堀|小宮|小山|小島|小川|小松|小林|小柳|小池|小沢|小泉|小澤|小田|小菅|小西|小野|尾崎|尾形|山下|山中|山内|山口|山城|山岡|山岸|山崎|山川|山形|山本|山村|山根|山田|岡崎|岡本|岡村|岡田|岡部|岡野|岩井|岩佐|岩崎|岩本|岩瀬|岩田|岸本|岸田|島崎|島村|島田|島袋|嶋田|川上|川原|川口|川島|川崎|川本|川村|川瀬|川田|川端|川西|川野|工藤|市川|平井|平尾|平山|平川|平松|平田|平野|広瀬|広田|庄司|庄子|廣瀬|弓削|影山|後藤|徳永|志村|恩田|成田|戸田|手塚|折原|持田|文屋|斉木|斉藤|斎藤|新井|新川|新田|新藤|新谷|日野|日高|早坂|早川|星川|星野|春日|服部|望月|木下|木内|木本|木村|本多|本山|本村|本橋|本田|本間|杉原|杉山|杉本|杉村|杉浦|杉田|村上|村井|村山|村松|村瀬|村田|東山|松下|松井|松原|松尾|松岡|松本|松村|松浦|松田|柏木|柳沢|柳澤|柳田|柴田|栗原|根岸|根本|桐山|桑原|桜井|桜田|梅原|梅田|森下|森山|森川|森本|森田|植木|植村|植松|植田|楠本|榊原|榎本|樋口|横井|横山|横田|橋本|櫻井|武田|比嘉|水口|水島|水谷|水野|永井|永田|江口|江藤|池上|池内|池田|沢田|河原|河合|河村|河田|河野|沼田|泉谷|津村|津田|浅井|浅田|浅野|浜口|浜田|浦田|深沢|深澤|深谷|清水|清野|渡会|渡辺|渡邉|渡邊|渡部|滝口|滝沢|澤田|濱田|瀧澤|瀬戸|熊谷|片山|牧田|牧野|生田|田上|田中|田代|田原|田口|田島|田所|田村|田畑|田辺|田邊|町田|畑中|畠山|白井|白川|白石|皆川|益田|相川|相沢|相澤|相馬|真鍋|矢口|矢島|矢野|石井|石原|石塚|石山|石崎|石川|石橋|石渡|石田|石野|石黒|磯部|神山|神田|神谷|福井|福原|福岡|福島|福本|福永|福田|秋元|秋山|秋葉|稲垣|稲田|稲葉|竹下|竹中|竹内|竹本|竹村|竹田|笠原|篠原|篠崎|細川|細田|細谷|結城|老川|臼井|若松|若林|茂木|荒井|荒木|荻原|荻野|菅原|菅谷|菅野|菊地|菊池|萩原|落合|藤井|藤原|藤岡|藤川|藤本|藤村|藤沢|藤澤|藤田|藤野|西原|西尾|西山|西岡|西川|西本|西村|西沢|西田|西野|角田|谷口|谷川|谷本|赤坂|赤木|赤松|足立|辻井|辻本|近江|近藤|進藤|道下|遠山|遠藤|酒井|酒巻|重松|野上|野中|野口|野崎|野村|野沢|野田|金井|金城|金子|金沢|金澤|金田|鈴木|鈴村|鎌田|長尾|長岡|長沢|長田|長野|門脇|関口|関根|関谷|阪本|阿部|青山|青木|青柳|須藤|飯塚|飯島|飯田|飯野|香川|馬場|高井|高倉|高山|高岡|高島|高木|高松|高橋|高瀬|高田|高見|高野|髙木|髙橋|鳥居|鶴田|黒川|黒木|黒沢|黒澤|黒田|齊木|齊藤|齋藤";
  // 名前ではない言葉（見出しや、かっこの中・名字のすぐ後ろに来やすいもの）
  const WORK = "デザイン ポスター 共有事項 報告事項 検討事項 決定事項 確認事項 連絡事項 サイト チラシ テント バナー メール 主催者 事務局 作成者 出席者 出演者 制作物 午前中 参加者 司会者 担当者 控え室 未着手 来場者 欠席者 発注物 登壇者 記録者 議事録 責任者 関係者 駐車場 一同 不可 不要 中止 主催 予備 予定 予算 予約 交通 什器 今回 今日 今月 今週 仕様 代表 以上 以下 件名 休日 会場 会社 会議 作成 作業 依頼 保健 保険 修正 備品 備考 先方 先月 先週 入場 入稿 全体 全員 共催 共有 内容 再稿 写真 出席 出店 初稿 制作 削減 削除 前回 前日 動画 動線 午前 午後 協力 協賛 単価 印刷 原稿 参加 受付 台本 司会 各自 合計 同席 告知 商品 回収 回答 土日 報告 場所 変更 外注 大型 契約 完了 定例 宿泊 宿題 寸法 対応 導線 小型 届出 屋内 屋台 屋外 工程 平日 年内 年始 年末 広報 店舗 延期 弁当 弊社 当日 当社 役所 後援 後日 御社 必要 手配 打合 承認 担当 控室 掲載 提供 提出 提案 提灯 搬入 搬出 撤去 撮影 支払 救護 数量 文字 文言 新規 施工 既存 日付 日時 日程 明日 映像 昨日 時刻 時間 景品 晴天 更新 最終 月初 月末 有無 期限 未定 本日 本番 材質 来月 来週 校正 案件 案内 検討 業者 楽屋 概算 概要 機材 欠席 次回 決定 法被 注意 消防 清掃 準備 照明 物販 状況 申請 発注 発電 登録 目的 相談 看板 確認 社内 社外 祝日 税抜 税込 納品 納期 素材 終了 終演 結論 継続 締切 編集 翌日 舞台 色校 荒天 行政 表記 補足 製作 製造 見積 解散 記念 記録 設営 設置 許可 誘導 課題 調整 請求 警備 警察 議事 議題 販売 責任 費用 資料 購入 車両 返信 返却 追加 退場 送付 送信 連絡 進行 運営 運搬 配布 配置 配送 重要 金額 閉会 閉場 開会 開催 開場 開始 開演 集合 雨天 電源 電話 音響 項目 飲料 飲食 駐車 仮 可 有 未 案 済 無 要".split(" ");
  const work = function (w) { return WORK.some(function (k) { return k === w || (k.length > 1 && w.indexOf(k) >= 0); }) || /[日月火水木金土年時分秒回件個枚本台張名人円式種点箇所場物品費数額図表書側部課係用上下内外前後中]$/.test(w); };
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

  /** 名前から、文章に出てきそうな書き方を作る。{ s: 書き方, honor: 0 いつでも／1 漢字に挟まれていないとき／2 敬称が付くときだけ } */
  function forms(name) {
    const n = nf(name).replace(/\(.*?\)|\[.*?\]/g, " ").trim(), out = [];
    const add = function (s, honor) { if (s && !generic(s) && !out.some(function (o) { return o.s === s; })) out.push({ s: s, honor: honor || 0 }); };
    const part = n.split(/[\s・]+/).filter(Boolean);
    if (!part.length || generic(n)) return out;
    if (part.length > 1) { add(part.join(" ")); part.forEach(function (p) { add(p, p.length < 2 ? 1 : /^[a-z]+$/i.test(p) && p.length < 3 ? 2 : 0); }); return out; }
    add(n, n.length < 2 ? 1 : 0);
    if (HAN.test(n) && n.length >= 3) { // 区切りのない漢字の名前：前から2文字以上を、名字の候補にする
      for (let i = Math.min(n.length - 1, 4); i >= 2; i--) add(n.slice(0, i));
      if (n.length === 3) add(n.slice(0, 1), 2);
    } else if (HAN.test(n) && n.length === 2) add(n.slice(0, 1), 2);
    const mix = /^([\p{Script=Han}々ヶ]{2,4})[ぁ-んァ-ヶー]+$/u.exec(n); // 佐藤はるか
    if (mix) add(mix[1]);
    return out;
  }

  /** 伏せる言葉の一覧。people は [{ id, name, login }]、orgs・words は社名など、extra は人が足した名前 */
  function dictionary(src) {
    const by = {};
    const put = function (kind, form, id, label) {
      const k = form.s.toLowerCase();
      const e = by[k] = by[k] || { s: form.s, honor: form.honor, kind: kind, ids: [], label: form.s };
      e.honor = Math.min(e.honor || 0, form.honor || 0);
      if (kind === "PSN" && e.kind === "PSN" && e.ids.indexOf(id) < 0) e.ids.push(id);
    };
    src.people.forEach(function (p) {
      forms(p.name).forEach(function (f) { put("PSN", f, p.id); });
      const lg = nf(p.login || "").trim();
      if (lg.length >= 3 && !generic(lg)) put("PSN", { s: lg }, p.id);
    });
    (src.extraPeople || []).forEach(function (w) { const s = nf(w).trim(); if (s) put("PSN", { s: s, honor: s.length < 2 ? 1 : 0 }, "x:" + s); });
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
        if (!e.honor) return r;
        return "(?<!\\p{Script=Han})" + r + "(?:(?=\\s?(?:" + HONOR + "|:))" + (e.honor === 1 ? "|(?!\\p{Script=Han}))" : ")");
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

  /** 名前・社名が残っていそうな言葉を探す（置き換えたあとの文章に使う）。ignore は、項目名など伏せなくてよい言葉 */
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
    each(/[\p{Script=Han}ぁ-んァ-ヶーA-Za-z]{1,8}(?:商店|商事|工業|製作所|工務店|興業|物産|銀行|ホールディングス|プロダクション|エージェンシー|コーポレーション|カンパニー|事務所|印刷所|建設|運輸|警備保障|(?<!発)電機|出版|フーズ)/gu, function (m) { add(m[0].replace(/^.*[がのをにはへとでもや](?=.{3})/, ""), "ORG"); });
    each(/([\p{Script=Han}ァ-ヶーA-Za-z]{1,10})社(?![員内外長会名用製団交風])/gu, function (m) { if (!/(会|弊|当|御|貴|自|他|各|本|支|神|入|出|退|来|両|同|商|公|数|複数|協力|全)$/.test(m[1])) add(m[0], "ORG"); });
    each(new RegExp("([\\p{Script=Han}々ァ-ヶーA-Za-z]{1,10}|[ぁ-ん]{2,4})(" + HONOR + ")", "gu"), function (m) {
      if (m[2] === "様" && /^[々子式相]/.test(text.slice(m.index + m[0].length))) return;
      if (/^(皆|みな|お客|客|仕|同|模|多|異|有|各|左|神|王|業者|お|ご|担当|担当者|取引先|先方|奥|たく|関係者|来場者|出演者|参加者|諸|主|営業|制作|副|総務|会|代表|司会者|施工|警備|受付)$/.test(m[1]) || /(お客|仕|同|模|皆)$/.test(m[1])) return;
      add(m[1], "PSN");
    });
    // よくある名字。うしろに下の名前が続いていれば、いっしょに伏せる
    each(new RegExp("(" + SURNAMES + ")([ \\t]?\\p{Script=Han}{1,3}(?!\\p{Script=Han})|[ \\t][ぁ-ん]{2,4}(?![\\p{Script=Han}ぁ-んァ-ヶー]))?", "gu"), function (m) {
      const rest = (m[2] || "").trim();
      add(rest && !work(rest) && !new RegExp("^(?:" + HONOR + ")").test(rest) && (ignore || []).indexOf(rest) < 0 ? m[0] : m[1], "PSN");
    });
    // 記号にした名字のすぐ後ろに残った、下の名前
    each(/PSN\d{2,4}[ \t]?(\p{Script=Han}{2,3}|[健誠翔勇剛豪隆淳純優愛恵舞香彩蓮樹涼亮聡智稔茂豊])(?!\p{Script=Han})/gu, function (m) { if (!work(m[1]) && !new RegExp("^(?:" + HONOR + ")").test(m[1])) add(m[1], "PSN"); });
    // 「山本：」のような発言者、「（田所）」「→田所」「担当 田所」のような書き方
    each(/^[ \t・\-*●○■]*([\p{Script=Han}々]{1,5})[ \t]?:/gmu, function (m) { if (!work(m[1])) add(m[1], "PSN"); });
    each(/[(→⇒][ \t]*([\p{Script=Han}々]{2,4})[ \t]*(?=[)、,\/\n]|$)/gmu, function (m) { if (!work(m[1])) add(m[1], "PSN"); });
    each(/担当(?:者)?[ \t]*(?:[:はが]|[ \t])[ \t]*([\p{Script=Han}々]{1,4})(?!\p{Script=Han})/gu, function (m) { if (!work(m[1])) add(m[1], "PSN"); });
    // 「◯◯に発注」「◯◯から納品」のような、相手の会社
    each(/([\p{Script=Han}々ァ-ヶーA-Za-z0-9&・]{2,15})(?:に|へ|から|より|宛に?)(?=発注|外注|依頼|見積|請求|納品|問い合わせ|問合せ)/gu, function (m) { if (WORK.indexOf(m[1]) < 0 && !/[日月年時分週旬前後]$/.test(m[1])) add(m[1], "ORG"); });
    // 出席者の欄。名前が次の行から並ぶ書き方も見る
    let list = false;
    text.split("\n").forEach(function (line) {
      const h = /^[^\p{L}\p{N}]*(?:出席|参加|欠席|同席|作成|記録|司会|書記|メンバー)(?:者|メンバー)?(?:\(.*?\))?[^\p{L}\p{N}]*(.*)$/u.exec(line);
      let s = line;
      if (h && (h[1] === "" || /^[^:]*[:】\]]/.test(line) || /[ \t]/.test(line))) { s = h[1]; list = s === ""; }
      else if (!list) return;
      else if (!line.trim() || line.length > 60 || /。/.test(line)) { list = false; return; }
      else { const lb = /^[^\p{L}\p{N}]*([\p{L}\p{N}]+)[ \t]*:/u.exec(line); if (lb && work(lb[1]) && !/社|者/.test(lb[1])) { list = false; return; } }
      s.split(/[、,・\/\s:()\[\]【】●○■]+/).forEach(function (w) {
        w = w.replace(new RegExp("(" + HONOR + ")$"), "");
        if (/^[\p{Script=Han}々ぁ-んァ-ヶーA-Za-z]{1,12}$/u.test(w) && WORK.indexOf(w) < 0 && !/^(各位|ほか|他|以上|営業|総務|経理|オンライン|リモート)$/.test(w)) add(w, "PSN");
      });
    });
    return Object.keys(out).map(function (w) { return { word: w, kind: out[w] }; });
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
