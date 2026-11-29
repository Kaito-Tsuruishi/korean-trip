"use strict";

// 復習までの日数。正解するたびに次の段へ進む(計画書 2章の方針2)
const INTERVALS = [1, 3, 7, 14, 30, 60];
const STORE_KEY = "korean-trip-v1";
// 間違えた項目を、同じ回の中で何枚あとに出し直すか
const REQUEUE_GAP = 3;
// この段からは空欄を使わず、全文を自力で言う
const FULL_RECALL_LEVEL = 2;
// おさらい1回で出す会話の数
const PRACTICE_SIZE = 10;
// 通し会話で「言えなかった」がこの数以下なら合格
const EXAM_MISS_LIMIT = 2;
// 採点の演出を見せてから次の会話へ進むまでの時間(ミリ秒)
const FEEDBACK_MS = 560;
// まだ教材が無い場面。旅マップに「準備中」として並べる
const COMING = [];
// 挿絵の無い場面で使う、背景の色(上から下へ)
const SCENE_COLORS = {
  rest: ["#ffcf8a", "#f0764f"],
  stall: ["#3b3470", "#8a3f7a"],
  cvs: ["#9be7c4", "#3aa3b8"],
  cosme: ["#ffc2d6", "#e86a9a"],
  taxi: ["#ffe08a", "#f0a030"],
  chat: ["#b9d4ff", "#6f7fe0"],
};

const app = document.getElementById("app");
const player = new Audio();

let data = null;
let cardById = {};
let sceneById = {};
let state = loadState();
let view = { name: "home" };
let session = null;

// ---------- 日付と保存 ----------

function fmtDate(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function today() {
  return fmtDate(new Date());
}
function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return fmtDate(new Date(y, m - 1, d + n));
}
function shortDate(dateStr) {
  const [, m, d] = dateStr.split("-").map(Number);
  return m + "/" + d;
}
function daysBetween(fromStr, toStr) {
  const [y1, m1, d1] = fromStr.split("-").map(Number);
  const [y2, m2, d2] = toStr.split("-").map(Number);
  return Math.round((new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1)) / 86400000);
}

function loadState() {
  const base = {
    cards: {},
    day: { date: "", newDone: 0, bonus: 0, done: 0 },
    settings: { newPerDay: 5, rate: 1, yomi: true, sfx: true, departure: "" },
    streak: { last: "", count: 0 },
    stamps: {},
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    if (saved && typeof saved === "object") {
      return {
        cards: saved.cards || {},
        day: Object.assign(base.day, saved.day),
        settings: Object.assign(base.settings, saved.settings),
        streak: Object.assign(base.streak, saved.streak),
        stamps: saved.stamps || {},
      };
    }
  } catch (e) {
    console.error("学習記録を読めませんでした", e);
  }
  return base;
}
function saveState() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch (e) {
    // 保存できなくても練習は続ける(容量不足や、保存が禁じられた状態)
    console.error("学習記録を保存できませんでした", e);
  }
}
// 日付が変わっていたら、今日の数え直しをする
function dayState() {
  if (state.day.date !== today()) {
    state.day = { date: today(), newDone: 0, bonus: 0, done: 0 };
  }
  return state.day;
}
// 練習した日が続いている日数。昨日も今日もやっていなければ 0
function streakCount() {
  const s = state.streak;
  if (s.last === today() || s.last === addDays(today(), -1)) return s.count;
  return 0;
}
function touchStreak() {
  const t = today();
  if (state.streak.last === t) return;
  state.streak = { last: t, count: streakCount() + 1 };
}

// ---------- 教材の取り出し ----------

function sceneCards(sceneId) {
  return data.cards.filter((c) => c.scene === sceneId);
}
function sceneLearned(sceneId) {
  return sceneCards(sceneId).filter((c) => state.cards[c.id]).length;
}
function dueCards() {
  const t = today();
  return data.cards
    .filter((c) => state.cards[c.id] && state.cards[c.id].due <= t)
    .sort((a, b) => {
      const da = state.cards[a.id].due;
      const db = state.cards[b.id].due;
      return da < db ? -1 : da > db ? 1 : 0;
    });
}
function newCards() {
  const day = dayState();
  // bonus は「新しい会話を追加」で増やした、今日だけの上乗せ分
  const room = Math.max(0, state.settings.newPerDay + day.bonus - day.newDone);
  return data.cards.filter((c) => !state.cards[c.id]).slice(0, room);
}
function unseenCount() {
  return data.cards.filter((c) => !state.cards[c.id]).length;
}
function learnedCards(sceneId) {
  return data.cards.filter((c) => state.cards[c.id] && (!sceneId || c.scene === sceneId));
}

// ---------- 練習の組み立て ----------

function beginSession(queue, kind, sceneId) {
  const intros = queue.filter((q) => q.mode === "intro").length;
  session = {
    queue,
    kind, // "daily"(今日の練習) / "free"(おさらい) / "exam"(通し会話)
    scene: sceneId || null,
    side: "front",
    replyShown: false,
    blanks: null,
    tries: {},
    done: 0,
    combo: 0,
    misses: 0,
    total: queue.length + intros, // 新しい会話は「紹介」と「思い出す」で2回出る
    busy: false,
    stampEarned: false,
  };
  view = { name: "session" };
  showCurrent();
}

