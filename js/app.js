const STORAGE_KEY = "hajimete_ai_state_v1";

// アクセス計測（GoatCounter / Cookieなし）
// 再開用URL（?s=...）には回答の記録が入るため、配布のcount.jsは使わず、
// ページ名・来た元のサイト・Xなどの目印（ref、campaign）だけを送る
const COUNT_URL = "https://kimagurenayatsu.goatcounter.com/count";
const TRACK_PARAMS = ["ref", "campaign"];
const countedEvents = new Set();

function sendCount(params) {
  try {
    if (window.location.hostname !== "kimagurenayatsu.github.io") return;
    if (navigator.webdriver) return;
    let off = false; // 作者の端末は数えない（AI道具箱の ?count=off で印を付ける）
    try { off = localStorage.getItem("skipgc") === "t"; } catch (e) { /* 読めないときは、ふつうに数える */ }
    if (off) return;
    const url = new URL(COUNT_URL);
    Object.entries(params).forEach(([key, value]) => { if (value) url.searchParams.set(key, value); });
    url.searchParams.set("rnd", Math.random().toString(36).slice(2));
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.src = url.toString();
  } catch (_) {} // 計測できなくても、そのまま学べるようにする
}

function countVisit() {
  const now = new URLSearchParams(window.location.search);
  const tags = new URLSearchParams();
  TRACK_PARAMS.forEach((key) => { if (now.get(key)) tags.set(key, now.get(key)); });
  let from = "";
  try {
    const ref = new URL(document.referrer);
    if (ref.origin !== window.location.origin) from = ref.origin + ref.pathname;
  } catch (_) {}
  sendCount({ p: "/hajimete-ai", t: "はじめてのAI", r: from, q: tags.toString() ? "?" + tags : "" });
}

function countEvent(name, title) {
  if (countedEvents.has(name)) return;
  countedEvents.add(name);
  sendCount({ p: name, t: title, e: "true" });
}

function initialState() {
  return {
    phase: "survey", // "survey" | "skip-choice" | "lesson"
    answers: { q1: null, q2: null, q3: null, priority: null },
    skippedIds: [],
    lessonIndex: 0,
    screenIndex: 0,
    checkedItems: {},
    quizAnswers: {},
    gaveUp: {},
    openDetails: {}
  };
}

const state = initialState();

let data = { lessons: [], services: [], survey: { questions: [] } };

// 手伝ってほしいこと（q2）と、ふだん使うもの（q3）ごとの相性。10がいちばん合う
const USE_FIT = {
  A: { chatgpt: 10, gemini: 9 },
  B: { claude: 10, chatgpt: 7, gemini: 5 },
  C: { chatgpt: 10, gemini: 9, copilot: 8 }, // Copilotが1位になるのは、Officeを使う人だけ
  D: { muse: 10, gemini: 6, chatgpt: 4 }
};
const TOOL_FIT = {
  A: { gemini: 10 },
  B: { copilot: 10 },
  C: {}
};

function rankServices(answers) {
  const use = USE_FIT[answers.q2] || {};
  const tool = TOOL_FIT[answers.q3] || {};
  // 「いちばん大事にしたいこと」で選んだほうを3倍重く見る
  const toolFirst = answers.q3 !== "C" && answers.priority === "tool";
  const score = (id) => (use[id] || 0) * (toolFirst ? 1 : 3) + (tool[id] || 0) * (toolFirst ? 3 : 1);
  const order = ["chatgpt", "gemini", "claude", "copilot", "muse"];
  return [...data.services].sort((a, b) =>
    score(b.id) - score(a.id) || order.indexOf(a.id) - order.indexOf(b.id));
}

// おすすめの理由になった答えを「」でつなぐ
function matchedAnswers(id) {
  const label = (qid) => {
    const ask = data.lessons.flatMap((l) => l.screens).find((sc) => sc.qid === qid);
    return ask.options.find((opt) => opt.value === state.answers[qid])?.short;
  };
  const picked = [];
  if ((USE_FIT[state.answers.q2]?.[id] || 0) >= 8) picked.push(label("q2"));
  if ((TOOL_FIT[state.answers.q3]?.[id] || 0) >= 9) picked.push(label("q3"));
  return picked.map((text) => `「${text}」`).join("と");
}

