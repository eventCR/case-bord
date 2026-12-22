/*
 * data.js — 仮データ（すべて架空）
 * 段階2で、ここをスプレッドシート(GAS)から取得する処理に置き換える。
 *
 * stages の並びは meta.stages と同じ: 仕様 / 構成 / デザイン / 入稿
 * 状態: done / review(確認中) / doing / todo / na(対象外)
 * ms (日程) は [名前, 日付, 種類]。種類: spec show back work submit deliver
 * ball を書かなければ「確認中の工程があればクライアント」、null は「未設定」
 */
window.BOARD_DATA = {
  meta: {
    title: "冬のマルシェ 案件ボード",
    updated: "2026-12-22",
    holidays: ["2026-12-23"],
    // 領域ごとに工程の名前が違う。doneLabels は「完了」の言い換え（工程の番号: 表示）
    areas: [
      { id: "seisaku", color: "#4f5bd5", name: "制作物", stages: ["仕様", "構成", "デザイン", "入稿"], doneLabels: { 0: "提供済", 3: "入稿済" } },
      { id: "hacchu", color: "#b4540a", name: "発注物", stages: ["見積", "発注", "納品", "検収"],     doneLabels: { 0: "見積済", 1: "発注済", 2: "納品済", 3: "検収済" } },
      { id: "shinko", color: "#0a7d8c", name: "進行",   stages: ["着手", "調整", "確定"],             doneLabels: {} },
      { id: "unei", color: "#6f7a1f", name: "運営",   stages: ["着手", "調整", "確定"],             doneLabels: {} },
      { id: "kaijo", color: "#8a3fc0", name: "会場",   stages: ["着手", "調整", "確定"],             doneLabels: {} }
    ]
  },

  people: {
    sato:      { name: "佐藤",   title: "プロデューサー", perm: "admin",  color: "#2f7f79", org: "自社" },
    tanaka:    { name: "田中",   title: "デザイナー",     perm: "editor", color: "#7a5fb0", org: "自社" },
    ito:       { name: "伊藤",   title: "ディレクター",   perm: "editor", color: "#3f7bb0", org: "自社" },
    takahashi: { name: "高橋",   title: "営業",           perm: "editor", color: "#d08a2e", org: "自社" },
    suzuki:    { name: "鈴木",   title: "施工会社",       perm: "guest",  color: "#5c9a46", org: "外部" },
    kuroda:    { name: "黒田（さくら商店）", title: "確認・承認", perm: "guest", color: "#c0527a", org: "外部", client: true }
  },

  guests: [
    { email: "suzuki@example.com", person: "suzuki", scope: "割り当て分のみ",   expires: "2027-01-31", invited: "2026-12-10" },
    { email: "kuroda@example.com", person: "kuroda", scope: "確認待ちのみ",     expires: "2027-01-31", invited: "2026-12-10" }
  ],

  events: [
    { start: "2026-12-26", end: "2026-12-27", label: "冬のマルシェ 駅前広場" },
    { start: "2027-01-09", end: "2027-01-10", label: "新春マルシェ" }
  ],

  materials: [
    { cat: "提案資料",     label: "制作物デザイン提案 v1.1", url: "#" },
    { cat: "提案資料",     label: "ロゴ最終データ",           url: "#" },
    { cat: "進行資料",     label: "全体スケジュール表",       url: "#" },
    { cat: "入稿フォーマット", label: "のれんFMT",            url: "#" },
    { cat: "入稿フォーマット", label: "法被FMT",              url: "#" },
    { cat: "入稿フォーマット", label: "屋台サイズ・グラフィック箇所", url: "#" }
  ],

  items: [
    {
      id: "logo", area: "seisaku", no: 1, name: "ロゴデータ", cat: "全体",
      stages: ["na", "done", "done", "done"], ball: null,
      ms: [["提案", "2026-12-01", "show"], ["確定", "2026-12-04", "back"], ["最終データ受領", "2026-12-07", "deliver"]],
      next: null,
      note: "縦書きのハンコ風で確定。「〆」は明朝体。",
      tasks: [{ id: "t-logo-1", title: "最終データの書き出し", assignee: "tanaka", due: "2026-12-07", status: "done" }]
    },
    {
      id: "andon", area: "seisaku", no: 2, name: "屋台上部の行灯看板", cat: "屋台",
      stages: ["done", "done", "done", "doing"], ball: "tanaka",
      ms: [["仕様提供", "2026-12-08", "spec"], ["初稿提案", "2026-12-12", "show"], ["お戻し", "2026-12-15", "back"],
           ["入稿データ作成", "2026-12-21", "work"], ["入稿", "2026-12-24", "submit"], ["納品", "2026-12-25", "deliver"]],
      next: { text: "塗り足し（各辺+50mm）を反映した版下を入稿する", due: "2026-12-24" },
      size: "正面 W900×H450（塗り足し込み W1000×H550）",
      note: "最初に受け取った塗り足し指定が+30mmから+50mmに変わったため、版下をやり直し中。",
      tasks: [
        { id: "t-andon-1", title: "版下を作成", assignee: "tanaka", due: "2026-12-21", status: "done" },
        { id: "t-andon-2", title: "塗り足しを+50mmに修正", assignee: "tanaka", due: "2026-12-22", status: "doing" },
        { id: "t-andon-3", title: "施工会社へ入稿", assignee: "ito", due: "2026-12-24", status: "todo" }
      ]
    },
    {
      id: "noren", area: "seisaku", no: 3, name: "のれん", cat: "屋台",
      stages: ["done", "done", "review", "todo"],
      ms: [["仕様提供", "2026-12-08", "spec"], ["初稿提案", "2026-12-18", "show"], ["お戻し", "2026-12-23", "back"],
           ["入稿", "2026-12-24", "submit"], ["納品", "2026-12-25", "deliver"]],
      next: { text: "A案・B案のどちらにするか、クライアントの確認待ち", due: "2026-12-23" },
      size: "W1800×H400",
      tasks: [
        { id: "t-noren-1", title: "A案・B案を提出", assignee: "ito", due: "2026-12-18", status: "done" },
        { id: "t-noren-2", title: "案の選択（確認）", assignee: "kuroda", due: "2026-12-23", status: "todo" },
        { id: "t-noren-3", title: "入稿データ作成", assignee: "tanaka", due: "2026-12-24", status: "todo" }
      ]
    },
    {
      id: "chochin", area: "seisaku", no: 4, name: "提灯", cat: "屋台",
      stages: ["done", "done", "done", "done"], ball: null,
      ms: [["仕様提供", "2026-12-08", "spec"], ["初稿提案", "2026-12-12", "show"], ["入稿", "2026-12-18", "submit"], ["納品", "2026-12-25", "deliver"]],
      next: null,
      size: "9号長 約φ24×h60cm。1屋台に2つ",
      tasks: [
        { id: "t-cho-1", title: "入稿データ作成", assignee: "tanaka", due: "2026-12-17", status: "done" },
        { id: "t-cho-2", title: "制作会社へ入稿", assignee: "ito", due: "2026-12-18", status: "done" }
      ]
    },
    {
      id: "happi", area: "seisaku", no: 5, name: "スタッフ法被", cat: "スタッフ",
      stages: ["done", "done", "doing", "todo"], ball: "tanaka",
      ms: [["お戻し・FIX", "2026-12-18", "back"], ["入稿データ作成", "2026-12-22", "work"], ["入稿", "2026-12-24", "submit"], ["納品", "2026-12-25", "deliver"]],
      next: { text: "入稿データ（衿・背面・袖口）を作る", due: "2026-12-24" },
      tasks: [
        { id: "t-hap-1", title: "入稿データ作成", assignee: "tanaka", due: "2026-12-24", status: "doing" },
        { id: "t-hap-2", title: "入稿", assignee: "ito", due: "2026-12-24", status: "todo" }
      ]
    },
    {
      id: "banner", area: "seisaku", no: 6, name: "告知バナー（SNS）", cat: "Web",
      stages: ["na", "done", "doing", "todo"], ball: "ito",
      ms: [["初稿提案", "2026-12-17", "show"], ["お戻し", "2026-12-21", "back"], ["修正提案", "2026-12-23", "show"], ["入稿", "2026-12-25", "submit"], ["公開", "2026-12-26", "deliver"]],
      next: { text: "戻しを反映した修正案を提出", due: "2026-12-23" },
      tasks: [
        { id: "t-ban-1", title: "戻しの反映", assignee: "tanaka", due: "2026-12-22", status: "doing" },
        { id: "t-ban-2", title: "修正案をクライアントへ展開", assignee: "ito", due: "2026-12-23", status: "todo" }
      ]
    },
    {
      id: "flyer", area: "seisaku", no: 7, name: "チラシ A4（新春マルシェ用）", cat: "販促物",
      stages: ["done", "doing", "todo", "todo"], ball: "takahashi",
      ms: [["要素の提出", "2026-12-22", "show"], ["お戻し", "2026-12-25", "back"], ["デザイン提出", "2026-12-28", "show"],
           ["お戻し", "2027-01-04", "back"], ["入稿", "2027-01-05", "submit"], ["納品", "2027-01-07", "deliver"]],
      next: { text: "全体の文言を整える", due: "2026-12-23" },
      wait: "クライアントから要素の戻し待ち",
      tasks: [
        { id: "t-fly-1", title: "全体文言の整理", assignee: "takahashi", due: "2026-12-23", status: "doing" },
        { id: "t-fly-2", title: "レイアウト作成", assignee: "tanaka", due: "2026-12-28", status: "todo" }
      ]
    },
    {
      id: "poster", area: "seisaku", no: 8, name: "ポスター B2", cat: "販促物",
      stages: ["todo", "todo", "todo", "todo"], ball: "suzuki",
      ms: [],
      next: { text: "掲出場所のサイズ仕様を施工会社から受け取る", due: null },
      wait: "仕様の期限が未定",
      tasks: [
        { id: "t-pos-1", title: "掲出サイズの提供", assignee: "suzuki", due: null, status: "todo" }
      ]
    },
    {
      id: "stamp", area: "seisaku", no: 9, name: "スタンプカード", cat: "販促物",
      stages: ["done", "done", "done", "review"],
      ms: [["初稿提案", "2026-12-15", "show"], ["お戻し", "2026-12-18", "back"], ["入稿", "2026-12-22", "submit"], ["納品", "2026-12-25", "deliver"]],
      next: { text: "印刷前の最終確認をもらう", due: "2026-12-22" },
      tasks: [
        { id: "t-stp-1", title: "最終確認", assignee: "kuroda", due: "2026-12-22", status: "todo" }
      ]
    },
    {
      id: "shopper", area: "seisaku", no: 10, name: "ショッパー（取りやめ）", cat: "販促物",
      stages: ["na", "na", "na", "na"], ball: null,
      ms: [["初稿提案", "2026-12-10", "show"]],
      next: null,
      note: "実施しないことになり、入稿は取りやめ。",
      tasks: []
    }
    ,
    /* ================= 発注物 ================= */
    {
      id: "generator", area: "hacchu", no: 11, name: "発電機・延長コードのレンタル", cat: "備品",
      stages: ["done", "done", "doing", "todo"], ball: "takahashi", priority: "high",
      ms: [["見積", "2026-12-10", "show"], ["発注", "2026-12-15", "order"], ["納品", "2026-12-25", "deliver"]],
      next: { text: "納品の日時と搬入口を業者と確定する", due: "2026-12-23" },
      fields: { "発注先": "○○レンタル（架空）", "数量": "発電機2台・コード10本", "金額": "48,000円" },
      tasks: [{ id: "t-gen-1", title: "搬入口と時間帯の確認", assignee: "takahashi", due: "2026-12-23", status: "doing" }]
    },
    {
      id: "tent", area: "hacchu", no: 12, name: "テント5張・長机10台", cat: "備品",
      stages: ["done", "done", "done", "doing"], ball: "sato", priority: "mid",
      ms: [["発注", "2026-12-12", "order"], ["納品", "2026-12-21", "deliver"], ["検収", "2026-12-24", "due"]],
      next: { text: "納品物の数量・破損を確認して検収する", due: "2026-12-24" },
      fields: { "発注先": "△△設営（架空）", "数量": "テント5・長机10", "金額": "126,000円" },
      tasks: [{ id: "t-ten-1", title: "数量と状態のチェック", assignee: "sato", due: "2026-12-24", status: "todo" }]
    },
    {
      id: "catering", area: "hacchu", no: 13, name: "スタッフ弁当・飲み物", cat: "手配",
      stages: ["done", "done", "doing", "todo"], ball: "takahashi", priority: "mid",
      ms: [["人数締切", "2026-12-24", "due"], ["発注", "2026-12-20", "order"], ["納品", "2026-12-26", "deliver"]],
      next: { text: "最終人数を確定して業者へ連絡する", due: "2026-12-24" },
      fields: { "発注先": "□□ケータリング（架空）", "数量": "40食（人数確定前）" },
      tasks: [
        { id: "t-cat-1", title: "スタッフ人数の最終確認", assignee: "sato", due: "2026-12-24", status: "todo" },
        { id: "t-cat-2", title: "業者へ人数連絡", assignee: "takahashi", due: "2026-12-24", status: "todo" }
      ]
    },
    {
      id: "blanket", area: "hacchu", no: 14, name: "防寒ブランケット（物販）", cat: "物販",
      stages: ["todo", "todo", "todo", "todo"], ball: "takahashi", priority: "low",
      ms: [],
      next: { text: "仕入れ先の候補から見積を取る", due: null },
      wait: "期限が未定",
      tasks: [{ id: "t-bla-1", title: "見積依頼", assignee: "takahashi", due: null, status: "todo" }]
    },
    {
      id: "guard", area: "hacchu", no: 15, name: "誘導・警備スタッフ（外注）", cat: "外注",
      stages: ["review", "todo", "todo", "todo"], priority: "high",
      ms: [["見積提出", "2026-12-21", "show"], ["発注", "2026-12-24", "order"]],
      next: { text: "見積と配置人数についてクライアントの確認待ち", due: "2026-12-23" },
      fields: { "発注先": "◇◇警備（架空）", "数量": "6名×2日" },
      tasks: [{ id: "t-gua-1", title: "見積の承認", assignee: "kuroda", due: "2026-12-23", status: "todo" }]
    },

    /* ================= 進行 ================= */
    {
      id: "script", area: "shinko", no: 16, name: "進行台本（初稿のお戻し反映）", cat: "台本",
      stages: ["done", "doing", "todo"], ball: "ito", priority: "high",
      ms: [["初稿", "2026-12-17", "show"], ["お戻し反映", "2026-12-24", "due"], ["確定", "2026-12-25", "back"]],
      next: { text: "お戻しを反映した第2稿を共有する", due: "2026-12-24" },
      tasks: [
        { id: "t-scr-1", title: "お戻しの整理", assignee: "ito", due: "2026-12-23", status: "doing" },
        { id: "t-scr-2", title: "第2稿の共有", assignee: "ito", due: "2026-12-24", status: "todo" }
      ]
    },
    {
      id: "mc", area: "shinko", no: 17, name: "司会者の決定・連絡", cat: "出演者",
      stages: ["done", "doing", "todo"], ball: "sato", priority: "high",
      ms: [["候補確定", "2026-12-16", "back"], ["打ち合わせ設定", "2026-12-25", "due"]],
      next: { text: "司会者との打ち合わせ日程を決める", due: "2026-12-25" },
      tasks: [{ id: "t-mc-1", title: "打ち合わせ日程の調整", assignee: "sato", due: "2026-12-25", status: "doing" }]
    },
    {
      id: "slides", area: "shinko", no: 18, name: "登壇者スライドの回収", cat: "出演者",
      stages: ["doing", "todo", "todo"], ball: "ito", priority: "mid",
      ms: [["事前共有を依頼", "2026-12-22", "show"], ["回収期限", "2027-01-07", "due"]],
      next: { text: "登壇者へ事前共有の依頼を送る", due: "2026-12-23" },
      tasks: [{ id: "t-sli-1", title: "依頼メールの送付", assignee: "ito", due: "2026-12-23", status: "todo" }]
    },

    /* ================= 運営 ================= */
    {
      id: "signage", area: "unei", no: 19, name: "案内サイン・サイネージ計画", cat: "会場内",
      stages: ["done", "doing", "todo"], ball: "sato", priority: "high",
      ms: [["仕様確認", "2026-12-18", "back"], ["計画確定", "2026-12-24", "due"]],
      next: { text: "設置場所と点数を確定する", due: "2026-12-24" },
      tasks: [
        { id: "t-sig-1", title: "設置場所の図面化", assignee: "ito", due: "2026-12-23", status: "doing" },
        { id: "t-sig-2", title: "点数の確定", assignee: "sato", due: "2026-12-24", status: "todo" }
      ]
    },
    {
      id: "briefing", area: "unei", no: 20, name: "スタッフ集合時間・動線の周知", cat: "スタッフ",
      stages: ["doing", "todo", "todo"], ball: "sato", priority: "mid",
      ms: [["周知", "2026-12-25", "due"]],
      next: { text: "集合時間と持ち物をまとめて配布する", due: "2026-12-25" },
      tasks: [{ id: "t-bri-1", title: "周知資料の作成", assignee: "sato", due: "2026-12-25", status: "todo" }]
    },
    {
      id: "lounge", area: "unei", no: 21, name: "関係者控え室の手配", cat: "会場内",
      stages: ["todo", "todo", "todo"], ball: null, priority: "low",
      ms: [],
      next: { text: "担当者がまだ決まっていない", due: null },
      tasks: []
    },

    /* ================= 会場 ================= */
    {
      id: "tech", area: "kaijo", no: 22, name: "会場とのテクニカルMTG", cat: "調整",
      stages: ["done", "doing", "todo"], ball: "ito", priority: "mid",
      ms: [["日程調整", "2026-12-23", "due"], ["MTG", "2026-12-24", "back"]],
      next: { text: "MTGの日程を会場側と確定する", due: "2026-12-23" },
      tasks: [{ id: "t-tec-1", title: "候補日を会場へ送る", assignee: "ito", due: "2026-12-23", status: "doing" }]
    },
    {
      id: "loadin", area: "kaijo", no: 23, name: "搬入出の時間枠の確認", cat: "調整",
      stages: ["doing", "todo", "todo"], ball: "takahashi", priority: "high",
      ms: [["確認", "2026-12-24", "due"]],
      next: { text: "搬入・搬出の時間枠を会場に確認する", due: "2026-12-24" },
      tasks: [{ id: "t-loa-1", title: "会場へ問い合わせ", assignee: "takahashi", due: "2026-12-24", status: "todo" }]
    }
  ]
};