function startSession() {
  const queue = dueCards().map((c) => ({ id: c.id, mode: "review" }));
  for (const c of newCards()) queue.push({ id: c.id, mode: "intro" });
  beginSession(queue, "daily");
}

// 今日の上限を超えて、新しい会話をもう1回分だけ進める
function startMoreNew() {
  dayState().bonus += state.settings.newPerDay;
  saveState();
  startSession();
}

// おさらい: 学習済みの会話を、慣れていないものから。復習の予定は変えない
function startPractice(sceneId) {
  const picked = learnedCards(sceneId)
    .map((c) => ({ c, key: state.cards[c.id].level + Math.random() }))
    .sort((a, b) => a.key - b.key)
    .slice(0, PRACTICE_SIZE);
  beginSession(picked.map(({ c }) => ({ id: c.id, mode: "free" })), "free", sceneId);
}

// 通し会話: その場面の会話を順番どおりに、空欄なしで全部言う。復習の予定は変えない
function startExam(sceneId) {
  beginSession(sceneCards(sceneId).map((c) => ({ id: c.id, mode: "exam" })), "exam", sceneId);
}

function requeue(item) {
  session.queue.splice(Math.min(REQUEUE_GAP, session.queue.length), 0, item);
}

function finishIntro() {
  const item = session.queue.shift();
  requeue({ id: item.id, mode: "recall" });
  showCurrent();
}

// result: "ok"(言えた) / "mid"(あやしい) / "ng"(言えなかった)
function grade(result) {
  const item = session.queue.shift();
  const t = today();
  const st = state.cards[item.id];
  // 出題した回数。空欄の位置をずらすのに使う
  const reps = ((st && st.reps) || 0) + 1;
  session.tries[item.id] = (session.tries[item.id] || 0) + 1;
  if (result === "ok") session.combo += 1;
  else if (result === "ng") session.combo = 0;
  touchStreak();
  const day = dayState();

  if (item.mode === "free") {
    // おさらいは記録を変えない。言えなかったものだけ、少しあとにもう一度出す
    if (result === "ng") requeue({ id: item.id, mode: "free" });
    else session.done += 1;
  } else if (item.mode === "exam") {
    // 通し会話は試験なので出し直さず、言えなかった数だけ数える
    if (result === "ng") session.misses += 1;
    session.done += 1;
  } else if (result === "ng") {
    if (item.mode === "recall") {
      requeue({ id: item.id, mode: "recall" });
    } else {
      // 今日のうちにもう一度出す。途中でやめても明日以降に残るよう、期日は今日のままにする。
      // lapse は「言えなかった」の印。次に言えたとき、間隔を伸ばさず翌日に出すために残す
      state.cards[item.id] = { level: 0, due: t, reps, lapse: true };
      requeue({ id: item.id, mode: "retry" });
    }
  } else {
    if (item.mode === "recall") {
      state.cards[item.id] = { level: 0, due: addDays(t, INTERVALS[0]), reps: session.tries[item.id] };
      day.newDone += 1;
    } else if (item.mode === "retry" || st.lapse) {
      // 言えなかった会話は、出し直しで言えても(やめて始め直した場合も)翌日にもう一度出す
      state.cards[item.id] = { level: 0, due: addDays(t, INTERVALS[0]), reps };
    } else {
      const level = result === "ok" ? Math.min(st.level + 1, INTERVALS.length - 1) : st.level;
      state.cards[item.id] = { level, due: addDays(t, INTERVALS[level]), reps };
    }
    day.done += 1;
    session.done += 1;
  }
  saveState();

  // 採点の手応えを少し見せてから次へ進む
  showToast(result);
  sfx(result);
  session.busy = true;
  const current = session;
  setTimeout(() => {
    if (session !== current) return; // 待っている間にやめた
    session.busy = false;
    showCurrent();
  }, FEEDBACK_MS);
}

function showCurrent() {
  session.side = "front";
  session.replyShown = false;
  const item = session.queue[0];
  if (!item) {
    finishSession();
    return;
  }
  const card = cardById[item.id];
  session.blanks = item.mode === "intro" ? null : blanksFor(card, item);
  render();
  // 店員から話しかけられる会話と、新しい会話の紹介は、最初のセリフを自動で流す
  if (item.mode === "intro" || card.first === "clerk") play(card.lines[0].audio);
}

function finishSession() {
  if (session.kind === "exam" && session.misses <= EXAM_MISS_LIMIT && !state.stamps[session.scene]) {
    state.stamps[session.scene] = today();
    session.stampEarned = true;
    saveState();
  }
  render();
  sfx(session.kind === "exam" && session.misses > EXAM_MISS_LIMIT ? "mid" : "fanfare");
}

function reveal() {
  session.side = "back";
  render();
  const card = cardById[session.queue[0].id];
  play(card.lines.find((l) => l.who === "me").audio);
}

// 色分けの印を外した、素の文
function plain(text) {
  return text.replace(/\[([^\]]+)\]\{\w\}/g, "$1");
}

function chunkCount(text) {
  return (text.match(/\[[^\]]+\]\{\w\}/g) || []).length;
}