// ふだん使うものが決まっていない人には、どちらを大事にするかは聞かない
function screensOf(lesson) {
  return lesson.screens.filter((sc) => !(sc.qid === "priority" && state.answers.q3 === "C"));
}

function serviceCard(s, head, lead) {
  const open = !!state.openDetails[s.id];
  return `
    ${head}
    <p style="margin:8px 0;">${lead}</p>
    ${s.note ? `<p class="muted" style="margin:8px 0;">${s.note}</p>` : ""}
    <button type="button" class="btn btn-secondary" data-detail="${s.id}">
      ${open ? "料金を閉じる" : "もっとくわしく見る（料金）"}
    </button>
    ${open ? `<div class="detail-panel">${s.pricingDetail}</div>` : ""}
  `;
}

// テーマの並びが変わっても続きから開けるように、番号ではなくidも記録する
const OLD_LESSON_ORDER = ["safety-1", "safety-2", "safety-3", "copyright", "what-is-ai", "diagnosis", "diagnosis"];

function encodeStateToUrl() {
  state.lessonId = data.lessons[state.lessonIndex]?.id;
  const compact = btoa(unescape(encodeURIComponent(JSON.stringify(state))));
  const url = new URL(window.location.href);
  TRACK_PARAMS.forEach((key) => url.searchParams.delete(key)); // 再開用URLに計測の目印を残さない
  url.searchParams.set("s", compact);
  window.history.replaceState({}, "", url.toString());
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
  const input = document.getElementById("resume-url");
  if (input) input.value = url.toString();
}

function restoreState() {
  const params = new URLSearchParams(window.location.search);
  const rawParam = params.get("s");
  try {
    if (rawParam) {
      const parsed = JSON.parse(decodeURIComponent(escape(atob(rawParam))));
      Object.assign(state, parsed);
    } else {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) Object.assign(state, JSON.parse(saved));
    }
  } catch (_) {}
  // 以前の版で保存したURLや記録も、今の構成で開けるようにする
  const { q1 = null, q2 = null, q3 = null, priority = null } = state.answers || {};
  state.answers = { q1, q2, q3: q3 === "D" ? "C" : q3, priority };
  delete state.surveyIndex;
  delete state.returnToDiagnosis;
  const lessonId = state.lessonId || (state.phase === "lesson" ? OLD_LESSON_ORDER[state.lessonIndex] : null);
  state.lessonIndex = Math.max(data.lessons.findIndex((l) => l.id === lessonId), 0);
  state.screenIndex = Math.min(state.screenIndex, screensOf(data.lessons[state.lessonIndex]).length - 1);
}

// 紹介用の文。今開いているアドレス（回答の記録や計測の目印が入る）は使わない
const SHARE_TEXT = "AIがはじめてでも、クイズで安全な使い方を学べたよ！\nhttps://kimagurenayatsu.github.io/hajimete-ai/\n#はじめてのAI";

async function shareSite() {
  const status = document.getElementById("share-status");
  status.textContent = "";
  if (navigator.share) {
    try {
      await navigator.share({ text: SHARE_TEXT });
      return;
    } catch (err) {
      if (err?.name === "AbortError") return; // 共有をやめただけなので何もしない
    }
  }
  try {
    await navigator.clipboard.writeText(SHARE_TEXT);
    status.textContent = "紹介文をコピーしました。SNSやメッセージに貼ってください。";
  } catch (_) {
    status.textContent = "共有できませんでした。";
  }
}

function isLastScreen() {
  const lesson = data.lessons[state.lessonIndex];
  if (!lesson) return false;
  if (state.screenIndex < screensOf(lesson).length - 1) return false;
  let next = state.lessonIndex + 1;
  while (next < data.lessons.length && state.skippedIds.includes(data.lessons[next].id)) next += 1;
  return next >= data.lessons.length;
}

