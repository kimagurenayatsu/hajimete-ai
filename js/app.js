const STORAGE_KEY = "hajimete_ai_state_v1";

function initialState() {
  return {
    phase: "survey", // "survey" | "skip-choice" | "lesson"
    answers: { q1: null, q2: null, q3: null, q4: null },
    surveyIndex: 0,
    returnToDiagnosis: false,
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

function scoreServices(answers) {
  const scores = { chatgpt: 0, gemini: 0, claude: 0, copilot: 0, muse: 0 };

  if (answers.q2 === "A") { scores.chatgpt += 2; scores.gemini += 2; }
  if (answers.q2 === "B") { scores.claude += 3; scores.chatgpt += 1; }
  if (answers.q2 === "C") { scores.copilot += 4; }
  if (answers.q2 === "D") { scores.muse += 5; scores.gemini += 1; }

  if (answers.q3 === "A") { scores.gemini += 3; scores.chatgpt += 1; }
  if (answers.q3 === "B") { scores.copilot += 3; scores.claude += 1; }
  if (answers.q3 === "C") { scores.chatgpt += 2; scores.gemini += 1; }
  if (answers.q3 === "D") { scores.chatgpt += 2; }

  if (answers.q4 === "A") { scores.chatgpt += 1; scores.gemini += 1; }
  if (answers.q4 === "B") { scores.gemini += 2; scores.chatgpt += 1; }

  const order = ["chatgpt", "gemini", "claude", "copilot", "muse"];
  return [...data.services].sort((a, b) => {
    const diff = (scores[b.id] || 0) - (scores[a.id] || 0);
    if (diff !== 0) return diff;
    return order.indexOf(a.id) - order.indexOf(b.id);
  });
}

function encodeStateToUrl() {
  const compact = btoa(unescape(encodeURIComponent(JSON.stringify(state))));
  const url = new URL(window.location.href);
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
      return;
    }
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) Object.assign(state, JSON.parse(saved));
  } catch (_) {}
}

function firstUnanswered() {
  return data.survey.questions.findIndex((q) => !state.answers[q.id]);
}