// 慣れに応じて空欄の数を決める。0段目は1語、1段目は半分、2段目からは空欄なし(全文を自力で言う)
function blanksFor(card, item) {
  if (item.mode === "exam") return null;
  const st = state.cards[item.id];
  const level = item.mode === "review" || item.mode === "free" ? st.level : 0;
  if (level >= FULL_RECALL_LEVEL) return null;
  const n = chunkCount(card.lines.find((l) => l.who === "me").ko);
  const count = level === 0 ? 1 : Math.ceil(n / 2);
  // 出すたびに空欄の位置をずらし、どの語も試されるようにする
  const start = ((st && st.reps) || 0) + (session.tries[item.id] || 0);
  const set = new Set();
  for (let i = 0; i < count; i += 1) set.add((start + i) % n);
  return set;
}

// ---------- 音 ----------

function play(file) {
  player.pause();
  player.src = "audio/" + file;
  // 音声を入れ替えると速さが既定値に戻るブラウザがあるので、既定値も合わせておく
  player.defaultPlaybackRate = state.settings.rate;
  player.playbackRate = state.settings.rate;
  player.play().catch(() => {
    // 自動再生が止められた場合は、再生ボタンを押してもらう
  });
}

let audioCtx = null;
const SFX = {
  ok: { notes: [660, 880], step: 0.09, type: "sine" },
  mid: { notes: [520], step: 0.12, type: "sine" },
  ng: { notes: [300, 230], step: 0.13, type: "triangle" },
  fanfare: { notes: [523, 659, 784, 1047], step: 0.11, type: "sine" },
};
// 短い効果音を、その場で合成して鳴らす(音声ファイルは使わない)
function sfx(name) {
  if (!state.settings.sfx) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx = audioCtx || new Ctx();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const { notes, step, type } = SFX[name];
    const t0 = audioCtx.currentTime;
    notes.forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.07, t0 + i * step);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + i * step + step * 1.8);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0 + i * step);
      osc.stop(t0 + i * step + step * 1.9);
    });
  } catch (e) {
    console.error("効果音を鳴らせませんでした", e);
  }
}

const TOAST = { ok: "言えた!", mid: "もう少し", ng: "あとでもう一度" };
function showToast(result) {
  document.querySelectorAll(".toast").forEach((el) => el.remove());
  const el = document.createElement("div");
  el.className = "toast " + result;
  const combo = result === "ok" && session.combo >= 2 ? `<small>${session.combo}連続</small>` : "";
  el.innerHTML = `<b>${TOAST[result]}</b>${combo}`;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), FEEDBACK_MS + 200);
}

// ---------- 表示の部品 ----------

function esc(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

// "[네 잔]{b}" のような印を、色付きの語に変える。
// yomiParts を渡すと、各語のすぐ下にその語の読みを添える(語と同じ順)
// blanks(語の番号の集合)を渡すと、その語を空欄にする。wasBlank は答え合わせで「空欄だった語」に印を付ける
function linked(text, yomiParts, blanks, wasBlank) {
  const re = /\[([^\]]+)\]\{(\w)\}/g;
  let out = "";
  let last = 0;
  let i = 0;
  let m;
  while ((m = re.exec(text))) {
    out += esc(text.slice(last, m.index));
    if (blanks && blanks.has(i)) {
      out += `<span class="lk lk-${m[2]} blank" data-k="${m[2]}" role="button" tabindex="0" aria-label="空欄"><span class="w">?</span></span>`;
    } else {
      const yo = yomiParts && yomiParts[i] ? `<span class="yo" lang="ja">${esc(yomiParts[i])}</span>` : "";
      const mark = wasBlank && wasBlank.has(i) ? " was-blank" : "";
      out += `<span class="lk lk-${m[2]}${yo ? " has-yo" : ""}${mark}" data-k="${m[2]}" role="button" tabindex="0"><span class="w">${esc(m[1])}</span>${yo}</span>`;
    }
    last = re.lastIndex;
    i += 1;
  }
  return out + esc(text.slice(last));
}

// 話す人の呼び名と顔。相手は場面で変わる(店員、運転手、現地の人)。起動時に各セリフへ付ける
const ME = { label: "あなた", face: "🙋" };
const PARTNER = { label: "店員", face: "🧑‍🍳" };

function bubble(line, opts = {}) {
  const playBtn = `<button class="play" data-act="play" data-audio="${esc(line.audio)}" aria-label="${esc(line.label)}のセリフを聞く">▶ 聞く</button>`;
  const face = `<span class="face" aria-hidden="true">${esc(line.face)}</span>`;
  if (opts.hidden) {
    return `<div class="row-talk ${line.who}">${face}<div class="bubble ${line.who} hidden-text">
      <div class="who"><span>${esc(line.label)}</span>${playBtn}</div>
      <div class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
      <div class="placeholder">${esc(opts.hidden)}</div>
    </div></div>`;
  }
  const yomiParts = state.settings.yomi && line.yomi ? line.yomi.split("|") : null;
  // 空欄を出している間は、答えが分かってしまう音声ボタンと漢字のメモを隠す
  const cloze = Boolean(opts.blanks);
  const note = line.note && !cloze ? `<div class="note">漢字語: ${esc(line.note)}</div>` : "";
  return `<div class="row-talk ${line.who}">${face}<div class="bubble ${line.who}">
    <div class="who"><span>${esc(line.label)}</span>${cloze ? '<span class="turn">あなたの番</span>' : playBtn}</div>
    <div class="ko with-chips${yomiParts ? " with-yo" : ""}" lang="ko">${linked(line.ko, yomiParts, opts.blanks, opts.wasBlank)}</div>
    <div class="ja">${linked(line.ja)}</div>
    ${note}
  </div></div>`;
}