function renderNav() {
  const nav = document.getElementById("step-nav");
  nav.innerHTML = "";
  data.lessons.forEach((lesson, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "step-pill";
    const skipped = state.skippedIds.includes(lesson.id);
    if (skipped) btn.classList.add("is-skipped");
    if (state.phase === "lesson" && state.lessonIndex === idx) btn.classList.add("is-active");
    btn.textContent = lesson.title;
    btn.disabled = skipped;
    btn.addEventListener("click", () => {
      state.phase = "lesson";
      state.lessonIndex = idx;
      state.screenIndex = 0;
      render();
    });
    nav.appendChild(btn);
  });
  // 今のテーマが見える位置まで一覧を動かす
  const active = nav.querySelector(".is-active");
  if (active) nav.scrollLeft = active.offsetLeft - nav.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
}

function renderProgress() {
  const activeLessons = data.lessons.filter((l) => !state.skippedIds.includes(l.id));
  const total = activeLessons.length || 1;
  const current = state.phase === "lesson"
    ? Math.min(activeLessons.findIndex((l) => l.id === data.lessons[state.lessonIndex]?.id) + 1, total)
    : 0;
  document.getElementById("progress-label").textContent = `${Math.max(current, 0)} / ${total}`;
  document.getElementById("progress-fill").style.width = `${(Math.max(current, 0) / total) * 100}%`;
}

function optionButtons(options, qid) {
  return `
    <div class="option-list">
      ${options.map((opt) => `
        <button type="button" class="option-btn ${state.answers[qid] === opt.value ? "is-selected" : ""}"
          data-qid="${qid}" data-val="${opt.value}">${opt.label}</button>
      `).join("")}
    </div>
  `;
}

function bindOptionButtons(app) {
  app.querySelectorAll("[data-qid]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.answers[btn.dataset.qid] = btn.dataset.val;
      render();
    });
  });
}

function renderSurvey(app) {
  const q = data.survey.questions[0];
  const answered = !!state.answers[q.id];
  app.innerHTML = `
    <span class="eyebrow">最初の質問</span>
    <p class="lead">あなたに合う進め方にします。1つだけ教えてください。</p>
    <h2 class="card-title">${q.title}</h2>
    ${optionButtons(q.options, q.id)}
    <div class="nav-actions">
      <span></span>
      <button type="button" id="survey-next" class="btn btn-primary" ${answered ? "" : "disabled"}>${answered ? "次へ進む →" : "1つ選んでください"}</button>
    </div>
  `;

  bindOptionButtons(app);

  document.getElementById("survey-next").addEventListener("click", () => {
    const canOfferSkip = state.answers.q1 === "B" || state.answers.q1 === "C";
    // 「はじめて」の人は省略なし（前に選んだ省略も取り消す）
    if (!canOfferSkip) state.skippedIds = [];
    state.phase = canOfferSkip ? "skip-choice" : "lesson";
    state.lessonIndex = 0;
    state.screenIndex = 0;
    render();
  });
}

function renderSkipChoice(app) {
  const skippable = data.lessons.filter((l) => l.skippable);
  app.innerHTML = `
    <span class="eyebrow">省略のえらび方</span>
    <h2 class="card-title">基礎テーマをスキップしますか？</h2>
    <p class="lead">安全の3テーマと「AIと著作権」は全員必須です。下の基礎テーマだけ、自分で省略を選べます。</p>
    <div class="option-list">
      ${skippable.map((l) => {
        const checked = state.skippedIds.includes(l.id);
        return `
          <button type="button" class="option-btn ${checked ? "is-selected" : ""}" data-skip-id="${l.id}">
            ${checked ? "☑ 省略する：" : "☐ 学ぶ（省略しない）："}${l.title}
          </button>
        `;
      }).join("")}
    </div>
    <div class="nav-actions">
      <button type="button" id="back-survey" class="btn btn-secondary">← 最初の質問に戻る</button>
      <button type="button" id="start-lessons" class="btn btn-primary">学習をはじめる →</button>
    </div>
  `;

  app.querySelectorAll("[data-skip-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.skipId;
      state.skippedIds = state.skippedIds.includes(id)
        ? state.skippedIds.filter((x) => x !== id)
        : [...state.skippedIds, id];
      render();
    });
  });

  document.getElementById("back-survey").addEventListener("click", () => {
    state.phase = "survey";
    render();
  });

  document.getElementById("start-lessons").addEventListener("click", () => {
    state.phase = "lesson";
    state.lessonIndex = 0;
    while (state.lessonIndex < data.lessons.length && state.skippedIds.includes(data.lessons[state.lessonIndex].id)) {
      state.lessonIndex += 1;
    }
    state.screenIndex = 0;
    render();
  });
}