function isLastScreen() {
  const lesson = data.lessons[state.lessonIndex];
  if (!lesson) return false;
  if (state.screenIndex < lesson.screens.length - 1) return false;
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
      state.returnToDiagnosis = false;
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

function renderSurvey(app) {
  const questions = data.survey.questions;
  const index = Math.min(state.surveyIndex, questions.length - 1);
  const q = questions[index];
  const answered = !!state.answers[q.id];
  app.innerHTML = `
    <span class="eyebrow">最初のアンケート（${index + 1} / ${questions.length}）</span>
    ${index === 0 ? `<p class="lead">あなたに合う進め方とAIを見つけます。4つの質問にタップで答えてください。</p>` : ""}
    <h2 class="card-title">${q.title}</h2>
    <div class="option-list">
      ${q.options.map((opt) => `
        <button type="button" class="option-btn ${state.answers[q.id] === opt.value ? "is-selected" : ""}"
          data-qid="${q.id}" data-val="${opt.value}">
          ${opt.value}：${opt.label}
        </button>
      `).join("")}
    </div>
    <div class="nav-actions">
      ${index > 0 ? `<button type="button" id="survey-prev" class="btn btn-secondary">← もどる</button>` : "<span></span>"}
      <button type="button" id="survey-next" class="btn btn-primary" ${answered ? "" : "disabled"}>${answered ? "次へ進む →" : "1つ選んでください"}</button>
    </div>
  `;

  app.querySelectorAll(".option-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.answers[btn.dataset.qid] = btn.dataset.val;
      render();
    });
  });

  document.getElementById("survey-prev")?.addEventListener("click", () => {
    state.surveyIndex = index - 1;
    render();
  });

  document.getElementById("survey-next").addEventListener("click", () => {
    if (index < questions.length - 1) {
      state.surveyIndex = index + 1;
      render();
      return;
    }
    const missing = firstUnanswered();
    if (missing !== -1) {
      state.surveyIndex = missing;
      render();
      return;
    }
    const canOfferSkip = state.answers.q1 === "B" || state.answers.q1 === "C";
    // 「はじめて」の人は省略なし（前に選んだ省略も取り消す）
    if (!canOfferSkip) state.skippedIds = [];
    state.screenIndex = 0;
    if (state.returnToDiagnosis) {
      state.returnToDiagnosis = false;
      state.phase = "lesson";
      state.lessonIndex = data.lessons.findIndex((l) => l.id === "diagnosis");
    } else {
      state.phase = canOfferSkip ? "skip-choice" : "lesson";
      state.lessonIndex = 0;
    }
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
      <button type="button" id="back-survey" class="btn btn-secondary">← アンケートに戻る</button>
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
  const screen = lesson.screens[state.screenIndex];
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

  if (screen.type === "services") {
    bodyHtml += `<div class="service-grid">${data.services.map((s) => {
      const open = !!state.openDetails[s.id];
      return `
        <article class="service-card">
          <div class="service-head">
            <strong>${s.name} <span class="muted">（${s.company}）</span></strong>
            <span class="badge-free">${s.freeBadge}</span>
          </div>
          <p style="margin:8px 0;">${s.tagline}</p>
          <button type="button" class="btn btn-secondary" data-detail="${s.id}">
            ${open ? "料金を閉じる" : "もっとくわしく見る（料金）"}
          </button>
          ${open ? `<div class="detail-panel">${s.pricingDetail}</div>` : ""}
        </article>
      `;
    }).join("")}</div>`;
  }

  if (screen.type === "diagnosis" && firstUnanswered() !== -1) {
    bodyHtml = `
      <div class="hero-icon">${screen.icon || ""}</div>
      <p class="lead">最初のアンケートに答えると、おすすめが出ます。</p>
      <button type="button" id="go-survey" class="btn btn-primary">アンケートに答える</button>
    `;
  } else if (screen.type === "diagnosis") {
    const ranked = scoreServices(state.answers);
    const top = ranked[0];
    const second = ranked[1];
    bodyHtml += `
      <div class="service-grid">
        <article class="service-card is-top">
          <div class="service-head">
            <strong style="font-size:1.25rem;">1位：${top.name}</strong>
            <span class="badge-top">おすすめ</span>
          </div>
          <p style="margin:8px 0;">${top.reason}</p>
          <span class="badge-free">${top.freeBadge}</span>
        </article>
        ${second ? `<p class="muted">参考：次点候補は <strong>${second.name}</strong>（${second.tagline}）</p>` : ""}
      </div>
    `;
  }

  app.innerHTML = `
    <span class="eyebrow">${lesson.title}（${state.screenIndex + 1} / ${lesson.screens.length}）</span>
    <h2 class="card-title">${screen.heading}</h2>
    ${bodyHtml}
    <div class="nav-actions">
      <button type="button" id="prev-btn" class="btn btn-secondary">← もどる</button>
      <button type="button" id="next-btn" class="btn btn-primary">${lastScreen ? "最初からやり直す ↺" : "つぎへ →"}</button>
    </div>
  `;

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

  document.getElementById("go-survey")?.addEventListener("click", () => {
    state.phase = "survey";
    state.surveyIndex = firstUnanswered();
    state.returnToDiagnosis = true;
    render();
  });

  document.getElementById("copy-prompt-btn")?.addEventListener("click", (e) => {
    navigator.clipboard?.writeText(screen.copyText).then(() => {
      e.target.textContent = "コピーしました";
      setTimeout(() => { e.target.textContent = "コピー"; }, 1800);
    }).catch(() => {});
  });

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
        state.screenIndex = data.lessons[prev].screens.length - 1;
      } else {
        state.phase = "survey";
      }
    }
    render();
  });

  document.getElementById("next-btn").addEventListener("click", () => {
    if (lastScreen) {
      Object.assign(state, initialState());
    } else if (state.screenIndex < lesson.screens.length - 1) {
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
  const screenKey = [state.phase, state.surveyIndex, state.lessonIndex, state.screenIndex].join("-");
  if (lastScreenKey !== null && lastScreenKey !== screenKey) window.scrollTo(0, 0);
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

init();