function cuePanel(card) {
  const label = card.first === "clerk" ? "状況" : "言うこと";
  return `<div class="cue"><span class="cue-label">${label}</span>${esc(card.cue)}</div>`;
}

// 場面ごとの挿絵。色は絵として固定する
function sceneArt(sceneId) {
  if (sceneId === "cafe") {
    return `<svg class="art" viewBox="0 0 360 110" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><linearGradient id="g-cafe" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd8a8"/><stop offset="1" stop-color="#ff9f80"/></linearGradient></defs>
      <rect width="360" height="110" fill="url(#g-cafe)"/>
      <rect x="62" y="14" width="88" height="54" rx="6" fill="#3a2a35"/>
      <text x="106" y="38" text-anchor="middle" font-size="17" font-weight="700" fill="#ffe9c9">카페</text>
      <rect x="76" y="46" width="60" height="3" rx="1.5" fill="#ffb38a"/><rect x="76" y="54" width="40" height="3" rx="1.5" fill="#ffb38a"/>
      <g stroke="#3a2a35" stroke-width="2"><line x1="170" y1="0" x2="170" y2="22"/><line x1="230" y1="0" x2="230" y2="30"/><line x1="290" y1="0" x2="290" y2="20"/></g>
      <g fill="#fff4dc"><circle cx="170" cy="28" r="8"/><circle cx="230" cy="36" r="8"/><circle cx="290" cy="26" r="8"/></g>
      <rect x="0" y="78" width="360" height="32" fill="#7a4a3a"/><rect x="0" y="74" width="360" height="7" fill="#a86a4f"/>
      <g transform="translate(196 44)"><path d="M6 -6 q4 -6 0 -12 M16 -6 q4 -6 0 -12" stroke="#fff" stroke-width="2.5" fill="none" stroke-linecap="round" opacity="0.85"/>
        <rect x="0" y="0" width="24" height="30" rx="5" fill="#fff"/><path d="M24 8 h6 a6 6 0 0 1 0 12 h-6" fill="none" stroke="#fff" stroke-width="4"/><rect x="0" y="12" width="24" height="7" fill="#e85d4a"/></g>
      <g transform="translate(316 40)"><rect x="-9" y="20" width="18" height="16" rx="3" fill="#3a2a35"/><ellipse cx="-8" cy="10" rx="8" ry="13" fill="#2f8f6b"/><ellipse cx="8" cy="8" rx="8" ry="14" fill="#3aa57c"/></g>
    </svg>`;
  }
  if (sceneId === "num") {
    const tiles = [["하나", "#ffd166"], ["둘", "#ff8fa3"], ["셋", "#9be7c4"], ["넷", "#b9a6ff"]]
      .map(([t, c], i) => `<g transform="translate(${44 + i * 74} 26)"><rect width="58" height="58" rx="12" fill="${c}"/><text x="29" y="27" text-anchor="middle" font-size="19" font-weight="700" fill="#2a2433">${i + 1}</text><text x="29" y="46" text-anchor="middle" font-size="13" fill="#2a2433">${t}</text></g>`)
      .join("");
    return `<svg class="art" viewBox="0 0 360 110" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><linearGradient id="g-num" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2f6f8f"/><stop offset="1" stop-color="#3b4a9c"/></linearGradient></defs>
      <rect width="360" height="110" fill="url(#g-num)"/>
      <circle cx="20" cy="96" r="40" fill="#ffffff" opacity="0.08"/><circle cx="340" cy="10" r="52" fill="#ffffff" opacity="0.08"/>
      ${tiles}
    </svg>`;
  }
  // ほかの場面は、色の背景に場面の絵文字を並べる
  const [top, bottom] = SCENE_COLORS[sceneId] || ["#8a6fc0", "#5b3a82"];
  const icon = sceneById[sceneId] ? sceneById[sceneId].icon : "";
  const icons = [[150, 62, 44, 0.95], [228, 46, 30, 0.6], [290, 78, 36, 0.75], [336, 34, 22, 0.5]]
    .map(([x, y, size, o]) => `<text x="${x}" y="${y}" font-size="${size}" opacity="${o}">${icon}</text>`)
    .join("");
  return `<svg class="art" viewBox="0 0 360 110" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id="g-${sceneId}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs>
    <rect width="360" height="110" fill="url(#g-${sceneId})"/>
    <circle cx="40" cy="100" r="46" fill="#ffffff" opacity="0.12"/><circle cx="320" cy="0" r="60" fill="#ffffff" opacity="0.12"/>
    ${icons}
  </svg>`;
}

// 進み具合の輪
function ring(pct, inner, size) {
  const r = 42;
  const len = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, pct));
  return `<span class="ring" style="width:${size}px;height:${size}px">
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle class="ring-bg" cx="50" cy="50" r="${r}"/>
      <circle class="ring-fg" cx="50" cy="50" r="${r}" stroke-dasharray="${len}" stroke-dashoffset="${len * (1 - p)}" transform="rotate(-90 50 50)"/>
    </svg><span class="ring-in">${inner}</span></span>`;
}

function departureText() {
  const dep = state.settings.departure;
  if (!dep) return `<button class="hero-link" data-act="settings">出発日を決める →</button>`;
  const n = daysBetween(today(), dep);
  if (n > 0) return `<span class="countdown">✈️ 出発まで あと <b>${n}</b> 日</span>`;
  if (n === 0) return `<span class="countdown">✈️ <b>今日</b>出発!</span>`;
  return `<span class="countdown">✈️ おかえりなさい</span>`;
}

