/*
 * core-engine.js
 * 画面(DOM)に一切触れない計算・判定ロジック。
 * ブラウザでは window.BoardEngine、Node / Google Apps Script では module.exports で使える。
 * 日付は「1970-01-01からの通算日数(整数)」で扱い、タイムゾーンのズレを避ける。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.BoardEngine = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DAY = 86400000;

  /** マイルストーンの種類 */
  const KINDS = {
    spec: "仕様提供",
    show: "提案",
    back: "お戻し",
    work: "作成",
    submit: "入稿",
    order: "発注",
    due: "締切",
    deliver: "納品"
  };

  /** 工程の状態 */
  const STATUS = {
    done: "完了",
    review: "確認中",
    doing: "制作中",
    todo: "未着手",
    na: "対象外"
  };

  /** タスクの状態 */
  const TASK_STATUS = { todo: "未着手", doing: "作業中", done: "完了" };

  /** 権限 */
  const PERMS = {
    admin: "管理者",
    editor: "編集者",
    viewer: "閲覧者",
    guest: "ゲスト"
  };

  /* ---------- 日付 ---------- */

  function dayNumber(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return null;
    return Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY;
  }
  function toIso(n) { return new Date(n * DAY).toISOString().slice(0, 10); }
  function fmtMD(n) { const d = new Date(n * DAY); return (d.getUTCMonth() + 1) + "/" + d.getUTCDate(); }
  function weekday(n) { return new Date(n * DAY).getUTCDay(); }
  function isOffDay(n, holidays) {
    const w = weekday(n);
    return w === 0 || w === 6 || (holidays || []).indexOf(n) >= 0;
  }
  /** 今日の通算日数（既定は日本時間 +9h） */
  function todayNumber(offsetHours, now) {
    return Math.floor(((now == null ? Date.now() : now) + (offsetHours == null ? 9 : offsetHours) * 3600000) / DAY);
  }

  /* ---------- 期限 ---------- */

  /** 期限(ISO文字列)を、今日からの残り日数と警告レベルに変換する */
  function deadline(iso, today) {
    const d = dayNumber(iso);
    if (d === null) return { level: "none", diff: null, day: null, text: "期限未定" };
    const diff = d - today;
    let level = "ok", text;
    if (diff < 0) { level = "over"; text = fmtMD(d) + " 超過"; }
    else if (diff === 0) { level = "today"; text = "今日 " + fmtMD(d); }
    else if (diff <= 2) { level = "soon"; text = fmtMD(d) + "（あと" + diff + "日）"; }
    else { text = fmtMD(d) + "（あと" + diff + "日）"; }
    return { level: level, diff: diff, day: d, text: text };
  }

  /* ---------- 制作物 ---------- */

  /** いま動いている工程の番号。全部終わっていれば null */
  function currentStage(item) {
    const i = item.stages.findIndex(function (s) { return s !== "done" && s !== "na"; });
    return i < 0 ? null : i;
  }
  function isCancelled(item) { return item.stages.every(function (s) { return s === "na"; }); }
  function isDone(item) {
    return currentStage(item) === null && item.stages.some(function (s) { return s === "done"; });
  }
  function isFinished(item) { return isDone(item) || isCancelled(item); }

  /**
   * ボールの持ち主。item.ball は、なし＝自動／null＝未設定／"ID"＝1人／["ID", "ID"]＝複数人。
   * ballsOf は、はっきり決めてある人だけを配列で返す。
   */
  function ballsOf(item) {
    const b = item.ball, l = Array.isArray(b) ? b : b ? [b] : [];
    return l.filter(function (id, i) { return id && l.indexOf(id) === i; });
  }
  /** 保存する形にする（1人なら以前と同じ書き方） */
  function packBall(ids) { return ids.length > 1 ? ids.slice() : ids[0] || null; }
  /** 決めていなければ「確認中ならクライアント」 */
  function resolveBalls(item, people) {
    if (item.ball !== undefined) return ballsOf(item);
    const cur = currentStage(item);
    if (cur === null || item.stages[cur] !== "review") return [];
    return Object.keys(people).filter(function (k) { return people[k].client; }).slice(0, 1);
  }
  const holds = function (item, personId) { return (item.balls || ballsOf(item)).indexOf(personId) >= 0; };

  function parseMilestones(item) {
    return (item.ms || [])
      .map(function (m) { return { label: m[0], iso: m[1], kind: m[2], n: dayNumber(m[1]) }; })
      .filter(function (m) { return m.n !== null; })
      .sort(function (a, b) { return a.n - b.n; });
  }

  function lastOfKind(ms, kind) {
    const l = ms.filter(function (m) { return m.kind === kind; });
    return l.length ? l[l.length - 1].n : null;
  }

  /** タスクの進み具合 */
  function taskInfo(task, today) {
    const dl = deadline(task.due, today);
    return Object.assign({}, task, { dl: dl, late: task.status !== "done" && dl.level === "over" });
  }
  function taskProgress(item) {
    const t = item.tasks || [];
    const done = t.filter(function (x) { return x.status === "done"; }).length;
    return { done: done, total: t.length, pct: t.length ? Math.round(done / t.length * 100) : 0 };
  }

  /** 画面用に必要な派生値をまとめて付ける（元データは書き換えない） */
  function enrich(item, people, today) {
    const ms = parseMilestones(item);
    const cur = currentStage(item);
    const next = item.next || null;
    return Object.assign({}, item, {
      cur: cur,
      balls: resolveBalls(item, people),
      done: isDone(item),
      cancelled: isCancelled(item),
      finished: isFinished(item),
      milestones: ms,
      nextMs: ms.find(function (m) { return m.n >= today; }) || null,
      submitDay: lastOfKind(ms, "submit"),
      due: deadline(next && next.due, today),
      tasks: (item.tasks || []).map(function (t) { return taskInfo(t, today); }),
      progress: taskProgress(item)
    });
  }

  /* ---------- 絞り込み・並べ替え・グループ化 ---------- */

  function involves(item, personId) {
    return holds(item, personId) || (item.tasks || []).some(function (t) { return t.assignee === personId; });
  }
  function filterItems(list, f, people) {
    return list.filter(function (it) {
      if (!f.showFinished && it.finished) return false;
      if (f.area && f.area !== "all" && it.area !== f.area) return false;
      if (f.cat && f.cat !== "all" && it.cat !== f.cat) return false;
      if (f.person && f.person !== "all" && !involves(it, f.person)) return false;
      if (f.title && f.title !== "all") {
        const ids = Object.keys(people).filter(function (k) { return people[k].title === f.title; });
        if (!ids.some(function (id) { return involves(it, id); })) return false;
      }
      return true;
    });
  }

  const SORTS = [
    ["prio", "優先度が高い順"],
    ["due", "期限が近い順"],
    ["std", "種類ごと"],
    ["no", "No.の順"],
    ["ball", "ボール別"]
  ];
  const PRIO_RANK = { high: 0, mid: 1, low: 2 };
  const prioRank = function (i) { return i.priority in PRIO_RANK ? PRIO_RANK[i.priority] : 3; };
  function sortItems(list, mode, people) {
    const order = Object.keys(people || {}), cats = [];
    list.forEach(function (i) { if (cats.indexOf(i.cat) < 0) cats.push(i.cat); });
    const fin = function (i) { return i.finished ? 1 : 0; };
    const no = function (i) { return i.no == null ? 1e6 : i.no; };
    const due = function (i) { return i.due.day == null ? 1e9 : i.due.day; };
    const keys = {
      prio: [fin, prioRank, due, no],
      due: [fin, due, prioRank, no],
      std: [function (i) { return cats.indexOf(i.cat); }, fin, prioRank, due, no],
      no: [no],
      ball: [function (i) { return i.balls.length ? order.indexOf(i.balls[0]) : 1e6; }, prioRank, due, no]
    }[mode] || [];
    return list.slice().sort(function (a, b) {
      for (let k = 0; k < keys.length; k++) { const d = keys[k](a) - keys[k](b); if (d) return d; }
      return 0;
    });
  }

  /** ボール別に並べる。複数人で持つものは、それぞれの列に入る。担当が決まっていないものは key:null の列に入る */
  function groupByBall(list, people, opts) {
    opts = opts || {};
    const live = sortItems(list.filter(function (i) { return !i.finished; }), opts.sort || "due", people);
    const groups = Object.keys(people).map(function (id) {
      return { key: id, list: live.filter(function (i) { return holds(i, id); }) };
    });
    groups.push({ key: null, list: live.filter(function (i) { return !i.balls.some(function (id) { return people[id]; }); }) });
    if (opts.showFinished) groups.push({ key: "__done", list: list.filter(function (i) { return i.finished; }) });
    return groups;
  }

  /** 全制作物のタスクを1本のリストに */
  function flattenTasks(list) {
    const out = [];
    list.forEach(function (it) {
      it.tasks.forEach(function (t) {
        out.push(Object.assign({}, t, { itemId: it.id, itemName: it.name, itemNo: it.no, itemFinished: it.finished, area: it.area }));
      });
    });
    return out;
  }
  /** by: "person"（担当者別）または "title"（役職別） */
  function groupTasks(tasks, people, by) {
    const map = new Map();
    tasks.forEach(function (t) {
      const p = people[t.assignee];
      const key = !p ? "__none" : (by === "title" ? p.title : t.assignee);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(t);
    });
    const rank = { over: 0, today: 1, soon: 2, ok: 3, none: 4 };
    return Array.from(map.entries()).map(function (e) {
      const arr = e[1].sort(function (a, b) {
        if ((a.status === "done") !== (b.status === "done")) return a.status === "done" ? 1 : -1;
        return rank[a.dl.level] - rank[b.dl.level] || (a.dl.day || 1e9) - (b.dl.day || 1e9);
      });
      return { key: e[0], tasks: arr };
    });
  }

  /* ---------- スケジュール表示の範囲 ---------- */

  function ganttRange(list, events, today, pad) {
    pad = pad == null ? 2 : pad;
    const days = [today];
    list.forEach(function (it) { it.milestones.forEach(function (m) { days.push(m.n); }); });
    (events || []).forEach(function (e) { days.push(dayNumber(e.start), dayNumber(e.end)); });
    const v = days.filter(function (d) { return d != null; });
    return { start: Math.min.apply(null, v) - pad, end: Math.max.apply(null, v) + pad };
  }

  /* ---------- 通知用の集計（メール通知で再利用する） ---------- */

  /** 人ごとの「いまやること」「期限が近いもの」を作る。メール本文の素材。 */
  function digestFor(personId, list, today, soonDays) {
    soonDays = soonDays == null ? 3 : soonDays;
    const mine = list.filter(function (i) { return !i.finished && holds(i, personId); });
    const tasks = [];
    list.forEach(function (it) {
      if (it.finished) return;
      it.tasks.forEach(function (t) {
        if (t.assignee === personId && t.status !== "done") tasks.push(Object.assign({}, t, { itemName: it.name }));
      });
    });
    return {
      balls: mine,
      overdue: tasks.filter(function (t) { return t.dl.level === "over"; }),
      soon: tasks.filter(function (t) { return t.dl.diff != null && t.dl.diff >= 0 && t.dl.diff <= soonDays; }),
      open: tasks
    };
  }

  /* ---------- 検証 ---------- */

  function validate(data) {
    const errs = [];
    const ids = new Set();
    Object.keys(data.people || {}).forEach(function (k) {
      if (!data.people[k].name) errs.push("people." + k + ": name がありません");
    });
    (data.items || []).forEach(function (it) {
      if (ids.has(it.id)) errs.push(it.id + ": id が重複しています");
      ids.add(it.id);
      const area = (data.meta.areas || []).find(function (a) { return a.id === it.area; });
      if (!area) errs.push(it.id + ": area が meta.areas にありません (" + it.area + ")");
      else if (!it.stages || it.stages.length !== area.stages.length) errs.push(it.id + ": stages の数が領域「" + area.name + "」の工程数と違います");
      (it.stages || []).forEach(function (s) { if (!STATUS[s]) errs.push(it.id + ": 不明な状態 " + s); });
      ballsOf(it).forEach(function (b) { if (!data.people[b]) errs.push(it.id + ": ball が people にいません (" + b + ")"); });
      (it.ms || []).forEach(function (m) {
        if (dayNumber(m[1]) === null) errs.push(it.id + ": 日付が不正 " + m[1]);
        if (!KINDS[m[2]]) errs.push(it.id + ": 不明な種類 " + m[2]);
      });
      (it.tasks || []).forEach(function (t) {
        if (t.assignee && !data.people[t.assignee]) errs.push(it.id + "/" + t.id + ": assignee が people にいません");
        if (!TASK_STATUS[t.status]) errs.push(it.id + "/" + t.id + ": 不明なタスク状態 " + t.status);
      });
    });
    return errs;
  }

  return {
    DAY: DAY, KINDS: KINDS, STATUS: STATUS, TASK_STATUS: TASK_STATUS, PERMS: PERMS, SORTS: SORTS,
    dayNumber: dayNumber, toIso: toIso, fmtMD: fmtMD, weekday: weekday, isOffDay: isOffDay, todayNumber: todayNumber,
    deadline: deadline,
    currentStage: currentStage, isDone: isDone, isCancelled: isCancelled, isFinished: isFinished,
    ballsOf: ballsOf, packBall: packBall, resolveBalls: resolveBalls, holds: holds, prioRank: prioRank, parseMilestones: parseMilestones, taskProgress: taskProgress, enrich: enrich,
    filterItems: filterItems, sortItems: sortItems, groupByBall: groupByBall,
    flattenTasks: flattenTasks, groupTasks: groupTasks,
    ganttRange: ganttRange, digestFor: digestFor, validate: validate
  };
});
