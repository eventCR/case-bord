/*
 * template.js — 案件のひな形。新しい案件を作るときに、項目・タスク・日程・備品・当日の表を入れる。
 * このファイルは公開される。人名・社名・連絡先・金額は書かない（「自社」「主催者」「登壇者」のような役割名だけを使う）。
 *
 * 日数は、すべて「本番の何日前か」。本番のあとの日は、マイナスで書く（-3 ＝ 本番の3日後）。
 * 土日・祝日に当たる日は、その前の平日にずらす。
 */
(function () {
  "use strict";

  /* ==================== 設定（ここの数字と言葉を直せば変わる） ==================== */
  /** 最初に入れておくメンバー。作ったあと「メンバー・役職」で、実際の人に直す */
  const PEOPLE = {
    own: { name: "自社担当", title: "ディレクター", org: "自社", perm: "editor", color: "#2f7f79" },
    host: { name: "主催者", title: "確認・承認", org: "外部", perm: "guest", color: "#c0527a", client: true }
  };

  /**
   * 項目。
   *   rounds … 提出とお戻しをくり返すもの。from＝初稿が何日前か、back＝お戻しの回数、fix＝FIX が何日前か
   *   ms     … 日程 [名前, 種類, 何日前]　　種類は core-engine.js の KINDS
   *   tasks  … タスク [内容, 担当（own / host）, 何日前]
   *   sheet  … この項目の中身になる表（gear＝備品リスト、prog＝プログラム、cast＝登壇者、day＝香盤表、staff＝スタッフ）
   *   nogear … 制作物だが、備品リストには出さない
   */
  const ITEMS = [
    // 進行
    { area: "shinko", cat: "全体", name: "全体スケジュールの共有", tasks: [["全体スケジュールを共有", "own", 32]] },
    { area: "shinko", cat: "台本", name: "進行台本", prio: "high", rounds: { from: 28, back: 3, fix: 4 } },
    { area: "shinko", cat: "台本", name: "プログラム（進行表）", sheet: "prog", tasks: [["プログラムの順番と時間を決める", "own", 25]] },
    { area: "shinko", cat: "出演", name: "MC（司会）の手配", tasks: [["候補を出す", "own", 27], ["決定する", "own", 20]] },
    { area: "shinko", cat: "出演", name: "登壇者の情報・投影資料", sheet: "cast", ms: [["資料の回収", "due", 4]], tasks: [["登壇者に資料の提出を頼む", "host", 6], ["資料を回収する", "host", 4]] },
    { area: "shinko", cat: "音響", name: "BGM", ms: [["提出", "show", 8], ["FIX", "due", 4]], tasks: [["BGM を提出", "own", 8], ["BGM を確認・決定", "host", 4]] },
    // 運営
    { area: "unei", cat: "マニュアル", name: "運営マニュアル", rounds: { from: 25, back: 2, fix: 4 } },
    { area: "unei", cat: "当日", name: "当日香盤表（全体・スタッフ）", sheet: "day", tasks: [["当日香盤表を作る", "own", 18], ["スタッフ香盤表を作る", "own", 18]] },
    { area: "unei", cat: "当日", name: "当日スタッフの手配", sheet: "staff", tasks: [["必要な人数と役割を決める", "own", 18], ["スタッフを確定する", "own", 14]] },
    { area: "unei", cat: "備品", name: "機材リスト", sheet: "gear", tasks: [["機材リストを作る", "own", 13]] },
    { area: "unei", cat: "備品", name: "備品リスト", sheet: "gear", tasks: [["備品リストを確認して、数を決める", "own", 8]] },
    { area: "unei", cat: "配信", name: "オンライン配信", ms: [["配信アカウントの共有", "due", 18], ["配信 URL の作成", "due", 15], ["アーカイブの共有", "deliver", -3]], tasks: [["配信アカウントを共有する", "host", 18], ["配信 URL を作る", "own", 15], ["アーカイブを共有する", "own", -3]] },
    // 制作物
    { area: "seisaku", cat: "登壇者", name: "名前垂れ", fields: { "使用箇所": "ステージ", "部数": "4" }, ms: [["作成", "work", 25]], tasks: [["名前と肩書きを確認して作る", "own", 25]] },
    { area: "seisaku", cat: "登壇者", name: "登壇者用 席札", fields: { "使用箇所": "講演会場内" }, ms: [["作成", "work", 25]], tasks: [["名前を確認して作る", "own", 25]] },
    { area: "seisaku", cat: "登壇者", name: "L字プレート（控室用の名札）", fields: { "使用箇所": "控室", "部数": "11" }, ms: [["作成", "work", 25]], tasks: [["名前を確認して作る", "own", 25]] },
    { area: "seisaku", cat: "映像", name: "テロップ", nogear: true, rounds: { from: 25, back: 2, fix: 4 } },
    { area: "seisaku", cat: "サイン", name: "ステージパネル", fields: { "使用箇所": "ステージ", "形式": "ai" }, ms: [["色校入稿", "submit", 21], ["最終入稿", "submit", 14]], tasks: [["作るかどうかと、サイズを決める", "host", 28], ["最終入稿する", "own", 14]] },
    // 発注物
    { area: "hacchu", cat: "機材", name: "レンタル機材（インカム・モニターなど）", ret: true, ms: [["発注", "order", 14]], tasks: [["見積を取って発注する", "own", 14]] },
    { area: "hacchu", cat: "車両", name: "搬入車両のレンタル", ret: true, ms: [["発注", "order", 14]], tasks: [["車両を予約する", "own", 14]] },
    { area: "hacchu", cat: "飲食", name: "お弁当・飲み物・茶菓子", ms: [["発注", "order", 7], ["納品", "deliver", 0]], tasks: [["数を決めて発注する", "own", 7]] },
    // 会場
    { area: "kaijo", cat: "打ち合わせ", name: "会場との進行打ち合わせ", tasks: [["会場と日程を決めて、打ち合わせる", "own", 14]] },
    { area: "kaijo", cat: "備品", name: "会場備品の確認", sheet: "gear", tasks: [["借りられる物と数を、会場に確認する", "own", 14]] }
  ];

  /** 備品。名前垂れとL字プレートは、上の制作物から自動で入る。「名前|内容|数|単位|手配」。数の * は、参加人数が入る */
  const GEAR = {
    "受付": ["受付台（机）||6|式|会場備品", "「PRESS」パス||10|個|自社", "「STAFF」パス||30|個|自社", "名刺受け||3|個|自社", "芳名帳||3|冊|自社", "記帳ペン||3|個|自社", "名刺ボックス||3|個|自社", "受付誘導パネル||2|式|自社",
      "登壇者の配布資料|登壇者ごとに人数分|*|式|主催者", "主催者のパンフレット||*|式|主催者", "主催者の冊子||*|式|主催者", "会場アンケート||*|式|主催者", "配布用 A4封筒||*|式|主催者", "ゴルフペン||*|本|自社"],
    "運営": ["演台||1|個|会場備品", "パーテーション||1|個|会場備品", "司会台||1|個|会場備品", "カメラ台||4|個|会場備品", "OP卓用テーブル||4|台|会場備品", "OP卓用いす||8|台|会場備品", "インカム（シーバー）|イヤホンマイク含め|13|台|自社", "クリアカム（進行チーム用）|ステージ進行テーブル|6|台|自社", "クリアカム（カメラチーム用）|配信担当とカメラマン|1|台|自社", "クリッカー||2|個|自社", "返しモニター 50インチ||2|台|自社", "返しモニター 24インチ||1|台|自社", "音響機材一式|スピーカー・マイク・アンプ|1|式|会場備品", "照明機材一式||1|式|会場備品", "映像機材一式|スクリーン・プロジェクター|1|式|自社", "ステージ用スライドショー||1|式|自社", "スライドショー用PC||1|式|自社", "開場BGM||1|式|自社", "ゲスト登壇BGM||1|式|自社", "ゲスト降壇BGM||1|式|自社", "客入れBGM||1|式|自社", "黒幕||1|式|自社", "ムービー・スチール用 腕章||2|式|主催者",
      "ネームパネル①|「受付」|2|式|自社", "ネームパネル②|「○○ 様　控室」|1|式|自社", "ネームパネル③|「主催　控室」|1|式|自社", "ネームパネル④|「スタッフ　控室」|2|式|自社", "ネームパネル⑤|「関係者専用」|5|式|自社", "背張り ゲスト|ゲスト|6|式|自社", "背張り メディア|メディア|4|式|自社", "消毒液||3|式|自社", "試食用商品|あるときだけ||式|主催者", "テーブルクロス||2|式|主催者", "ティッシュ／ウェットティッシュ||1|式|自社", "ゴミ袋||1|式|自社", "スケッチブックとペン|当日指示だし用|1|式|自社", "養生テープ||5|個|自社", "ストップウォッチ||2|個|自社", "机（会場備品予備）||2|式|会場備品", "椅子（会場備品予備）||5|式|会場備品", "机（進行テーブル用）||2|式|会場備品", "椅子（進行テーブル用）||3|式|会場備品", "延長コード||4|式|自社", "登壇者 顔写真一覧||1|式|自社", "座席設置 メディア席の目印||50|式|自社"],
    "小会議室": ["進行台本||10|部|自社", "運営マニュアル||10|部|自社", "テーブル||1|式|会場備品", "椅子||1|式|会場備品", "シングルハンガー／ハンガーラック||1|式|会場備品", "ハンガー（予備）||1|式|自社", "ゴミ袋||1|式|自社", "卓上鏡||1|式|自社", "ティッシュ／ウェットティッシュ||1|式|自社", "消毒液||1|式|自社", "軽食||1|式|会場備品", "コーヒーボトル||1|式|会場備品", "お茶・水||1|式|会場備品", "お弁当||5|式|会場備品"],
    "大会議室": ["進行台本||20|部|自社", "運営マニュアル||20|部|自社", "テーブル||4|式|会場備品", "椅子||10|式|会場備品", "ゴミ袋||1|式|自社", "シングルハンガー／ハンガーラック||1|式|会場備品", "ティッシュ／ウェットティッシュ||1|式|自社", "茶菓子||1|式|自社", "お茶・水||1|式|自社", "お弁当||22|式|自社", "メモ||1|式|自社", "ボールペン||1|式|自社"],
    "そのほか": ["運営マニュアル（予備）||15|式|自社", "進行台本（予備）||15|式|自社", "司会台||1|式|会場備品", "白布||1|式|自社", "姿見|ステージ袖用|1|式|自社", "計時回線||1|式|会場備品 or 自社", "クローク札||1|式|会場備品", "白手袋||1|式|自社", "案内サイン（誘導・受付など）||1|式|自社", "ステージ||1|式|会場備品", "パーテーション||1|式|会場備品", "傘立て||1|式|会場備品", "自社の配布冊子||1|式|自社"],
    "毎回持ってくるもの": ["スチームアイロン||1|式|自社", "黒幕||1|式|自社", "白布||1|式|自社", "養生等テープ類|ベルクロ・両面テープ・結束バンド|1|式|自社", "筆記用具|ハサミ・カッター|1|式|自社", "自社の配布冊子||1|式|自社", "メジャー||1|式|自社", "ストロー||1|式|自社", "スケッチブック||1|式|自社"]
  };

  /** 当日の時刻は、本番 13:00〜16:00 のときで書く。案件の開始・終了の時刻に合わせて、前後にずれる */
  const BASE_TIME = { start: "13:00", end: "16:00" };
  /** プログラム [分, 内容, 詳細, 出演]。1行目が開始時刻から始まり、次の行はその続きになる */
  const PROGRAM = [[10, "挨拶", "", "主催者"], [60, "基調講演", "", "登壇者"], [100, "パネルディスカッション", "", "登壇者"], [10, "閉会", "", "MC"]];
  /** 登壇者 [アジェンダ, 人数] */
  const CAST = [["挨拶", 1], ["基調講演", 1], ["パネルディスカッション", 4]];
  /** 当日香盤表の列と予定 [列の番号, 開始, 終了, 内容] */
  const DAY = {
    cols: ["全体", "ご登壇者", "主催者", "主催者事務局", "MC", "進行", "運営（自社）", "運営スタッフ"],
    ents: [[0, "9:15", "10:30", "搬入・設営"], [0, "10:30", "12:30", "テクリハ・進行リハ"], [0, "12:30", "13:00", "受付"], [0, "13:00", "16:00", "本番"], [0, "16:00", "17:00", "懇親会"],
      [5, "9:15", "10:30", "搬入・設営"], [5, "10:30", "12:30", "テクリハ・進行リハ"], [5, "12:30", "13:00", "最終調整"], [5, "13:00", "16:00", "本番"], [5, "16:00", "17:00", "撤収"]]
  };
  /** スタッフ香盤表。[役割, 前日の予定, [開始, 内容] …]。終わりは、次の予定が始まる時刻。内容が空なら、そこで途切れる */
  const REHEARSAL = ["10:30", "テクリハ・進行リハーサル"], LAST = ["12:30", "最終調整"], SHOW = ["13:00", "本番"], CLEAN = [["16:00", "片づけ"], ["17:00", "完全退館"], ["17:30", ""]], GOHOME = [["16:00", "終了"], ["16:30", ""]];
  const TOWARE = [["16:00", "片づけ"], ["17:00", "完全退館"], ["17:30", "倉庫へ移動・片付け"], ["18:00", ""]], IN = [["9:00", "会場へ搬入・設営"], ["9:15", "搬入"]];
  const SHIFT = [
    ["全体", "", ["9:00", "会場着"], ["9:15", "搬入"], REHEARSAL, ["12:30", "受付"], SHOW, ["16:00", "懇親会"], ["17:00", "完全退館"], ["17:30", ""]],
    ["MC", "", ["9:30", "会場入り"], ["10:00", "ブリーフィング"], REHEARSAL, LAST, SHOW].concat(GOHOME),
    ["運営統括", ""].concat(IN, [["9:30", "返しモニター設置"], ["9:45", "ステージ準備"], ["10:00", "ブリーフィング"], REHEARSAL, LAST, SHOW], CLEAN),
    ["進行AD", "", ["9:30", "会場入り"], ["9:45", "ステージ準備"], ["10:00", "ブリーフィング"], REHEARSAL, LAST, SHOW].concat(GOHOME),
    ["控室・運営備品", "", ["9:00", "控室準備・運営備品準備"], ["9:15", "搬入"], ["9:30", "返しモニター設置"], ["9:45", "ステージ準備"], ["10:00", "ブリーフィング"], REHEARSAL, ["11:30", "リハ"], ["11:45", "誘導スタッフのオリエン"], ["12:00", "リハ"], LAST, SHOW].concat(TOWARE),
    ["資料管理・BGM", "車両の引き取り・機材積み込み"].concat(IN, [["9:30", "会場SW卓回り設営"], ["10:15", "通信確認"], REHEARSAL, LAST, SHOW], TOWARE),
    ["会場SW", ""].concat(IN, [["9:30", "会場SW卓回り設営"], ["10:15", "通信確認"], REHEARSAL, LAST, SHOW], TOWARE),
    ["配信SW", ""].concat(IN, [["9:30", "配信SW卓回り設営"], ["10:00", "配信の連携確認"], ["10:15", "通信確認"], REHEARSAL, LAST, SHOW], CLEAN),
    ["配信機材", "機材積み込み"].concat(IN, [["9:30", "配信SW卓回り設営"], ["10:00", "配信の連携確認"], ["10:15", "通信・リハ配信確認"], REHEARSAL, LAST, SHOW, ["16:00", "片づけ"], ["17:00", "完全退館"], ["17:30", "アーカイブ用取り込み"], ["18:00", ""]]),
    ["カメラマン①", ""].concat(IN, [["9:30", "カメラ機材準備"], ["10:00", "有線クリアカム準備"], ["10:15", "通信確認"], REHEARSAL, LAST, SHOW], CLEAN),
    ["カメラマン②", ""].concat(IN, [["9:30", "カメラ機材準備"], ["10:00", "有線クリアカム準備"], ["10:15", "通信確認"], REHEARSAL, LAST, SHOW], CLEAN),
    ["誘導スタッフ①", "", ["11:30", "会場入り・オリエン"], ["12:00", "配置"], ["12:30", "誘導開始"], ["13:00", ""], ["14:00", "マイクランナー"], ["14:30", ""], ["15:30", "マイクランナー"]].concat(GOHOME),
    ["誘導スタッフ②", "", ["11:30", "会場入り・オリエン"], ["12:00", "配置"], ["12:30", "誘導開始"], ["13:00", ""], ["14:00", "マイクランナー"], ["14:30", ""], ["15:30", "マイクランナー"]].concat(GOHOME),
    ["モニター・配線", "", ["9:00", "機材準備"], ["9:15", "会場入り"], ["9:30", "プロジェクター・返しモニターの配線"], ["10:15", "通信確認"], REHEARSAL, ["12:00", "会場出"], ["12:30", ""]]
  ];
  /* ==================== 設定はここまで ==================== */

  const E = window.BoardEngine;
  const SHEET_NAMES = { gear: "備品リスト", prog: "プログラム", cast: "登壇者", day: "当日香盤表", shift: "スタッフ香盤表", staff: "スタッフ" };

  /* ---------- 日付 ---------- */
  /** 日本の祝日（振替休日・国民の休日を含む）。通算日数の配列 */
  function holidaysOf(year) {
    const d = function (m, day) { return Date.UTC(year, m - 1, day) / E.DAY; };
    const monday = function (m, nth) { const first = d(m, 1); return first + (8 - E.weekday(first)) % 7 + (nth - 1) * 7; };
    const y = year - 1980, leap = Math.floor(y / 4);
    const base = [d(1, 1), monday(1, 2), d(2, 11), d(2, 23), d(3, Math.floor(20.8431 + 0.242194 * y - leap)), d(4, 29), d(5, 3), d(5, 4), d(5, 5), monday(7, 3), d(8, 11), monday(9, 3), d(9, Math.floor(23.2488 + 0.242194 * y - leap)), monday(10, 2), d(11, 3), d(11, 23)];
    const out = base.slice(), has = function (n) { return out.indexOf(n) >= 0; };
    base.forEach(function (n) { if (E.weekday(n) === 0) { let k = n + 1; while (has(k)) k += 1; out.push(k); } });
    base.forEach(function (n) { if (base.indexOf(n + 2) >= 0 && !has(n + 1) && E.weekday(n + 1) !== 0) out.push(n + 1); });
    return out.sort(function (a, b) { return a - b; });
  }
  /** 本番日からの逆算をする道具。base＝{ start, end, today, holidays（通算日数） } */
  function planner(base) {
    const off = function (n) { return E.isOffDay(n, base.holidays); }, tight = base.start >= base.today;
    const p = { late: 0 };
    const before = function (n) { while (off(n)) n -= 1; return n; }, after = function (n) { while (off(n)) n += 1; return n; };
    /** 「何日前」を日にちにする。もう過ぎている日は、今日以降に詰める */
    p.day = function (d) {
      if (d === 0) return base.start;
      if (d < 0) return after(base.end - d);
      const n = before(base.start - d);
      if (!tight || n >= base.today) return n;
      p.late += 1;
      return Math.min(after(base.today), base.start);
    };
    /** 提出とお戻しのくり返し。[{ label, n, kind, who, task }] */
    p.rounds = function (r) {
      const steps = [], nth = function (i) { return i === 0 ? "初稿" : i + 1 + "稿"; };
      for (let i = 0; i < Math.max(1, r.back); i++) {
        steps.push({ label: nth(i) + "の提出", kind: "show", who: "own", task: nth(i) + "を提出する" });
        if (r.back) steps.push({ label: nth(i) + "のお戻し", kind: "back", who: "host", task: nth(i) + "を確認して戻す" });
      }
      steps.push({ label: "FIX", kind: "due", who: "own", task: "修正を入れて FIX する" });
      const fix = p.day(r.fix), first = Math.min(p.day(r.from), fix);
      let prev = first;
      steps.forEach(function (s, i) {
        const last = i === steps.length - 1;
        let n = last ? fix : before(Math.round(first + (fix - first) * i / (steps.length - 1)));
        s.n = prev = Math.max(prev, n);
      });
      return steps;
    };
    return p;
  }

  /* ---------- 時刻 ---------- */
  const toMin = function (t) { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ""); return m && +m[1] <= 24 && +m[2] < 60 ? m[1] * 60 + +m[2] : null; };
  const toTime = function (n) { return ("0" + Math.floor(n / 60)).slice(-2) + ":" + ("0" + n % 60).slice(-2); };
  /** ひな形の時刻を、案件の開始・終了に合わせる */
  function shifter(time) {
    const bs = toMin(BASE_TIME.start), be = toMin(BASE_TIME.end), s = toMin(time.start), e = toMin(time.end);
    return function (t) {
      const n = toMin(t), v = n <= bs ? n + s - bs : n >= be ? n + e - be : Math.min(n + s - bs, e);
      return toTime(Math.max(0, Math.min(1440, v)));
    };
  }

  /* ---------- 当日の表と備品 ---------- */
  const DEFAULT_TIME = function () { return { start: BASE_TIME.start, end: BASE_TIME.end }; };
  /** kinds に入れた表の行を作る。kinds：gear / prog / cast / day / shift / staff */
  function rows(kinds, o) {
    o = o || {};
    const time = o.time || DEFAULT_TIME(), at = shifter(time), id = window.BoardStore.newId, out = [], on = function (k) { return kinds.indexOf(k) >= 0; };
    let n = 0;
    const put = function (r) { n += 1; out.push(Object.assign({ id: id("r") + n, n: n }, r)); return out[out.length - 1]; };
    if (on("gear")) Object.keys(GEAR).forEach(function (sec) {
      GEAR[sec].forEach(function (s) { const v = s.split("|"); put({ k: "gear", sec: sec, name: v[0], detail: v[1], qty: v[2] === "*" ? String(o.guests || "") : v[2], unit: v[3], by: v[4] }); });
    });
    if (on("prog")) PROGRAM.forEach(function (p, i) { put({ k: "prog", time: i ? "" : time.start, lap: String(p[0]), name: p[1], detail: p[2], cast: p[3], stage: "" }); });
    if (on("cast")) CAST.forEach(function (c) { for (let i = 0; i < c[1]; i++) put({ k: "cast", agenda: c[0], name: "" }); });
    if (on("day")) {
      const cols = DAY.cols.map(function (c) { return put({ k: "col", t: "day", name: c, who: "" }).id; });
      DAY.ents.forEach(function (e) { put({ k: "ent", t: "day", col: cols[e[0]], from: at(e[1]), to: at(e[2]), text: e[3] }); });
    }
    if (on("shift")) SHIFT.forEach(function (s) {
      const col = put({ k: "col", t: "shift", name: s[0], who: "" }).id;
      if (s[1]) put({ k: "ent", t: "shift", col: col, pre: true, text: s[1] });
      s.slice(2).forEach(function (e, i, l) { if (e[1] && at(l[i + 1][0]) > at(e[0])) put({ k: "ent", t: "shift", col: col, from: at(e[0]), to: at(l[i + 1][0]), text: e[1] }); });
    });
    if (on("staff")) SHIFT.slice(1).forEach(function (s) { put({ k: "staff", role: s[0], type: "", name: "", qty: "1" }); });
    return out;
  }

  /* ---------- 案件をまるごと作る ---------- */
  /** 項目が使う領域の中のものだけ */
  const itemsFor = function (areas) { return ITEMS.filter(function (t) { return areas.some(function (a) { return a.id === t.area; }); }); };
  /** o：{ start, end（YYYY-MM-DD）, time, guests, today, areas, skip: {番号: 1}, rounds: {番号: {from, back, fix}} } */
  function build(o) {
    const newId = window.BoardStore.newId, start = E.dayNumber(o.start), end = E.dayNumber(o.end || o.start);
    let hol = [];
    for (let y = new Date(Math.min(o.today, start) * E.DAY).getUTCFullYear(); y <= new Date((end + 60) * E.DAY).getUTCFullYear(); y++) hol = hol.concat(holidaysOf(y));
    const plan = planner({ start: start, end: end, today: o.today, holidays: hol });
    const who = { own: newId("p") + "a", host: newId("p") + "b" }, people = {}, extra = [];
    people[who.own] = PEOPLE.own; people[who.host] = PEOPLE.host;
    let no = 0;
    const items = [], outline = [];
    ITEMS.forEach(function (t, i) {
      const area = o.areas.find(function (a) { return a.id === t.area; });
      if (!area) return;
      const skip = o.skip && o.skip[i], steps = t.rounds ? plan.rounds((o.rounds && o.rounds[i]) || t.rounds) : [];
      const ms = steps.map(function (s) { return [s.label, E.toIso(s.n), s.kind]; }).concat((t.ms || []).map(function (m) { return [m[0], E.toIso(plan.day(m[2])), m[1]]; }));
      const tasks = steps.map(function (s) { return [s.task, s.who, s.n]; }).concat((t.tasks || []).map(function (x) { return [x[0], x[1], plan.day(x[2])]; }));
      outline.push({ i: i, t: t, area: area, steps: steps, first: tasks.length ? tasks[0][2] : null, last: tasks.length ? tasks[tasks.length - 1][2] : null });
      if (skip) return;
      no += 1;
      const it = { id: newId("i") + no, no: no, area: t.area, name: t.name, cat: t.cat, stages: area.stages.map(function () { return "todo"; }), ms: ms, ball: who[tasks[0][1]],
        tasks: tasks.map(function (x, k) { return { id: newId("t") + no + "x" + k, title: x[0], assignee: who[x[1]], due: E.toIso(x[2]), status: "todo" }; }),
        next: { text: tasks[0][0], due: E.toIso(tasks[0][2]) } };
      if (t.prio) it.priority = t.prio;
      if (t.fields) it.fields = Object.assign({}, t.fields);
      if (t.sheet) it.sheet = t.sheet;
      if (t.ret) it.ret = { need: true, to: [], due: E.toIso(plan.day(-1)), done: false };
      if (t.nogear) extra.push({ id: "g-" + it.id, k: "gear", item: it.id, off: true });
      items.push(it);
    });
    const list = rows(["gear", "prog", "cast", "day", "shift", "staff"], { time: o.time, guests: o.guests }).concat(extra);
    const from = Math.min(o.today, start), days = hol.filter(function (n) { return n >= from && n <= end + 60; }).map(E.toIso);
    return { people: people, items: items, rows: list, holidays: days, outline: outline, late: plan.late, tasks: items.reduce(function (n, i) { return n + i.tasks.length; }, 0) };
  }

  /* ---------- 新しい案件を作る画面 ---------- */
  let ctx = null, ui = null;
  const $ = function (id) { return document.getElementById(id); };
  const esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  function open() {
    if (!ui.guard(true)) return;
    const areas = ui.areaChoices(ctx.BASE.meta.areas), r = ITEMS.map(function (t, i) { return { t: t, i: i }; }).filter(function (x) { return x.t.rounds; });
    const num = function (x, k, label, max) { return '<input type="number" min="0" max="' + max + '" inputmode="numeric" data-r="' + x.i + '" data-k="' + k + '" value="' + x.t.rounds[k] + '" aria-label="' + esc(x.t.name) + "の" + label + '">'; };
    ui.openDialog("新しい案件を作る",
      '<label class="field">案件の名前<input id="pj-name" autocomplete="off" maxlength="60" placeholder="例：春のフォーラム2027"></label>'
      + '<div class="seg" role="group" aria-label="始め方"><button type="button" data-tp="on" aria-pressed="true">ひな形から作る</button><button type="button" data-tp="off" aria-pressed="false">空で始める</button></div>'
      + '<div class="grid2"><label class="field">本番日<input id="tp-start" type="date"></label><label class="field">最終日（1日だけなら空）<input id="tp-end" type="date"></label></div>'
      + '<div id="tp-more"><div class="grid2"><label class="field">本番の開始<input id="tp-from" type="time" value="' + BASE_TIME.start + '"></label><label class="field">本番の終了<input id="tp-to" type="time" value="' + BASE_TIME.end + '"></label>'
      + '<label class="field">参加人数（任意）<input id="tp-guests" type="number" min="0" inputmode="numeric" placeholder="配布物の数に入ります"></label></div></div>'
      + '<label class="field">概要（任意）<textarea id="tp-about" rows="2" maxlength="1000" placeholder="例：講演とパネルディスカッション。会場とオンラインで同時に開催"></textarea></label>'
      + ui.areaPick(areas, function () { return true; })
      + '<div id="tp-tpl"><h4 class="sec">提出とお戻しの回数</h4><div class="tp-rounds">' + r.map(function (x) {
        return '<div class="tp-r" data-area-of="' + x.t.area + '"><b>' + esc(x.t.name) + "</b><span>初稿 " + num(x, "from", "初稿が何日前か", 365) + " 日前</span><span>お戻し " + num(x, "back", "お戻しの回数", 8) + " 回</span><span>FIX " + num(x, "fix", "FIXが何日前か", 365) + ' 日前</span><p class="note" data-rp="' + x.i + '"></p></div>';
      }).join("") + '</div><details><summary class="note" id="tp-sum"></summary><p class="note">入れない項目は、チェックを外してください。</p><div id="tp-list"></div></details><p class="note" id="tp-late" hidden></p></div>'
      + '<p class="note" id="tp-note" style="margin:0"></p>'
      + ui.foot("pj-err", '<button type="button" class="btn" data-action="project-create">作る</button><button type="button" class="btn ghost" data-action="close-dialog">キャンセル</button>', true));
    preview();
    $("pj-name").focus();
  }
  const useTpl = function () { return document.querySelector('[data-tp="on"]').getAttribute("aria-pressed") === "true"; };
  /** 画面の入力を読む。だめなら { error } */
  function readForm() {
    const o = { start: $("tp-start").value, end: $("tp-end").value || $("tp-start").value, time: { start: $("tp-from").value, end: $("tp-to").value }, guests: Number($("tp-guests").value) || 0, today: ctx.today, skip: {}, rounds: {}, areas: ui.pickedAreas("dlg-body", ui.areaChoices(ctx.BASE.meta.areas)) };
    document.querySelectorAll("#tp-list input:not(:checked)").forEach(function (c) { o.skip[c.value] = 1; });
    let error = "";
    ITEMS.forEach(function (t, i) {
      if (!t.rounds) return;
      const v = {}; document.querySelectorAll('[data-r="' + i + '"]').forEach(function (n) { v[n.dataset.k] = n.value === "" ? NaN : Math.floor(Number(n.value)); });
      if ([v.from, v.back, v.fix].some(function (x) { return !(x >= 0 && x <= 365); }) || v.back > 8) error = error || "「" + t.name + "」の日数と回数を、数字で入れてください（お戻しは8回まで）";
      else if (v.from < v.fix) error = error || "「" + t.name + "」は、初稿が FIX より後になっています";
      o.rounds[i] = v;
    });
    if (E.dayNumber(o.start) === null) o.error = "本番日を入れてください。決まっていないときは、「空で始める」を選んでください";
    else if (o.end < o.start) o.error = "最終日が、本番日より前です";
    else if (toMin(o.time.start) === null || toMin(o.time.end) === null || o.time.end <= o.time.start) o.error = "本番の開始と終了の時刻を確かめてください";
    else o.error = error;
    return o;
  }
  /** 入力に合わせて、日程の見込みを出す */
  function preview(fromList) {
    if (!$("tp-tpl")) return;
    $("pj-err").hidden = true;
    const on = useTpl(), o = readForm();
    $("tp-tpl").hidden = $("tp-more").hidden = !on;
    $("tp-note").textContent = on ? "メンバーは「自社担当」と「主催者」の2人が仮で入ります。作ったあと、「メンバー・役職」で実際の人に直してください。" : "使わない領域は、チェックを外してください。あとから「設定」で変えられます。メンバーと項目は、空で始まります。";
    if (!on) return;
    document.querySelectorAll("[data-area-of]").forEach(function (n) { n.hidden = !o.areas.some(function (a) { return a.id === n.dataset.areaOf; }); });
    const ok = !o.error, b = ok ? build(o) : null, items = itemsFor(o.areas);
    $("tp-late").hidden = !(b && b.late);
    if (b && b.late) $("tp-late").textContent = "本番が近いため、本来の時期を過ぎている日程は、今日以降に詰めてあります。";
    document.querySelectorAll("[data-rp]").forEach(function (n) {
      const x = b && b.outline.find(function (q) { return q.i === Number(n.dataset.rp); });
      n.textContent = x ? x.steps.map(function (s) { return s.label.replace("の", "") + " " + E.fmtMD(s.n); }).join(" → ") : ok ? "" : o.error;
    });
    $("tp-sum").textContent = b ? "入る内容：項目 " + b.items.length + "・タスク " + b.tasks + "・備品 " + b.rows.filter(function (r) { return r.k === "gear" && !r.item; }).length + "（くわしく見る）" : "入る項目 " + items.length + " 件（くわしく見る）";
    if (!fromList) $("tp-list").innerHTML = o.areas.map(function (a) {
      const l = ITEMS.map(function (t, i) { return { t: t, i: i }; }).filter(function (x) { return x.t.area === a.id; });
      return l.length ? '<p class="tp-a"><i class="dot" style="--c:' + esc(a.color) + '"></i>' + esc(a.name) + "</p>" + l.map(function (x) {
        const q = b && b.outline.find(function (y) { return y.i === x.i; });
        return '<label class="check"><input type="checkbox" value="' + x.i + '"' + (o.skip[x.i] ? "" : " checked") + "> " + esc(x.t.name) + (q ? ' <span class="note num">' + E.fmtMD(q.first) + (q.last !== q.first ? "〜" + E.fmtMD(q.last) : "") + "</span>" : "") + "</label>";
      }).join("") : "";
    }).join("");
  }
  async function create() {
    if (!ui.guard(true)) return;
    const name = $("pj-name").value.trim(), on = useTpl(), o = readForm();
    if (!name) { $("pj-name").focus(); return ui.err("pj-err", "案件の名前を入れてください"); }
    if (!o.areas.length) return ui.err("pj-err", "使う領域を、1つ以上選んでください");
    if (on && o.error) return ui.err("pj-err", o.error);
    if (!on && o.start && o.end < o.start) return ui.err("pj-err", "最終日が、本番日より前です");
    const cfg = ctx.store.blankConfig(name), about = $("tp-about").value.trim();
    cfg.meta.areas = o.areas;
    if (about) cfg.meta.about = about;
    if (o.start) cfg.events = [{ start: o.start, end: o.end, label: name }];
    let fill = null;
    if (on) {
      const b = build(o);
      cfg.meta.holidays = b.holidays;
      cfg.meta.time = o.time; if (o.guests) cfg.meta.guests = o.guests;
      fill = { people: b.people, items: b.items, rows: b.rows };
    }
    await ui.submit("pj-err", "「" + name + "」を作りました。次は、メンバーを" + (on ? "実際の人に直して" : "追加して") + "ください", function () { return ctx.store.createProject(name, cfg, fill); });
  }

  document.addEventListener("click", function (e) {
    const b = e.target.closest && e.target.closest("[data-tp]");
    if (!b) return;
    document.querySelectorAll("[data-tp]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    preview();
  });
  document.addEventListener("input", function (e) { if ($("tp-tpl") && $("tp-tpl").closest("dialog").contains(e.target) && !/^(pj-name|tp-about)$/.test(e.target.id) && !e.target.closest("#tp-list")) preview(); });
  document.addEventListener("change", function (e) { if (e.target.closest && e.target.closest("#tp-list")) preview(true); });

  window.BoardTemplate = {
    init: function (c, editorUi) { ctx = c; ui = editorUi; }, open: open, create: create,
    build: build, rows: rows, planner: planner, holidaysOf: holidaysOf, toMin: toMin, toTime: toTime,
    ROUNDS: { script: ITEMS.find(function (t) { return t.name === "進行台本"; }).rounds, other: ITEMS.find(function (t) { return t.name === "運営マニュアル"; }).rounds },
    SHEET_NAMES: SHEET_NAMES, SECTIONS: Object.keys(GEAR), DEFAULT_TIME: DEFAULT_TIME
  };
})();