// 今日の分とは別に続けるためのボタン
function moreButtons() {
  const nothing = dueCards().length + newCards().length === 0;
  const practice = learnedCards().length > 0 ? '<button class="ghost wide" data-act="practice">🔁 おさらいする</button>' : "";
  const more =
    nothing && unseenCount() > 0
      ? `<button class="ghost wide" data-act="more-new">➕ 新しい会話を追加で進める(${Math.min(state.settings.newPerDay, unseenCount())}組)</button>`
      : "";
  return practice + more;
}

function stampHtml(scene) {
  const date = state.stamps[scene.id];
  if (!date) return `<div class="stamp empty"><span>${scene.icon}</span><small>${esc(scene.name)}</small></div>`;
  return `<div class="stamp earned"><span>${scene.icon}</span><b>${esc(scene.name)}</b><small>${shortDate(date)} 合格</small></div>`;
}

// ---------- 画面 ----------

function renderHome() {
  const due = dueCards().length;
  const fresh = newCards().length;
  const day = dayState();
  const remaining = due + fresh;
  const nothing = remaining === 0;
  const learned = learnedCards().length;
  const total = data.cards.length;
  const streak = streakCount();
  const pct = day.done + remaining === 0 ? 0 : day.done / (day.done + remaining);
  const ringInner = nothing && day.done > 0 ? "<b>✓</b><small>完了</small>" : `<b>${remaining}</b><small>残り</small>`;

  const spots = data.scenes
    .map((s, i) => {
      const n = sceneCards(s.id).length;
      const got = sceneLearned(s.id);
      const stamped = Boolean(state.stamps[s.id]);
      return `<button class="spot ${i % 2 ? "shift" : ""}${stamped ? " stamped" : ""}" data-act="scene" data-scene="${s.id}">
        ${ring(n ? got / n : 0, `<span class="spot-icon">${s.icon}</span>`, 64)}
        <span class="spot-text"><b>${esc(s.name)}</b><small>${got}/${n} 組${stamped ? "・合格" : ""}</small></span>
        <span class="spot-go" aria-hidden="true">›</span>
      </button>`;
    })
    .join("");
  const coming = COMING.map(
    ([icon, name], i) => `<div class="spot locked ${(data.scenes.length + i) % 2 ? "shift" : ""}">
      <span class="ring" style="width:64px;height:64px"><span class="ring-in"><span class="spot-icon">${icon}</span></span></span>
      <span class="spot-text"><b>${name}</b><small>準備中</small></span>
    </div>`
  ).join("");

  app.innerHTML = `
    <header class="hero">
      <div class="hero-top">
        <div><p class="hero-kicker">여행 한국어</p><h1>旅の韓国語</h1></div>
        <button class="icon-btn" data-act="settings" aria-label="設定">⚙</button>
      </div>
      <div class="hero-main">
        ${ring(pct, ringInner, 104)}
        <div class="hero-side">
          ${departureText()}
          <span class="streak">🔥 <b>${streak}</b> 日連続</span>
          <span class="hero-sub">復習 ${due}・新しい会話 ${fresh}</span>
        </div>
      </div>
      ${nothing ? '<p class="hero-done">今日の分は終わりました。続けたいときは下から。</p>' : '<button class="primary wide" data-act="start">今日の練習を始める</button>'}
      ${moreButtons()}
    </header>

    <section>
      <h2>旅のルート <small>${learned}/${total} 組</small></h2>
      <div class="map">${spots}${coming}
        <div class="spot goal"><span class="ring" style="width:64px;height:64px"><span class="ring-in"><span class="spot-icon">✈️</span></span></span>
        <span class="spot-text"><b>韓国へ出発</b><small>${state.settings.departure ? shortDate(state.settings.departure) : "出発日は未設定"}</small></span></div>
      </div>
    </section>

    <section>
      <h2>スタンプ帳</h2>
      <p class="muted">場面の会話を全部覚えて「通し会話」に合格すると、スタンプがもらえます。</p>
      <div class="stamps">${data.scenes.map(stampHtml).join("")}</div>
    </section>`;
}