function renderLesson(app) {
  const lesson = data.lessons[state.lessonIndex];
  if (!lesson) {
    state.phase = "survey";
    return renderSurvey(app);
  }
  const screens = screensOf(lesson);
  const screen = screens[state.screenIndex];
  const keyPrefix = `${lesson.id}-${state.screenIndex}`;
  const lastScreen = isLastScreen();

  let bodyHtml = `<div class="hero-icon">${screen.icon || ""}</div><p class="lead">${screen.body || ""}</p>`;

  if (screen.mantra) {
    bodyHtml += `<div class="mantra-box">合言葉：「${screen.mantra}」</div>`;
  }
  // クイズ画面では回答後に解説を出すため、回答前の二重表示を防ぐ
  if (screen.explain && screen.type !== "quiz" && screen.type !== "photo-tap") {
    bodyHtml += `<div class="feedback-box">${screen.explain}</div>`;
  }

  if (screen.type === "quiz") {
    const picked = state.quizAnswers[keyPrefix];
    bodyHtml += `<div class="option-list">${screen.options.map((opt, idx) => `
      <button type="button" class="option-btn ${picked === idx ? "is-selected" : ""}" data-qidx="${idx}">${opt.label}</button>
    `).join("")}</div>`;
    if (picked !== undefined) {
      const isRight = screen.options[picked].correct;
      bodyHtml += `<div class="feedback-box"><strong>${isRight ? "◎ いいですね！" : "△ もういちど確認："}</strong> ${screen.explain || ""}</div>`;
    }
  }

  if (screen.type === "checklist") {
    const doneSet = state.checkedItems[keyPrefix] || [];
    bodyHtml += `<div class="chip-grid">${screen.items.map((item, idx) => {
      const done = doneSet.includes(idx);
      return `<button type="button" class="chip-btn ${done ? "is-done" : ""}" data-cidx="${idx}">${done ? "✓ " : ""}${item}</button>`;
    }).join("")}</div>`;
  }

  if (screen.type === "redact") {
    const doneSet = state.checkedItems[keyPrefix] || [];
    const totalTargets = (screen.segments || []).filter((seg) => seg.redactId !== undefined).length;
    const allHidden = totalTargets > 0 && doneSet.length >= totalTargets;

    bodyHtml += `
      <div class="redact-letter">
        ${(screen.segments || []).map((seg) => {
          if (seg.redactId === undefined) return seg.text;
          const hidden = doneSet.includes(seg.redactId);
          return `<button type="button" class="redact-target ${hidden ? "is-hidden" : ""}" data-ridx="${seg.redactId}" aria-pressed="${hidden}">${hidden ? (seg.label || "████") : seg.text}</button>`;
        }).join("")}
      </div>
      <p class="redact-status ${allHidden ? "is-complete" : ""}">
        ${allHidden ? "◎ 3箇所すべて伏字にできました！相談内容だけ残せば安心して送れます。" : `隠した数：${doneSet.length} / ${totalTargets}`}
      </p>
    `;
  }

  if (screen.type === "photo-tap") {
    const doneSet = state.checkedItems[keyPrefix] || [];
    const allFound = doneSet.length >= screen.spots.length;
    bodyHtml += `
      <div class="photo-tap">
        <img src="images/photo-check-plain.webp" width="1014" height="586" alt="食卓の写真。惣菜のパック、封筒、窓の外の景色が写っている">
        ${screen.spots.map((spot, idx) => {
          const found = doneSet.includes(idx);
          return `
            ${found ? `<img class="photo-answer photo-answer-${idx}" src="images/photo-check.webp" alt="">` : ""}
            <button type="button" class="photo-spot photo-spot-${idx}" data-sidx="${idx}" aria-pressed="${found}" aria-label="${found ? `見つけた：${spot.label}` : `写真の中の場所 ${idx + 1}`}"></button>
          `;
        }).join("")}
      </div>
      <p class="redact-status ${allFound ? "is-complete" : ""}">${state.gaveUp[keyPrefix] ? "答えはこの3つです。知っておけば大丈夫！" : allFound ? "◎ 3つとも見つけました！" : `見つけた数：${doneSet.length} / ${screen.spots.length}`}</p>
      ${allFound ? "" : `<div class="give-up"><button type="button" id="give-up-btn" class="btn btn-secondary">ギブアップして答えを見る</button></div>`}
      ${doneSet.length ? `<div class="feedback-box">${doneSet.map((idx) => `<div><strong>${screen.spots[idx].label}：</strong>${screen.spots[idx].note}</div>`).join("")}${allFound ? `<div><strong>${screen.explain}</strong></div>` : ""}</div>` : ""}
    `;
  }

  if (screen.type === "prompt-copy") {
    bodyHtml += `
      <div class="prompt-box">
        <code id="prompt-text">${screen.copyText}</code>
        <button type="button" id="copy-prompt-btn" class="btn btn-secondary">コピー</button>
      </div>
    `;
  }

  if (screen.type === "ask") {
    bodyHtml += optionButtons(screen.options, screen.qid);
  }

  if (screen.type === "diagnosis") {
    const [top, ...others] = rankServices(state.answers);
    bodyHtml += `
      <div class="service-grid">
        <article class="service-card is-top">
          ${serviceCard(top, `
            <div class="service-head">
              <strong style="font-size:1.25rem;">${top.name} <span class="muted">（${top.company}）</span></strong>
              <span class="badge-top">おすすめ</span>
            </div>`, `<strong>${matchedAnswers(top.id)}を選んだあなたに。</strong><br>${top.reason}`)}
        </article>
      </div>
      <h3 class="others-title">ほかのAIも見てみる</h3>
      <p class="muted">どれも無料で始められます。料金は2026年12月時点の目安なので、契約前に公式画面で確認してください。</p>
      <div class="service-grid">
        ${others.map((s) => `
          <article class="service-card">
            ${serviceCard(s, `<strong>${s.name} <span class="muted">（${s.company}）</span></strong>`, s.tagline)}
          </article>
        `).join("")}
      </div>
      <section class="share-box">
        <h3 class="others-title">このサイトを紹介する</h3>
        <p class="muted">あなたの回答や診断の結果は入りません。</p>
        <button type="button" id="share-btn" class="btn btn-secondary">家族や友だちに紹介する</button>
        <p id="share-status" class="muted" role="status"></p>
      </section>
    `;
  }

  const waiting = screen.type === "ask" && !state.answers[screen.qid];

  app.innerHTML = `
    <span class="eyebrow">${lesson.title}（${state.screenIndex + 1} / ${screens.length}）</span>
    <h2 class="card-title">${screen.heading}</h2>
    ${bodyHtml}
    <div class="nav-actions">
      <button type="button" id="prev-btn" class="btn btn-secondary">← もどる</button>
      <button type="button" id="next-btn" class="btn btn-primary" ${waiting ? "disabled" : ""}>${waiting ? "1つ選んでください" : lastScreen ? "最初からやり直す ↺" : "つぎへ →"}</button>
    </div>
  `;

  bindOptionButtons(app);

  app.querySelectorAll("[data-qidx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.quizAnswers[keyPrefix] = Number(btn.dataset.qidx);
      render();
    });
  });

  app.querySelectorAll("[data-cidx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.cidx);
      const curr = state.checkedItems[keyPrefix] || [];
      state.checkedItems[keyPrefix] = curr.includes(idx) ? curr.filter((x) => x !== idx) : [...curr, idx];
      render();
    });
  });

  app.querySelectorAll("[data-ridx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.ridx);
      const curr = state.checkedItems[keyPrefix] || [];
      state.checkedItems[keyPrefix] = curr.includes(idx) ? curr.filter((x) => x !== idx) : [...curr, idx];
      render();
    });
  });

  app.querySelectorAll("[data-sidx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.sidx);
      const curr = state.checkedItems[keyPrefix] || [];
      if (curr.includes(idx)) return;
      state.checkedItems[keyPrefix] = [...curr, idx];
      render();
    });
  });

  document.getElementById("give-up-btn")?.addEventListener("click", () => {
    const found = state.checkedItems[keyPrefix] || [];
    const rest = screen.spots.map((_, idx) => idx).filter((idx) => !found.includes(idx));
    state.checkedItems[keyPrefix] = [...found, ...rest];
    state.gaveUp[keyPrefix] = true;
    render();
  });

  document.getElementById("copy-prompt-btn")?.addEventListener("click", (e) => {
    navigator.clipboard?.writeText(screen.copyText).then(() => {
      e.target.textContent = "コピーしました";
      setTimeout(() => { e.target.textContent = "コピー"; }, 1800);
    }).catch(() => {});
  });

  document.getElementById("share-btn")?.addEventListener("click", shareSite);

  app.querySelectorAll("[data-detail]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.detail;
      state.openDetails[id] = !state.openDetails[id];
      render();
    });
  });

  document.getElementById("prev-btn").addEventListener("click", () => {
    if (state.screenIndex > 0) {
      state.screenIndex -= 1;
    } else {
      let prev = state.lessonIndex - 1;
      while (prev >= 0 && state.skippedIds.includes(data.lessons[prev].id)) prev -= 1;
      if (prev >= 0) {
        state.lessonIndex = prev;
        state.screenIndex = screensOf(data.lessons[prev]).length - 1;
      } else {
        state.phase = "survey";
      }
    }
    render();
  });

  document.getElementById("next-btn").addEventListener("click", () => {
    if (lastScreen) {
      Object.assign(state, initialState());
    } else if (state.screenIndex < screens.length - 1) {
      state.screenIndex += 1;
    } else {
      let next = state.lessonIndex + 1;
      while (next < data.lessons.length && state.skippedIds.includes(data.lessons[next].id)) next += 1;
      state.lessonIndex = next;
      state.screenIndex = 0;
    }
    render();
  });
}