function renderScene() {
  const scene = sceneById[view.scene];
  const cards = sceneCards(scene.id);
  const got = sceneLearned(scene.id);
  const left = cards.length - got;
  // 振り返り用の一覧。1会話を1行にまとめ、押した会話だけ開く
  const filter = view.filter || "all";
  const kindOf = (c) => {
    const st = state.cards[c.id];
    if (!st) return "unseen";
    return st.level === 0 ? "weak" : "known";
  };
  const counts = { all: cards.length, weak: 0, known: 0, unseen: 0 };
  cards.forEach((c) => { counts[kindOf(c)] += 1; });
  const FILTERS = [["all", "すべて"], ["weak", "練習中"], ["known", "覚えた"], ["unseen", "まだ"]];
  const tabs = FILTERS.map(
    ([key, label]) => `<button class="tab${filter === key ? " on" : ""}" data-act="filter" data-filter="${key}" aria-pressed="${filter === key}">${label} ${counts[key]}</button>`
  ).join("");
  const MARK = { weak: "練習中", known: "覚えた", unseen: "まだ" };
  const shown = cards.filter((c) => filter === "all" || kindOf(c) === filter);
  const items = shown
    .map((c) => {
      const me = c.lines.find((l) => l.who === "me");
      const kind = kindOf(c);
      const st = state.cards[c.id];
      return `<details class="conv ${kind}" name="conv">
        <summary>
          <span class="conv-text"><b>${esc(plain(me.ja))}</b><span lang="ko">${esc(plain(me.ko))}</span></span>
          <span class="conv-side"><span class="tag ${kind}">${MARK[kind]}</span>
            <button class="play" data-act="play" data-audio="${esc(me.audio)}" aria-label="このセリフを聞く">▶</button></span>
        </summary>
        <div class="conv-body">
          <p class="muted">${esc(c.cue)}${st ? "・次の復習 " + shortDate(st.due) : ""}</p>
          <div class="talk">${c.lines.map((l) => bubble(l)).join("")}</div>
        </div>
      </details>`;
    })
    .join("");
  app.innerHTML = `
    <div class="banner tall">${sceneArt(scene.id)}
      <button class="banner-back" data-act="home" aria-label="ホームへ戻る">‹</button>
      <div class="banner-title"><span>${scene.icon}</span><h1>${esc(scene.name)}</h1></div>
    </div>
    <div class="panel">
      <div class="row"><span><b>${got}</b> / ${cards.length} 組を学習</span>${state.stamps[scene.id] ? '<span class="tag gold">通し会話 合格</span>' : ""}</div>
      <div class="bar"><i style="width:${cards.length ? (got / cards.length) * 100 : 0}%"></i></div>
      <button class="ghost wide" data-act="practice" data-scene="${scene.id}"${got ? "" : " disabled"}>🔁 この場面をおさらい</button>
      <button class="primary wide" data-act="exam" data-scene="${scene.id}"${left || !cards.length ? " disabled" : ""}>🎯 通し会話に挑戦</button>
      <p class="muted">${left ? `あと ${left} 組覚えると、通し会話に挑戦できます。` : `全部の会話を、空欄なしで順番に言います。「言えなかった」が${EXAM_MISS_LIMIT}回以下なら合格です。`}</p>
    </div>
    <h2>この場面の会話</h2>
    <p class="muted">あなたが言うセリフの一覧です。行を押すと、${esc(scene.partner || PARTNER.label)}とのやり取りが開きます。</p>
    <div class="tabs">${tabs}</div>
    <div class="convs">${items || '<p class="muted center">この分類の会話はありません。</p>'}</div>`;
}

function renderSettings() {
  const s = state.settings;
  const opt = (value, label, current) => `<option value="${value}"${String(value) === String(current) ? " selected" : ""}>${label}</option>`;
  app.innerHTML = `
    <div class="topbar"><button class="link" data-act="home">‹ ホーム</button></div>
    <h1>設定</h1>
    <div class="panel">
      <label class="row"><span>出発日</span><input type="date" data-set="departure" value="${esc(s.departure)}"></label>
      <label class="row"><span>1日の新しい会話</span>
        <select data-set="newPerDay">${[3, 5, 8, 10].map((n) => opt(n, n + "組", s.newPerDay)).join("")}</select></label>
      <label class="row"><span>音声の速さ</span>
        <select data-set="rate">${[[0.7, "ゆっくり"], [0.85, "やや遅め"], [1, "ふつう"]].map(([v, l]) => opt(v, l, s.rate)).join("")}</select></label>
      <label class="row"><span>カタカナの読み</span>
        <select data-set="yomi">${opt("true", "表示する", s.yomi)}${opt("false", "隠す", s.yomi)}</select></label>
      <label class="row"><span>効果音</span>
        <select data-set="sfx">${opt("true", "鳴らす", s.sfx)}${opt("false", "鳴らさない", s.sfx)}</select></label>
    </div>
    <div class="panel">
      <div class="row"><span>オフライン用の音声</span><span class="muted" id="offline-status">${esc(offlineText())}</span></div>
      <p class="muted">「保存済み」になれば、電波が無い所でも練習できます。iPhone では、共有ボタンから「ホーム画面に追加」して使ってください。追加しないと、しばらく開かないうちに学習記録が消えることがあります。</p>
    </div>
    <div class="panel">
      <p class="muted">学習記録、スタンプ、連続日数をすべて消します。</p>
      <button class="danger wide" data-act="reset">学習記録を消す</button>
    </div>`;
}

function renderDone() {
  const kindName = { daily: "今日の練習", free: "おさらい", exam: "通し会話" }[session.kind];
  let head = `<div class="done-emoji">🎉</div><h1>おつかれさまでした</h1><p>${kindName}は終わりです。${session.done}組の会話を練習しました。</p>`;
  if (session.kind === "exam") {
    const scene = sceneById[session.scene];
    const pass = session.misses <= EXAM_MISS_LIMIT;
    head = pass
      ? `<div class="stamp earned big${session.stampEarned ? " thud" : ""}"><span>${scene.icon}</span><b>${esc(scene.name)}</b><small>合格</small></div>
         <h1>通し会話、合格!</h1><p>「言えなかった」は ${session.misses} 回でした。${session.stampEarned ? "スタンプ帳に押しました。" : ""}</p>`
      : `<div class="done-emoji">💪</div><h1>あと少し</h1><p>「言えなかった」が ${session.misses} 回でした。${EXAM_MISS_LIMIT} 回以下で合格です。おさらいしてから、もう一度挑戦できます。</p>`;
  }
  const confetti = session.kind !== "exam" || session.misses <= EXAM_MISS_LIMIT
    ? `<div class="confetti" aria-hidden="true">${Array.from({ length: 14 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${(i % 5) * 0.12}s;--c:var(--lk-${"abcde"[i % 5]}-line)"></i>`).join("")}</div>`
    : "";
  app.innerHTML = `${confetti}
    <div class="done">${head}
      <p class="streak-line">🔥 <b>${streakCount()}</b> 日連続</p>
    </div>
    <div class="panel">
      <p class="muted">間隔を空けた方が長く覚えていられますが、続けたいときは下から練習できます。</p>
      ${moreButtons()}
    </div>
    <button class="primary wide" data-act="home">ホームへ</button>`;
}

function renderSession() {
  const item = session.queue[0];
  if (!item) {
    renderDone();
    return;
  }
  const card = cardById[item.id];
  const scene = sceneById[card.scene];
  // 残りの手数。新しい会話は、紹介のあとに「思い出す」がもう1回ある
  const remaining = session.queue.length + session.queue.filter((q) => q.mode === "intro").length;
  const pct = Math.max(0, Math.min(1, 1 - remaining / session.total));
  const kindLabel = { daily: "", free: "おさらい・", exam: "通し会話・" }[session.kind];
  const combo = session.combo >= 2 ? `<span class="combo">🔥 ${session.combo}連続</span>` : "";
  const top = `<div class="banner">${sceneArt(card.scene)}
      <button class="banner-back" data-act="home" aria-label="やめてホームへ戻る">✕</button>
      <div class="banner-info"><span class="pill">${scene.icon} ${kindLabel}${esc(scene.name)}</span>${combo}</div>
    </div>
    <div class="bar thin" role="progressbar" aria-label="進み具合" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct * 100)}"><i style="width:${pct * 100}%"></i></div>`;

  if (item.mode === "intro") {
    app.innerHTML = `${top}
      <p class="badge-new">✨ 新しい会話</p>
      ${cuePanel(card)}
      <div class="talk stage">${card.lines.map((l) => bubble(l)).join("")}</div>
      <p class="muted">音声を聞いて、声に出してまねしてください。このあと、一部を空欄にした問題として出ます。同じ色の語は同じ意味です。</p>
      <div class="spacer"></div>
      <div class="bottom"><button class="primary wide" data-act="intro-next">次へ</button></div>`;
    return;
  }

  const [first, second] = card.lines;
  const blanks = session.blanks;
  if (session.side === "front" && blanks) {
    // 空欄の問題: 店員のセリフは文字で見せ、自分のセリフの一部だけを思い出す
    const talk = card.first === "clerk" ? bubble(first) + bubble(second, { blanks }) : bubble(first, { blanks });
    app.innerHTML = `${top}
      ${cuePanel(card)}
      <div class="talk stage">${talk}</div>
      <p class="muted">「?」に入る韓国語を、声に出して言ってみてください。下の日本語で、同じ色の語が答えの意味です。</p>
      <div class="spacer"></div>
      <div class="bottom"><button class="primary wide" data-act="reveal">答えを見る</button></div>`;
    return;
  }
  if (session.side === "front") {
    const lead = card.first === "clerk" ? `<div class="talk stage">${bubble(first, { hidden: `${first.label}が話しかけています。聞いて、意味を考えてください。` })}</div>` : "";
    app.innerHTML = `${top}
      ${lead}
      ${cuePanel(card)}
      <p class="muted">韓国語で、声に出して言ってみてください。</p>
      <div class="spacer"></div>
      <div class="bottom"><button class="primary wide" data-act="reveal">答えを見る</button></div>`;
    return;
  }

  // 自分から話しかける会話では、店員の返事を聞き取ってから意味を見る
  const hideReply = card.first === "me" && !session.replyShown;
  const reply = hideReply ? bubble(second, { hidden: `${second.label}の返事です。聞いて、意味を考えてください。` }) : bubble(second);
  const mark = (line) => bubble(line, line.who === "me" && blanks ? { wasBlank: blanks } : {});
  app.innerHTML = `${top}
    ${cuePanel(card)}
    <div class="talk answer">${mark(first)}${hideReply ? reply : mark(second)}</div>
    ${hideReply ? '<button class="ghost wide" data-act="show-reply">返事の意味を見る</button>' : ""}
    <div class="spacer"></div>
    <div class="bottom">
      <p class="muted center">声に出して言えましたか。</p>
      <div class="grades">
        <button class="ng" data-act="grade" data-g="ng"><span>😵</span>言えなかった</button>
        <button class="mid" data-act="grade" data-g="mid"><span>🤔</span>あやしい</button>
        <button class="ok" data-act="grade" data-g="ok"><span>😄</span>言えた</button>
      </div>
    </div>`;
}

function render() {
  if (view.name === "session") renderSession();
  else if (view.name === "scene") renderScene();
  else if (view.name === "settings") renderSettings();
  else renderHome();
  window.scrollTo(0, 0);
}

function goHome() {
  player.pause();
  session = null;
  view = { name: "home" };
  render();
}

// ---------- 操作 ----------