let lastScreenKey = null;

function render() {
  encodeStateToUrl();
  renderNav();
  renderProgress();
  const app = document.getElementById("app");
  if (state.phase === "survey") renderSurvey(app);
  else if (state.phase === "skip-choice") renderSkipChoice(app);
  else renderLesson(app);

  // 別の画面に移ったときだけ、ページの上から表示する
  const screenKey = [state.phase, state.lessonIndex, state.screenIndex].join("-");
  if (lastScreenKey !== null && lastScreenKey !== screenKey) {
    window.scrollTo(0, 0);
    if (state.phase === "lesson") {
      countEvent("hajimete-start", "はじめてのAI：テーマを学び始めた");
      if (isLastScreen()) countEvent("hajimete-finish", "はじめてのAI：最後まで進んだ");
    }
  }
  lastScreenKey = screenKey;
}

document.getElementById("copy-url-btn").addEventListener("click", () => {
  const input = document.getElementById("resume-url");
  const status = document.getElementById("resume-status");
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(input.value).then(() => {
      status.textContent = "URLをコピーしました。メモアプリに貼って保存してください。";
    }).catch(() => {
      input.select();
      status.textContent = "URLを選択しました。長押し等でコピーしてください。";
    });
  } else {
    input.select();
    status.textContent = "URLを選択しました。長押し等でコピーしてください。";
  }
});

async function init() {
  const app = document.getElementById("app");
  try {
    const [lessonsRes, servicesRes] = await Promise.all([
      fetch("data/lessons.json"),
      fetch("data/services.json")
    ]);
    if (!lessonsRes.ok || !servicesRes.ok) {
      throw new Error("データの読み込みに失敗しました");
    }
    const lessonsData = await lessonsRes.json();
    data.lessons = lessonsData.lessons;
    data.survey = lessonsData.survey;
    data.services = await servicesRes.json();
    restoreState();
    render();
  } catch (err) {
    app.innerHTML = `
      <span class="eyebrow">読み込みエラー</span>
      <h2 class="card-title">うまく読み込めませんでした</h2>
      <p class="lead">通信状況を確認して、ページを再読み込みしてください。</p>
      <button type="button" class="btn btn-primary" onclick="location.reload()">再読み込み</button>
    `;
  }
}

countVisit();
init();