app.addEventListener("click", (e) => {
  // 色付きの語: 同じ吹き出しの中で、対応する語だけを目立たせる
  const lk = e.target.closest(".lk");
  if (lk) {
    const box = lk.closest(".bubble");
    const wasHot = lk.classList.contains("hot");
    box.querySelectorAll(".lk.hot").forEach((el) => el.classList.remove("hot"));
    if (!wasHot) box.querySelectorAll(`.lk[data-k="${lk.dataset.k}"]`).forEach((el) => el.classList.add("hot"));
    box.classList.toggle("dim", !wasHot);
    return;
  }
  const btn = e.target.closest("[data-act]");
  if (!btn || btn.disabled) return;
  const act = btn.dataset.act;
  // 採点の演出中は、次の操作を受け付けない(やめる操作だけ通す)
  if (session && session.busy && act !== "home") return;

  if (act === "play") {
    // 一覧の行の中にある再生ボタンでは、行が開閉しないようにする
    e.preventDefault();
    play(btn.dataset.audio);
  } else if (act === "filter") {
    view.filter = btn.dataset.filter;
    const y = window.scrollY;
    renderScene();
    window.scrollTo(0, y);
  } else if (act === "start") startSession();
  else if (act === "practice") startPractice(btn.dataset.scene);
  else if (act === "more-new") startMoreNew();
  else if (act === "exam") startExam(btn.dataset.scene);
  else if (act === "reveal") reveal();
  else if (act === "intro-next") finishIntro();
  else if (act === "grade") grade(btn.dataset.g);
  else if (act === "show-reply") {
    session.replyShown = true;
    const y = window.scrollY;
    renderSession();
    window.scrollTo(0, y);
  } else if (act === "scene") {
    view = { name: "scene", scene: btn.dataset.scene };
    render();
  } else if (act === "settings") {
    view = { name: "settings" };
    render();
  } else if (act === "home") {
    goHome();
  } else if (act === "reset") {
    if (confirm("学習記録、スタンプ、連続日数をすべて消します。元に戻せません。消しますか?")) {
      state.cards = {};
      state.stamps = {};
      state.streak = { last: "", count: 0 };
      state.day = { date: today(), newDone: 0, bonus: 0, done: 0 };
      saveState();
      goHome();
    }
  }
});

// 色付きの語は、キーボードの Enter とスペースでも押せるようにする
app.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.classList && e.target.classList.contains("lk")) {
    e.preventDefault();
    e.target.click();
  }
});

app.addEventListener("change", (e) => {
  const key = e.target.dataset.set;
  if (!key) return;
  const v = e.target.value;
  if (key === "yomi" || key === "sfx") state.settings[key] = v === "true";
  else if (key === "departure") state.settings[key] = v;
  else state.settings[key] = Number(v);
  saveState();
});

// ---------- オフライン対応 ----------

const AUDIO_CACHE = "audio-v1"; // sw.js と同じ名前にする
const offline = { supported: false, have: 0, total: 0, failed: false, done: false };

function offlineText() {
  if (!offline.supported) return "準備中、またはこの環境では使えません";
  if (!offline.done) return `保存中 ${offline.have}/${offline.total}`;
  if (offline.failed) return `一部だけ保存 ${offline.have}/${offline.total}(開き直すと続きを保存します)`;
  return `保存済み ${offline.have}/${offline.total}`;
}
function updateOfflineRow() {
  const el = document.getElementById("offline-status");
  if (el) el.textContent = offlineText();
}

// サービスワーカーを登録し、全部の音声を端末に保存する。旅行中に電波が無くても練習できるようにするため
async function setupOffline() {
  if (!("serviceWorker" in navigator) || !window.caches) return;
  try {
    await navigator.serviceWorker.register("sw.js");
    await navigator.serviceWorker.ready;
  } catch (e) {
    console.error("オフライン対応を始められませんでした", e);
    return;
  }
  const files = [...new Set(data.cards.flatMap((c) => c.lines.map((l) => l.audio)))];
  offline.supported = true;
  offline.total = files.length;
  updateOfflineRow();
  const cache = await caches.open(AUDIO_CACHE);
  for (const file of files) {
    // sw.js は完全な URL を鍵にして探すので、同じ形で保存する
    const url = new URL("audio/" + file, location.href).href;
    try {
      if (!(await cache.match(url))) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(String(res.status));
        await cache.put(url, res);
      }
      offline.have += 1;
    } catch (e) {
      offline.failed = true;
    }
    updateOfflineRow();
  }
  offline.done = true;
  updateOfflineRow();
}

// ---------- 起動 ----------

fetch("data.json")
  .then((r) => {
    if (!r.ok) throw new Error("data.json: " + r.status);
    return r.json();
  })
  .then((d) => {
    data = d;
    cardById = Object.fromEntries(d.cards.map((c) => [c.id, c]));
    // アイコンは画面のあちこちに HTML として入れるので、読み込み時に一度だけエスケープしておく
    for (const s of d.scenes) s.icon = esc(s.icon || "");
    sceneById = Object.fromEntries(d.scenes.map((s) => [s.id, s]));
    for (const card of d.cards) {
      const scene = sceneById[card.scene];
      for (const line of card.lines) {
        const who = line.who === "me" ? ME : { label: scene.partner || PARTNER.label, face: scene.face || PARTNER.face };
        line.label = who.label;
        line.face = who.face;
      }
    }
    render();
    setupOffline();
  })
  .catch((err) => {
    console.error(err);
    app.innerHTML = `<div class="panel"><p>教材を読み込めませんでした。</p><p class="muted">${esc(err.message)}</p></div>`;
  });
