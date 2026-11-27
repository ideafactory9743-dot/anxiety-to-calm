import {
  TRANSITION_FLOW,
  ANXIETY_TYPES,
  DIAGNOSTIC_QUESTIONS,
  ERASED_SENSES,
  BODY_SIGNALS,
  NEED_OPTIONS,
  MICRO_BODY_ACTIONS,
  PRINCIPLES_LIBRARY,
  BRAKE_DECISION_PRESETS,
  BRAKE_MIDWAY_ACTIONS,
} from './data/principles.js';
import { downloadPrescriptionPng } from './cardExport.js';

const STORAGE_KEY = 'jangmyeon_mind_journal_v1';
const DRAFT_KEY = 'jangmyeon_workshop_draft_v1';
const BRAKE_KEY = 'jangmyeon_parked_decisions_v1';
// Cloudflare Worker 배포 후 생성된 URL을 넣으면 설문 익명 응답이 노션 DB로 자동 적재됩니다.
const SURVEY_RELAY_URL = '';

const NOTION_TYPE_LABELS = {
  impostor: '자격의심',
  comparison: '비교·남의기준',
  failure: '실패·평가공포',
  attachment: '관계·눈치',
  money_control: '돈·혼자버티기',
  overthinking: '생각과잉·검색',
  foggy: '막연한안개',
};

const state = {
  view: 'home', // home | quiz | quizResult | workshop | grounding | library | journal
  quizIndex: 0,
  quizAnswers: [],
  quizResult: null, // { primary, secondary }
  quizCutIndex: 1,
  workshop: createEmptyWorkshop('impostor'),
  breathing: {
    running: false,
    phase: 'idle', // idle | inhale | hold | exhale
    secondsLeft: 0,
    cycles: 0,
    timerId: null,
  },
  rouletteIndex: 0,
  analysisCheck: null, // 'curious' | 'anxious' | null
  brakeForm: {
    decision: '',
    hours: 24,
    midwayIndex: 0,
  },
  parkedDecisions: loadJson(BRAKE_KEY, []),
  libraryQuery: '',
  journal: loadJson(STORAGE_KEY, []),
};

function createEmptyWorkshop(typeId) {
  const type = getType(typeId) || ANXIETY_TYPES[0];
  return {
    typeId: type.id,
    step: 1, // 1..5
    cutIndex: 1,
    scene: '',
    innerVoice: '',
    bodySignals: [],
    tempBefore: 7,
    facts: '',
    guesses: '',
    hasRealityIssue: false,
    realityNote: '',
    erasedSenses: [],
    needed: '',
    letGo: '',
    experiment: '',
    supportLine: '',
    calmingSentence: type.calmingSentences[0],
    tempAfter: 5,
    learned: '',
    savedId: null,
  };
}

function getType(id) {
  return ANXIETY_TYPES.find((t) => t.id === id) || ANXIETY_TYPES[0];
}

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function saveJournal() {
  saveJson(STORAGE_KEY, state.journal);
  updateJournalBadge();
}

function saveDraft() {
  const w = state.workshop;
  const hasContent =
    Boolean(w.scene?.trim()) ||
    Boolean(w.innerVoice?.trim()) ||
    Boolean(w.facts?.trim()) ||
    Boolean(w.guesses?.trim()) ||
    Boolean(w.experiment?.trim()) ||
    w.bodySignals.length > 0 ||
    w.erasedSenses.length > 0;
  if (hasContent && !w.savedId) {
    saveJson(DRAFT_KEY, { ...w, updatedAt: Date.now() });
  }
}

function loadDraft() {
  return loadJson(DRAFT_KEY, null);
}

function clearDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}

function saveParkedDecisions() {
  saveJson(BRAKE_KEY, state.parkedDecisions);
}

function updateJournalBadge() {
  const badge = document.getElementById('journal-count');
  if (badge) badge.textContent = String(state.journal.length);
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._tid);
  showToast._tid = setTimeout(() => el.classList.remove('show'), 2800);
}

function formatRemainingTime(unlockAt) {
  const diffMs = unlockAt - Date.now();
  if (diffMs <= 0) return { ready: true, label: '쿨다운 완료 · 이제 차분히 다시 볼 수 있어요' };
  const totalMin = Math.ceil(diffMs / 60000);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hours > 0) return { ready: false, label: `결론 유예 중 · ${hours}시간 ${mins}분 남음` };
  return { ready: false, label: `결론 유예 중 · ${mins}분 남음` };
}

function getTempDiffMessage(before, after) {
  const diff = before - after;
  if (diff > 0) return `온도가 ${diff}도 내려갔어요. 작은 여유가 생겼네요.`;
  if (diff === 0) return `온도가 그대로여도 괜찮아요. 불안을 안개에서 장면으로 꺼내놓은 것만으로 이미 다릅니다.`;
  return `장면을 들여다보며 감각이 더 또렷해진 것일 수 있어요. 오늘은 여기까지 살펴본 것만으로 충분합니다.`;
}

function stopBreathing() {
  if (state.breathing.timerId) {
    clearInterval(state.breathing.timerId);
    state.breathing.timerId = null;
  }
  state.breathing.running = false;
  state.breathing.phase = 'idle';
  state.breathing.secondsLeft = 0;
}

function navigate(view) {
  if (view !== 'grounding' && view !== 'workshop') {
    stopBreathing();
  }
  state.view = view;
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    const target = btn.getAttribute('data-nav');
    const isActive =
      target === view ||
      (target === 'quiz' && view === 'quizResult') ||
      (target === 'home' && view === 'workshop');
    btn.classList.toggle('active', isActive);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
  render();
}

function startWorkshop(typeId, cutIndex = 1) {
  stopBreathing();
  state.workshop = createEmptyWorkshop(typeId);
  state.workshop.cutIndex = cutIndex;
  navigate('workshop');
}

function openJournalEntryInWorkshop(entryId) {
  const item = state.journal.find((it) => it.id === entryId);
  if (!item) return;
  stopBreathing();
  state.workshop = {
    ...createEmptyWorkshop(item.typeId),
    ...item,
    savedId: item.id,
    step: 5,
  };
  navigate('workshop');
}

function render() {
  const app = document.getElementById('app');
  if (!app) return;

  let html = '';
  switch (state.view) {
    case 'home':
      html = renderHome();
      break;
    case 'quiz':
      html = renderQuiz();
      break;
    case 'quizResult':
      html = renderQuizResult();
      break;
    case 'workshop':
      html = renderWorkshop();
      break;
    case 'grounding':
      html = renderGrounding();
      break;
    case 'library':
      html = renderLibrary();
      break;
    case 'journal':
      html = renderJournal();
      break;
    default:
      html = renderHome();
  }

  app.innerHTML = `<div class="view-fade">${html}</div>`;
  bindViewEvents();
}

/* ==================== SHARED COMPONENTS ==================== */

function renderInteractiveLoop(type, cutIndex, scope = 'ws') {
  const safeCut = Math.max(0, Math.min(cutIndex ?? 1, type.autoLoop.length - 2));
  const chainHtml = type.autoLoop
    .map((node, idx) => {
      const isTarget = idx === safeCut;
      const isAfter = idx > safeCut;
      const nodeCls = `loop-node interactive ${isTarget ? 'cut-target' : ''} ${isAfter ? 'after-cut' : ''}`;
      const arrow =
        idx < type.autoLoop.length - 1
          ? idx === safeCut
            ? `<span class="loop-arrow cut-mark" title="여기서 루프 끊기">✂️</span>`
            : `<span class="loop-arrow">→</span>`
          : '';
      return `<button type="button" class="${nodeCls}" data-cut-scope="${scope}" data-cut-idx="${idx}">${isTarget ? '✋ ' : ''}${node}</button>${arrow}`;
    })
    .join('');

  return `
    <div class="loop-box" id="loop-box-${scope}">
      <span class="loop-label">${type.icon} 걱정이 반복되는 흐름 — 내가 자주 걸리는 단계를 눌러 ✂️ 멈출 곳을 골라보세요</span>
      <div class="loop-chain">${chainHtml}</div>
      <div class="cut-point-banner">
        ✂️ <strong>내가 고른 멈춤 지점:</strong> 「${type.autoLoop[safeCut]}」 직후에 멈추기 · ${type.cutPoint}
      </div>
    </div>
  `;
}

/* ==================== VIEWS ==================== */

function renderHome() {
  const draft = loadDraft();
  const activeParked = state.parkedDecisions.filter((d) => d.unlockAt > Date.now());

  const draftBannerHtml = draft
    ? `
      <div class="draft-banner">
        <div class="draft-banner-text">
          <strong>📝 이어쓰던 불안 장면이 보관되어 있어요</strong>
          <span>${getType(draft.typeId).icon} ${getType(draft.typeId).name} · STEP ${draft.step} · ${escapeHtml((draft.scene || draft.innerVoice || '작성 중이던 기록').slice(0, 46))}</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-primary btn-sm" id="btn-resume-draft">이어서 다루기 →</button>
          <button class="btn btn-ghost btn-sm" id="btn-discard-draft">비우기</button>
        </div>
      </div>`
    : '';

  const parkedBannerHtml =
    activeParked.length > 0
      ? `
      <div class="draft-banner" style="border-color:rgba(194,113,79,0.32);background:linear-gradient(135deg,#fffaf5 0%,#faf7f2 100%);">
        <div class="draft-banner-text">
          <strong>🛑 극단 결정 브레이크 작동 중 (${activeParked.length}건)</strong>
          <span>"${escapeHtml(activeParked[0].decision)}" · ${formatRemainingTime(activeParked[0].unlockAt).label}</span>
        </div>
        <button class="btn btn-secondary btn-sm" data-go-grounding>브레이크 확인하기 →</button>
      </div>`
      : '';

  const flowHtml = TRANSITION_FLOW.map(
    (f) => `
      <div class="flow-mini-item">
        <span class="flow-num">${f.step}</span>
        <div>
          <strong>${f.title}</strong>
          <span>${f.subtitle}</span>
        </div>
      </div>`
  ).join('');

  const cardsHtml = ANXIETY_TYPES.map(
    (t) => `
      <button class="type-card" data-start-type="${t.id}">
        <div class="type-card-top">
          <span class="type-icon" style="background:${t.accentSoft};">${t.icon}</span>
          <span class="type-code">${t.code}</span>
        </div>
        <h3>${t.name}</h3>
        <p class="type-tagline">${t.tagline}</p>
        <p class="type-summary">${t.summary}</p>
        <div class="type-card-footer">
          <span>이 불안 장면 다루기</span>
          <span>→</span>
        </div>
      </button>`
  ).join('');

  return `
    ${draftBannerHtml}
    ${parkedBannerHtml}

    <section class="hero">
      <div>
        <span class="eyebrow">🧭 불안에서 안정으로 · 마음 작업실</span>
        <h1>불안이 사라지지 않아도<br/>괜찮습니다.</h1>
        <p>
          불안을 억지로 없애려 할수록 마음은 더 지칩니다.
          인생 전체를 고치려 하지 말고, <strong>최근 마음에 걸린 불안 딱 하나</strong>만 골라
          차분히 정리해 볼까요?
        </p>
        <div class="hero-actions">
          <button class="btn btn-primary" data-go-quiz>✨ 5가지 질문으로 내 불안 살펴보기</button>
          <button class="btn btn-secondary" data-go-grounding>🌿 지금 바로 진정 · 결정 브레이크</button>
        </div>
      </div>

      <aside class="hero-side">
        <div class="hero-side-title">불안에서 안정으로 가는 6단계</div>
        <div class="flow-mini">${flowHtml}</div>
      </aside>
    </section>

    <section>
      <div class="section-head">
        <div>
          <h2>지금 내 마음과 가장 닮은 불안은 어떤 모습인가요?</h2>
          <p>가까운 모습 하나를 고르면, 그 불안을 차분히 풀어보는 5단계 정리가 시작됩니다.</p>
        </div>
        <button class="btn btn-ghost btn-sm" data-go-library>마음 원리 먼저 읽기 →</button>
      </div>
      <div class="type-grid">${cardsHtml}</div>
    </section>
  `;
}

function renderQuiz() {
  const q = DIAGNOSTIC_QUESTIONS[state.quizIndex];
  const progress = Math.round(((state.quizIndex + 1) / DIAGNOSTIC_QUESTIONS.length) * 100);
  const selectedList = Array.isArray(state.quizAnswers[state.quizIndex])
    ? state.quizAnswers[state.quizIndex]
    : [];
  const isLast = state.quizIndex === DIAGNOSTIC_QUESTIONS.length - 1;

  const optionsHtml = q.options
    .map((opt, idx) => {
      const rankIdx = selectedList.indexOf(idx);
      const isFirst = rankIdx === 0;
      const isSecond = rankIdx === 1;
      const cls = isFirst ? 'selected' : isSecond ? 'selected-second' : '';
      const badge = isFirst
        ? '<span class="rank-pill">1순위</span>'
        : isSecond
        ? '<span class="rank-pill second">2순위</span>'
        : '<span style="color:var(--ink-muted);font-size:13px;">선택</span>';
      return `
      <button type="button" class="option-btn ${cls}" data-quiz-option="${idx}">
        <span>${opt.label}</span>
        ${badge}
      </button>`;
    })
    .join('');

  const statusText =
    selectedList.length === 0
      ? '최대 2개까지 고를 수 있어요. 1개만 골라도 바로 넘어갈 수 있습니다.'
      : selectedList.length === 1
      ? '1순위 선택 완료! 하나 더 겹치는 게 있다면 2순위로 추가하거나, 바로 다음으로 넘어가세요.'
      : '1·2순위 2개 선택 완료! 충분합니다. 다음 질문으로 넘어가 볼까요?';

  return `
    <div class="narrow-wrap">
      <div class="card">
        <div class="progress-bar-track">
          <div class="progress-bar-fill" style="width:${progress}%"></div>
        </div>

        ${
          state.quizIndex === 0
            ? `<div class="quiz-guide-box">
                <strong>💡 이것저것 다 내 얘기 같아 보여도 자연스러운 일입니다.</strong><br/>
                인생 전체를 떠올리면 대부분 3~4개가 겹칩니다. <strong>최근 일주일 중 마음에 걸린 장면 딱 하나</strong>만 떠올리고,
                제일 먼저 눈이 가는 <strong>1~2개</strong>만 가볍게 짚어주세요. (정답이 아니라 오늘 먼저 열어볼 문 하나를 고르는 과정입니다.)
              </div>`
            : ''
        }

        <span class="eyebrow">${q.stepLabel} · 1~2개 선택 가능</span>
        <h2 class="quiz-question">${q.question}</h2>
        <p class="quiz-hint">${q.hint}</p>
        <div class="option-list">${optionsHtml}</div>

        <div class="quiz-status-bar">
          <span id="quiz-status-text">${statusText}</span>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-quiz-skip" style="padding:4px 10px;font-size:12.5px;">
            🌫️ 다 비슷해서 고르기 어려워요 (건너뛰기)
          </button>
        </div>

        <div class="step-actions">
          <button class="btn btn-ghost" data-quiz-prev ${state.quizIndex === 0 ? 'disabled style="opacity:.4;cursor:default;"' : ''}>← 이전 질문</button>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
            <button class="btn btn-ghost btn-sm" data-nav="home">홈으로</button>
            <button class="btn btn-primary" id="btn-quiz-next" ${selectedList.length === 0 ? 'disabled style="opacity:.45;cursor:not-allowed;"' : ''}>
              ${isLast ? '결과 보기 →' : '다음 질문 →'}
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function computeQuizResult() {
  const scores = {};
  ANXIETY_TYPES.forEach((t) => {
    scores[t.id] = 0;
  });

  state.quizAnswers.forEach((entry, qIdx) => {
    const q = DIAGNOSTIC_QUESTIONS[qIdx];
    if (!q) return;
    const picks = Array.isArray(entry) ? entry : typeof entry === 'number' ? [entry] : [];
    if (picks.length === 0) {
      // Skipped ("다 비슷해서 고르기 어려워요") gently nudges foggy
      scores.foggy = (scores.foggy || 0) + 1;
      return;
    }
    picks.forEach((optIdx, rank) => {
      const opt = q.options[optIdx];
      if (!opt) return;
      const weight = rank === 0 ? 1.0 : 0.55;
      Object.entries(opt.scores).forEach(([tid, val]) => {
        scores[tid] = (scores[tid] || 0) + val * weight;
      });
    });
  });

  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const totalScore = sorted.reduce((sum, [, v]) => sum + v, 0) || 1;
  const topSpectrum = sorted
    .filter(([, v]) => v > 0)
    .slice(0, 3)
    .map(([tid, v]) => ({
      type: getType(tid),
      pct: Math.max(10, Math.round((v / totalScore) * 100)),
    }));

  const primary = getType(sorted[0][0]);
  const secondary = sorted[1] && sorted[1][1] > 0 ? getType(sorted[1][0]) : null;
  state.quizResult = { primary, secondary, topSpectrum, feedbackSent: false };
  state.quizCutIndex = 1;
  submitAnonymousSurvey({ source: '웹앱 설문' });
}

function buildSurveyPayload({ feedback = '', source = '웹앱 설문' } = {}) {
  const res = state.quizResult;
  if (!res) return null;
  const answers = {};
  DIAGNOSTIC_QUESTIONS.forEach((q, idx) => {
    const picks = Array.isArray(state.quizAnswers[idx]) ? state.quizAnswers[idx] : [];
    answers[q.id] = picks
      .map((optIdx, rank) => `${rank + 1}순위: ${q.options[optIdx]?.label || ''}`)
      .join(' / ') || '(건너뜀)';
  });
  return {
    primary: NOTION_TYPE_LABELS[res.primary.id] || '막연한안개',
    secondary: res.secondary ? NOTION_TYPE_LABELS[res.secondary.id] || '없음' : '없음',
    overlap: (res.topSpectrum || []).map((it) => NOTION_TYPE_LABELS[it.type.id] || it.type.shortName),
    answers,
    feedback,
    source,
  };
}

async function submitAnonymousSurvey({ feedback = '', source = '웹앱 설문' } = {}) {
  if (!SURVEY_RELAY_URL) return false;
  const payload = buildSurveyPayload({ feedback, source });
  if (!payload) return false;
  try {
    const res = await fetch(SURVEY_RELAY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function renderQuizResult() {
  const res = state.quizResult;
  if (!res) return renderQuiz();
  const { primary, secondary, topSpectrum = [] } = res;

  const spectrumHtml =
    topSpectrum.length > 1
      ? `
      <div class="spectrum-box">
        <div style="font-size:13.5px;font-weight:700;color:var(--ink);">🎨 지금 함께 겹쳐 올라온 불안의 결</div>
        <p style="margin:4px 0 0;font-size:13px;color:var(--ink-secondary);">
          여러 불안이 함께 겹치는 게 자연스럽습니다. 한꺼번에 다 다루려 하면 또 숙제가 되니,
          오늘은 <strong>가장 비중이 높은 1순위(${primary.shortName})</strong> 문부터 가볍게 열어볼까요?
        </p>
        <div class="spectrum-list">
          ${topSpectrum
            .map(
              (item, idx) => `
              <div class="spectrum-row">
                <span style="font-weight:${idx === 0 ? '700' : '500'};">${item.type.icon} ${item.type.shortName}</span>
                <div class="spectrum-track">
                  <div class="spectrum-fill" style="width:${Math.min(100, item.pct)}%;background:${idx === 0 ? item.type.accent : '#9fb3a8'};"></div>
                </div>
                <span style="text-align:right;font-weight:700;color:var(--ink-secondary);">${item.pct}%</span>
              </div>`
            )
            .join('')}
        </div>
      </div>`
      : '';

  return `
    <div class="narrow-wrap">
      <div class="card">
        <span class="eyebrow">진단 결과 · 오늘 먼저 열어볼 불안 문 1개</span>
        <div class="result-banner" style="background:${primary.accentSoft};">
          <div style="display:flex;align-items:center;gap:14px;margin-bottom:10px;">
            <span style="font-size:34px;">${primary.icon}</span>
            <div>
              <div class="type-code">${primary.code} · 오늘의 1순위</div>
              <h2 class="serif" style="font-size:24px;">${primary.name}</h2>
            </div>
          </div>
          <p class="type-tagline" style="font-size:16px;margin-bottom:8px;">${primary.tagline}</p>
          <p style="margin:0;color:var(--ink-secondary);font-size:14.8px;">${primary.summary}</p>
        </div>

        ${spectrumHtml}

        <div class="callout sage">
          <strong>불안 → 안정 핵심 원리</strong><br/>
          ${primary.corePrinciple}
        </div>

        ${renderInteractiveLoop(primary, state.quizCutIndex, 'quiz')}

        <div class="duality-grid">
          <div class="duality-box">
            <h4>🔄 익숙해진 자동 걱정</h4>
            <p>${primary.habitualSide}</p>
          </div>
          <div class="duality-box">
            <h4>✨ 내가 소중히 여기는 신호</h4>
            <p>${primary.talentSignal}</p>
          </div>
        </div>

        ${
          SURVEY_RELAY_URL
            ? `<div class="reflection-box" style="margin-top:16px;">
                <label for="quiz-anon-feedback">💬 지금 가장 마음에 걸리는 불안이나 궁금한 점을 익명으로 남겨보세요 (선택)</label>
                <div class="reflection-row">
                  <input id="quiz-anon-feedback" class="input" style="padding:9px 12px;font-size:13.5px;background:#fff;" type="text" placeholder="이름 없이 익명으로 전달되어, 다음 세미나와 글 주제에 반영됩니다." ${res.feedbackSent ? 'disabled' : ''} />
                  <button type="button" class="btn btn-secondary btn-sm" id="btn-send-quiz-feedback" ${res.feedbackSent ? 'disabled' : ''}>
                    ${res.feedbackSent ? '✓ 전달됨' : '익명 보내기'}
                  </button>
                </div>
              </div>`
            : ''
        }

        <div class="step-actions">
          <button class="btn btn-ghost" data-retake-quiz>↻ 다시 진단하기</button>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            ${
              secondary
                ? `<button class="btn btn-secondary btn-sm" data-start-type="${secondary.id}">2순위(${secondary.shortName}) 다루기</button>`
                : ''
            }
            <button class="btn btn-primary" id="btn-start-from-quiz">1순위로 5단계 마음 다루기 →</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderWorkshop() {
  const w = state.workshop;
  const type = getType(w.typeId);
  const steps = [
    { num: 1, title: '장면 꺼내기', sub: '불안 포착' },
    { num: 2, title: '사실 나누기', sub: '사실·추측·현실' },
    { num: 3, title: '마음 돌보기', sub: '눌러둔 감정·호흡' },
    { num: 4, title: '작은 선택', sub: '10분 행동' },
    { num: 5, title: '마음 안정 카드', sub: '정리 완성' },
  ];

  const stepperHtml = steps
    .map(
      (s) => `
      <button class="step-pill ${w.step === s.num ? 'active' : ''} ${w.step > s.num ? 'done' : ''}" data-ws-step="${s.num}">
        <span>STEP ${s.num}</span>
        <strong>${s.title}</strong>
      </button>`
    )
    .join('');

  let bodyHtml = '';
  if (w.step === 1) bodyHtml = renderWsStep1(w, type);
  else if (w.step === 2) bodyHtml = renderWsStep2(w, type);
  else if (w.step === 3) bodyHtml = renderWsStep3(w, type);
  else if (w.step === 4) bodyHtml = renderWsStep4(w, type);
  else bodyHtml = renderWsStep5(w, type);

  return `
    <div class="narrow-wrap">
      <div class="no-print" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <span style="font-size:22px;">${type.icon}</span>
          <div>
            <div style="font-size:12px;color:var(--ink-muted);font-weight:600;">맞춤형 불안 → 안정 워크숍 · 자동 임시저장</div>
            <strong style="font-size:16px;">${type.name}</strong>
          </div>
        </div>
        <select class="input" style="width:auto;padding:7px 12px;font-size:13px;" id="ws-type-switch" aria-label="불안 유형 변경">
          ${ANXIETY_TYPES.map((t) => `<option value="${t.id}" ${t.id === type.id ? 'selected' : ''}>${t.icon} ${t.name}</option>`).join('')}
        </select>
      </div>

      <div class="stepper no-print">${stepperHtml}</div>
      ${bodyHtml}
    </div>
  `;
}

function renderWsStep1(w, type) {
  return `
    <div class="card">
      <span class="eyebrow">STEP 1 · 불안 포착 (안개에서 장면으로)</span>
      <h2 class="serif" style="font-size:22px;margin-bottom:8px;">인생 전체 말고, 최근 불안했던 장면 딱 하나만 꺼내볼까요?</h2>
      <p style="color:var(--ink-secondary);font-size:14.5px;margin-top:0;">
        길게 쓰지 않아도 됩니다. 단어 몇 개만 적거나, 떠오르지 않는 칸은 비워두어도 괜찮습니다.
      </p>

      ${renderInteractiveLoop(type, w.cutIndex, 'ws')}

      <div class="field">
        <label for="ws-scene">1. 언제, 어디서, 어떤 일이 있었나요? (장면)</label>
        <p class="field-help">${type.scenePrompt}</p>
        <textarea id="ws-scene" class="textarea" data-ws-autosave placeholder="예: 어제 오후에 보낸 메시지에 아직 답이 없어서 계속 휴대폰을 보고 있었다.">${escapeHtml(w.scene)}</textarea>
      </div>

      <div class="field">
        <label for="ws-voice">2. 그때 머릿속에서 자동 재생된 말은 무엇이었나요?</label>
        <div class="chip-group" style="margin-bottom:10px;">
          ${type.innerVoiceExamples
            .map((ex) => `<button type="button" class="chip-suggestion" data-fill-voice="${escapeHtml(ex)}">"${escapeHtml(ex)}"</button>`)
            .join('')}
        </div>
        <input id="ws-voice" class="input" data-ws-autosave type="text" value="${escapeHtml(w.innerVoice)}" placeholder="머릿속에 반복된 문장을 적어주세요" />
      </div>

      <div class="field">
        <label>3. 생각보다 먼저 몸에서 느껴진 신호가 있었나요? (복수 선택 가능)</label>
        <div class="chip-group">
          ${BODY_SIGNALS.map(
            (sig) => `<button type="button" class="chip ${w.bodySignals.includes(sig) ? 'active' : ''}" data-toggle-body="${escapeHtml(sig)}">${sig}</button>`
          ).join('')}
        </div>
      </div>

      <div class="field">
        <label>4. 지금 이 순간의 불안 온도는 몇 점인가요?</label>
        <div class="temp-wrap">
          <div class="temp-header">
            <span style="font-size:13.5px;color:var(--ink-secondary);">현재 불안 온도</span>
            <span class="temp-value" id="temp-before-val">${w.tempBefore} / 10</span>
          </div>
          <input type="range" min="1" max="10" value="${w.tempBefore}" id="ws-temp-before" class="range-slider" />
          <div class="temp-scale"><span>1 · 잔잔함</span><span>5 · 신경 쓰임</span><span>10 · 매우 답답함</span></div>
        </div>
      </div>

      <div class="step-actions">
        <button class="btn btn-ghost" data-nav="home">← 홈으로</button>
        <button class="btn btn-primary" data-ws-next="2">다음: 사실과 예상 나누기 →</button>
      </div>
    </div>
  `;
}

function renderWsStep2(w, type) {
  return `
    <div class="card">
      <span class="eyebrow">STEP 2 · 사실과 추측 나누기</span>
      <h2 class="serif" style="font-size:22px;margin-bottom:8px;">불안이 있다는 사실과, 불안이 말하는 내용이 사실인 것은 다릅니다.</h2>
      <p style="color:var(--ink-secondary);font-size:14.5px;margin-top:0;">
        억지로 긍정적으로 생각할 필요는 없습니다. 지금 확실히 아는 것과 아직 모르는 것을 나란히 놓아봅니다.
      </p>

      <div class="split-grid" style="margin-top:20px;">
        <div class="field">
          <label for="ws-facts">✅ 확인된 사실 (카메라에 찍히는 일)</label>
          <p class="field-help">평가나 추측을 빼고 실제로 일어난 일만 적어보세요.</p>
          <textarea id="ws-facts" class="textarea" data-ws-autosave placeholder="예: 오후 2시에 메시지를 보냈고, 아직 답장이 오지 않았다.">${escapeHtml(w.facts)}</textarea>
        </div>

        <div class="field">
          <label for="ws-guesses">💭 아직 확인되지 않은 예상 (머릿속 이야기)</label>
          <p class="field-help">사실 뒤에 내가 자동으로 덧붙인 해석이나 최악의 시나리오는?</p>
          <textarea id="ws-guesses" class="textarea" data-ws-autosave placeholder="예: 상대가 나를 싫어하거나 관계가 멀어질 것 같다.">${escapeHtml(w.guesses)}</textarea>
        </div>
      </div>

      <div class="callout">
        <strong>현실 조건 분리 점검</strong> — 모든 불안을 내 마음의 문제로 돌리지 않습니다.<br/>
        실제로 돈 부족, 과도한 업무량, 수면 부족, 안전하지 않은 관계 같은 <strong>현실 위험</strong>이 있나요?
        <div style="margin-top:10px;">
          <label style="display:inline-flex;align-items:center;gap:8px;font-weight:600;cursor:pointer;">
            <input type="checkbox" id="ws-reality-check" ${w.hasRealityIssue ? 'checked' : ''} />
            네, 단순한 상상이 아니라 실제로 조정해야 할 현실 조건이 섞여 있어요.
          </label>
        </div>
        <div id="ws-reality-wrap" style="margin-top:10px;display:${w.hasRealityIssue ? 'block' : 'none'};">
          <input id="ws-reality-note" class="input" data-ws-autosave style="background:#fff;" type="text" value="${escapeHtml(w.realityNote)}" placeholder="실제 현실 조건 1가지를 적어주세요 (예: 이번 주 업무량이 물리적으로 초과됨)" />
        </div>
      </div>

      <div class="duality-grid">
        <div class="duality-box">
          <h4>✨ 이 불안 속 재능의 신호</h4>
          <p>${type.talentSignal}</p>
        </div>
        <div class="duality-box">
          <h4>🔎 나를 위한 전환 질문</h4>
          <p>${type.keyQuestions[0]}</p>
        </div>
      </div>

      <div class="step-actions">
        <button class="btn btn-ghost" data-ws-step="1">← 이전 단계</button>
        <button class="btn btn-primary" data-ws-next="3">다음: 눌러둔 마음과 숨 돌보기 →</button>
      </div>
    </div>
  `;
}

function renderWsStep3(w, type) {
  return `
    <div class="card">
      <span class="eyebrow">STEP 3 · 눌러둔 마음 만나기 & 숨 고르기</span>
      <h2 class="serif" style="font-size:22px;margin-bottom:8px;">이 불안 바로 전에, 내가 꾹 눌러둔 마음이 있었나요?</h2>
      <p style="color:var(--ink-secondary);font-size:14.5px;margin-top:0;">
        불안은 때로 "이 정도는 참아야지", "좋은 사람이면 이해해야지" 하며 밀어둔 진짜 감정의 뒤늦은 신호일 수 있습니다.
        떠오르지 않으면 비워두어도 괜찮습니다.
      </p>

      <div class="field" style="margin-top:20px;">
        <label>불안 아래 숨어 있었을 것 같은 마음을 골라보세요</label>
        <div class="chip-group">
          ${ERASED_SENSES.map(
            (s) => `<button type="button" class="chip ${w.erasedSenses.includes(s) ? 'active' : ''}" data-toggle-sense="${escapeHtml(s)}">${s}</button>`
          ).join('')}
        </div>
      </div>

      <div class="callout sage">
        <strong>잠시 숨 고르기</strong> — 불안은 마음이 약해서가 아니라, 몸이 위험에 대비하느라 자동으로 긴장하는 반응입니다.
        원한다면 아래 천천히 내쉬는 호흡을 1~2번만 해보세요. <em>(호흡이 답답하거나 안 맞으면 바로 건너뛰어도 전혀 괜찮습니다!)</em>
      </div>

      ${renderBreathingWidget(true)}

      <div class="step-actions">
        <button class="btn btn-ghost" data-ws-step="2">← 이전 단계</button>
        <button class="btn btn-primary" data-ws-next="4">다음: 오늘의 작은 선택 고르기 →</button>
      </div>
    </div>
  `;
}

function renderWsStep4(w, type) {
  return `
    <div class="card">
      <span class="eyebrow">STEP 4 · 작은 선택 (흐름 바꾸기)</span>
      <h2 class="serif" style="font-size:22px;margin-bottom:8px;">불안이 있어도, 다음 한 걸음은 내가 고를 수 있습니다.</h2>
      <p style="color:var(--ink-secondary);font-size:14.5px;margin-top:0;">
        완벽한 해결책이 아니라, 지금의 나를 덜 몰아붙이면서 필요한 것을 챙기는 <strong>10분짜리 가벼운 선택</strong> 하나만 골라봅니다.
      </p>

      <div class="field" style="margin-top:20px;">
        <label>1. 지금 나에게 가장 필요한 것은 무엇인가요?</label>
        <div class="chip-group">
          ${NEED_OPTIONS.map(
            (n) => `<button type="button" class="chip ${w.needed === n.label ? 'active' : ''}" data-select-need="${n.label}" title="${n.desc}">${n.label} · ${n.desc}</button>`
          ).join('')}
        </div>
      </div>

      <div class="field">
        <label for="ws-letgo">2. 오늘 당장 하지 않아도 되는 것 1가지 내려놓기</label>
        <div class="chip-group" style="margin-bottom:10px;">
          ${type.letGoExamples
            .map((ex) => `<button type="button" class="chip-suggestion" data-fill-letgo="${escapeHtml(ex)}">${escapeHtml(ex)}</button>`)
            .join('')}
        </div>
        <input id="ws-letgo" class="input" data-ws-autosave type="text" value="${escapeHtml(w.letGo)}" placeholder="오늘 밤에는 잠시 내려놓아도 괜찮은 생각이나 일" />
      </div>

      <div class="field">
        <label for="ws-exp">3. 24시간 안에 해볼 10분 작은 선택 (생각에서 행동으로)</label>
        <div class="chip-group" style="margin-bottom:10px;">
          ${type.experiments
            .map((ex) => `<button type="button" class="chip-suggestion" data-fill-exp="${escapeHtml(ex)}">${escapeHtml(ex)}</button>`)
            .join('')}
        </div>
        <textarea id="ws-exp" class="textarea" data-ws-autosave placeholder="예: 내일 오전 10분에 10분만 확인하고, 오늘 밤에는 메신저 알림을 꺼둔다.">${escapeHtml(w.experiment)}</textarea>
      </div>

      <div class="field">
        <label for="ws-support">4. 혼자 버티지 않을 도움 창구 · 선 긋기</label>
        <p class="field-help">혼자 밀어붙이기 버거워질 때 누구에게 가볍게 물어보거나, 어디서 잠시 멈출까요?</p>
        <input id="ws-support" class="input" data-ws-autosave type="text" value="${escapeHtml(w.supportLine)}" placeholder="예: '우선순위를 같이 정해주실 수 있을까요?'라고 물어보기 / 친한 친구에게 5분 말하기" />
      </div>

      <div class="field">
        <label for="ws-calm">5. 불안한 말 대신 오늘 나를 지켜줄 한 문장</label>
        <div class="chip-group" style="margin-bottom:10px;">
          ${type.calmingSentences
            .map((s) => `<button type="button" class="chip-suggestion" data-fill-calm="${escapeHtml(s)}">"${escapeHtml(s)}"</button>`)
            .join('')}
        </div>
        <input id="ws-calm" class="input" data-ws-autosave type="text" value="${escapeHtml(w.calmingSentence)}" placeholder="나에게 가장 편안하게 들리는 문장으로 고쳐 써보세요" />
      </div>

      <div class="step-actions">
        <button class="btn btn-ghost" data-ws-step="3">← 이전 단계</button>
        <button class="btn btn-primary" data-ws-next="5">오늘의 마음 안정 카드 완성하기 →</button>
      </div>
    </div>
  `;
}

function renderWsStep5(w, type) {
  const diffText = getTempDiffMessage(w.tempBefore, w.tempAfter);
  const cutNodeLabel = type.autoLoop[Math.max(0, Math.min(w.cutIndex ?? 1, type.autoLoop.length - 2))];
  const todayStr = new Date(w.createdAt || Date.now()).toLocaleDateString('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return `
    <div class="prescription-paper">
      <div class="prescription-head">
        <div>
          <span class="eyebrow" style="margin-bottom:8px;">💊 오늘의 마음 안정 카드</span>
          <h2 class="serif" style="font-size:24px;">${type.icon} ${type.name}</h2>
          <div style="font-size:13px;color:var(--ink-muted);margin-top:4px;">${todayStr} · 장면 마음 작업실</div>
        </div>
        <span class="stamp">장면 정리 완료</span>
      </div>

      <div class="loop-box" style="margin-top:0;">
        <span class="loop-label">✂️ 걱정 흐름 멈추기 요약</span>
        <div style="font-size:14px;display:grid;gap:8px;">
          <div><strong>반복되던 말:</strong> ${escapeHtml(w.innerVoice || type.tagline)}</div>
          <div><strong>✂️ 내가 고른 멈춤 지점:</strong> 「${cutNodeLabel}」 직후 · ${type.cutPoint}</div>
          <div style="color:var(--sage-dark);"><strong>🟢 오늘의 작은 선택:</strong> ${escapeHtml(w.experiment || '가벼운 행동 하나 선택하기')}</div>
        </div>
      </div>

      <div class="rx-grid">
        <div class="rx-block">
          <h4>📌 오늘의 장면</h4>
          <p>${escapeHtml(w.scene || '작성 생략')}</p>
        </div>
        <div class="rx-block">
          <h4>🫀 몸의 신호 & 눌러둔 마음</h4>
          <p>${escapeHtml([...(w.bodySignals || []), ...(w.erasedSenses || [])].join(', ') || '아직 잘 모르겠음 (비워둠)')}</p>
        </div>
        <div class="rx-block">
          <h4>✅ 확인된 사실</h4>
          <p>${escapeHtml(w.facts || '작성 생략')}</p>
        </div>
        <div class="rx-block">
          <h4>💭 아직 모르는 추측</h4>
          <p>${escapeHtml(w.guesses || '작성 생략')}</p>
        </div>
        <div class="rx-block">
          <h4>🌿 오늘 당장 안 해도 되는 것</h4>
          <p>${escapeHtml(w.letGo || type.letGoExamples[0])}</p>
        </div>
        <div class="rx-block">
          <h4>🤝 혼자 버티지 않을 도움 · 선 긋기</h4>
          <p>${escapeHtml(w.supportLine || '버거워지면 잠시 멈추고 편한 사람에게 말하기')}</p>
        </div>
      </div>

      ${
        w.hasRealityIssue
          ? `<div class="callout"><strong>⚠️ 따로 챙길 현실 문제:</strong> ${escapeHtml(w.realityNote || '실제 현실 조정이 필요한 부분 — 내 마음 탓으로 돌리지 않기')}</div>`
          : ''
      }

      <div class="rx-highlight">
        <span class="rx-highlight-label">✨ 오늘 나를 지켜줄 한 문장</span>
        <p class="rx-highlight-quote">“${escapeHtml(w.calmingSentence || type.calmingSentences[0])}”</p>
      </div>

      <div class="temp-wrap no-print">
        <div class="temp-header">
          <span style="font-size:14px;font-weight:600;">장면을 정리한 뒤, 지금 불안 온도는 몇 점인가요?</span>
          <span class="temp-value" id="temp-after-val">${w.tempBefore} → ${w.tempAfter} / 10</span>
        </div>
        <input type="range" min="1" max="10" value="${w.tempAfter}" id="ws-temp-after" class="range-slider" />
        <p id="temp-diff-text" style="margin:10px 0 0;font-size:13.5px;color:var(--sage-dark);">${diffText}</p>
      </div>

      <div class="step-actions no-print">
        <button class="btn btn-ghost" data-ws-step="4">← 수정하기</button>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button class="btn btn-secondary btn-sm" id="btn-download-png">🖼️ 이미지로 저장</button>
          <button class="btn btn-secondary btn-sm" id="btn-copy-md">📋 메모·노션용 복사</button>
          <button class="btn btn-secondary btn-sm" id="btn-print-rx">🖨️ 인쇄 / PDF</button>
          <button class="btn btn-primary" id="btn-save-journal">
            ${w.savedId ? '✓ 기록장에 업데이트' : '💾 마음 기록장에 저장'}
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderBreathingWidget(compact = false) {
  const b = state.breathing;
  const phaseLabel =
    b.phase === 'inhale'
      ? '천천히 들이마시기'
      : b.phase === 'hold'
      ? '부드럽게 머물기'
      : b.phase === 'exhale'
      ? '길게 내쉬기'
      : '4 · 2 · 6 호흡';
  const countLabel = b.running ? `${b.secondsLeft}초` : '시작을 눌러주세요';

  return `
    <div class="breath-card" style="${compact ? 'padding:20px;' : ''}">
      <div style="font-size:13px;font-weight:700;color:var(--sage);">몸을 안심시키는 천천히 내쉬기 호흡 (4초 들숨 · 2초 멈춤 · 6초 날숨)</div>
      <div class="breath-stage">
        <div class="breath-circle ${b.phase}" id="breath-circle">
          <span class="breath-phase-text" id="breath-phase-text">${phaseLabel}</span>
          <span class="breath-count" id="breath-count">${countLabel}</span>
        </div>
      </div>
      <div style="display:flex;justify-content:center;align-items:center;gap:12px;flex-wrap:wrap;">
        <button type="button" class="btn ${b.running ? 'btn-secondary' : 'btn-primary'} btn-sm" id="btn-toggle-breath">
          ${b.running ? '⏸ 잠시 멈추기' : '▶ 부드럽게 시작하기'}
        </button>
        <span style="font-size:13px;color:var(--ink-muted);" id="breath-cycles">완료한 호흡: ${b.cycles}회</span>
      </div>
    </div>
  `;
}

function renderGrounding() {
  const act = MICRO_BODY_ACTIONS[state.rouletteIndex % MICRO_BODY_ACTIONS.length];
  const bf = state.brakeForm;

  const parkedHtml =
    state.parkedDecisions.length > 0
      ? `
      <div style="margin-top:22px;padding-top:18px;border-top:1px dashed var(--border-strong);">
        <div style="font-size:13px;font-weight:700;color:var(--ink-secondary);margin-bottom:8px;">
          ⏳ 지금 브레이크에 걸어둔 결정 (${state.parkedDecisions.length}건)
        </div>
        <div class="parked-list">
          ${state.parkedDecisions
            .map((item) => {
              const status = formatRemainingTime(item.unlockAt);
              return `
              <div class="parked-item">
                <div>
                  <span class="parked-timer ${status.ready ? 'ready' : ''}">${status.label}</span>
                  <div style="font-size:14.5px;font-weight:600;margin-top:6px;">보류한 0/100 결정: “${escapeHtml(item.decision)}”</div>
                  <div style="font-size:13.5px;color:var(--sage-dark);margin-top:3px;">선택한 중간값: ${escapeHtml(item.midwayAction)}</div>
                </div>
                <button class="btn btn-ghost btn-sm" data-release-brake="${item.id}">
                  ${status.ready ? '✓ 확인 완료 · 비우기' : '보류 해제'}
                </button>
              </div>`;
            })
            .join('')}
        </div>
      </div>`
      : '';

  return `
    <div class="section-head">
      <div>
        <span class="eyebrow">🌿 지금 바로 진정 · 생각에서 몸으로</span>
        <h2>생각이 멈추지 않을 때는, 고민보다 몸과 브레이크가 먼저입니다.</h2>
        <p>불안할 때 몸에 쌓이는 긴장은 "더 생각하라"가 아니라 "잠깐 움직이라"는 신호입니다.</p>
      </div>
    </div>

    <div class="grounding-grid">
      <div>${renderBreathingWidget(false)}</div>

      <div class="action-roulette">
        <div>
          <span class="eyebrow" style="margin-bottom:8px;">⚡ 5분 가벼운 움직임</span>
          <h3 class="serif" style="font-size:20px;">가만히 고민하면 커지고, 움직이면 작아집니다</h3>
          <div class="roulette-card">
            <span class="roulette-duration">${act.duration}</span>
            <h3>${act.title}</h3>
            <p>${act.why}</p>
          </div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button class="btn btn-primary btn-sm" id="btn-next-action">🎲 다른 가벼운 행동 뽑기</button>
          <button class="btn btn-secondary btn-sm" data-start-type="overthinking">생각과잉 정리하러 가기 →</button>
        </div>
      </div>
    </div>

    <section class="brake-card">
      <span class="eyebrow" style="background:var(--terracotta-soft);color:var(--terracotta);">🛑 극단 결정 브레이크 · 결론 하루 미루기</span>
      <h3 class="serif" style="font-size:22px;margin-bottom:8px;">문제는 감정이 아니라, 감정이 올라올 때 ‘결론’까지 한꺼번에 튀는 속도입니다.</h3>
      <p style="font-size:14.5px;color:var(--ink-secondary);margin-top:0;">
        작은 불편함(1)이 순식간에 <strong>"다 그만두자 / 연락 끊자"(100)</strong>로 커질 때,
        감정을 억누르는 대신 <strong>결론만 잠시 미뤄두고</strong> 가벼운 <strong>중간 선택</strong>을 골라둡니다.
      </p>

      <div class="field" style="margin-top:18px;">
        <label for="brake-decision">1. 지금 당장 내리고 싶은 극단적인 결론은 무엇인가요?</label>
        <div class="chip-group" style="margin-bottom:10px;">
          ${BRAKE_DECISION_PRESETS.map(
            (p) => `<button type="button" class="chip-suggestion" data-fill-brake="${escapeHtml(p)}">"${escapeHtml(p)}"</button>`
          ).join('')}
        </div>
        <input id="brake-decision" class="input" type="text" value="${escapeHtml(bf.decision)}" placeholder="예: 그냥 다 접고 그만두자 / 이 관계 정리하자" />
      </div>

      <div class="field">
        <label>2. 이 결론을 얼마나 미뤄둘까요? (지금은 결정 쉬어가는 시간)</label>
        <div class="chip-group">
          ${[
            { h: 3, label: '3시간 뒤 다시 보기' },
            { h: 12, label: '12시간 뒤 (반나절 쉬기)' },
            { h: 24, label: '24시간 뒤 (내일 같은 시각)' },
          ]
            .map(
              (opt) =>
                `<button type="button" class="chip ${bf.hours === opt.h ? 'active' : ''}" data-brake-hours="${opt.h}">${opt.label}</button>`
            )
            .join('')}
        </div>
      </div>

      <div class="field" style="margin-bottom:16px;">
        <label>3. "다 하거나 다 엎기" 대신, 그사이에 해둘 가벼운 중간 선택 하나를 골라보세요</label>
        <div class="brake-midway-grid">
          ${BRAKE_MIDWAY_ACTIONS.map(
            (m, idx) => `
            <button type="button" class="midway-card ${bf.midwayIndex === idx ? 'selected' : ''}" data-brake-midway="${idx}">
              <span class="midway-badge">${m.level}</span>
              <strong>${m.title}</strong>
              <span>${m.desc}</span>
            </button>`
          ).join('')}
        </div>
      </div>

      <div style="display:flex;justify-content:flex-end;">
        <button type="button" class="btn btn-primary" id="btn-park-decision">🛑 결론 미뤄두고 중간 선택하기</button>
      </div>

      ${parkedHtml}
    </section>

    <div class="card" style="margin-top:24px;">
      <span class="eyebrow">🧠 검색·고민 멈춤 체크</span>
      <h3 class="serif" style="font-size:20px;margin-bottom:8px;">지금 더 검색하거나 고민하고 싶은 이유는 무엇인가요?</h3>
      <p style="font-size:14.5px;color:var(--ink-secondary);margin-top:0;">
        "더 많이 알면 안심될 거야" 하며 계속 찾아볼수록, 찾고 나서도 또 다른 걱정이 생깁니다.
      </p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px;">
        <button class="chip ${state.analysisCheck === 'curious' ? 'active' : ''}" data-analysis-check="curious">진짜 궁금해서 알아보는 중이에요</button>
        <button class="chip ${state.analysisCheck === 'anxious' ? 'active' : ''}" data-analysis-check="anxious">솔직히, 불안해서 안심하고 싶어요</button>
      </div>
      ${
        state.analysisCheck === 'curious'
          ? `<div class="callout sage" style="margin-top:16px;">좋아요! 그렇다면 <strong>"지금 꼭 필요한 정보 1개"</strong>만 정해두고, 찾은 뒤에는 바로 가벼운 행동으로 넘어가 보세요.</div>`
          : state.analysisCheck === 'anxious'
          ? `<div class="callout" style="margin-top:16px;">솔직하게 알아차린 것만으로 이미 절반은 멈췄어요. 지금은 검색창을 15분만 닫고, 위의 <strong>호흡이나 1분 행동</strong>부터 해본 뒤 <button class="btn btn-ghost btn-sm" style="padding:2px 8px;text-decoration:underline;" data-start-type="foggy">막연한 불안 장면 정리</button>로 넘어가 보세요.</div>`
          : ''
      }
    </div>
  `;
}

function renderLibraryCards(query) {
  const q = query.trim().toLowerCase();
  const filtered = PRINCIPLES_LIBRARY.filter(
    (p) =>
      !q ||
      p.title.toLowerCase().includes(q) ||
      p.tag.toLowerCase().includes(q) ||
      p.summary.toLowerCase().includes(q) ||
      p.body.toLowerCase().includes(q)
  );

  if (filtered.length === 0) {
    return `<div class="empty-state" style="grid-column:1 / -1;padding:40px 20px;">검색어와 맞는 내용이 없어요. 다른 단어로 찾아보세요.</div>`;
  }

  return filtered
    .map(
      (p) => `
      <article class="principle-card">
        <span class="principle-tag">${p.tag}</span>
        <h3>${p.title}</h3>
        <p class="summary">${p.summary}</p>
        <p class="body">${p.body}</p>
        <div class="principle-q"><strong>스스로에게 던져볼 질문:</strong> ${p.question}</div>
      </article>`
    )
    .join('');
}

function renderLibrary() {
  return `
    <div class="section-head">
      <div>
        <span class="eyebrow">📚 불안을 다루는 9가지 관점</span>
        <h2>불안에서 안정으로 가는 ${PRINCIPLES_LIBRARY.length}가지 마음 원리</h2>
        <p>불안을 없애려 싸우는 대신, 내 감각과 선택권을 되찾는 이야기들을 담았습니다.</p>
      </div>
      <input id="lib-search" class="input" style="max-width:300px;" type="search" placeholder="키워드 검색 (브레이크, 검색, 현실)" value="${escapeHtml(state.libraryQuery)}" />
    </div>

    <div class="library-grid" id="library-grid">
      ${renderLibraryCards(state.libraryQuery)}
    </div>
  `;
}

function renderJournalInsights(items) {
  if (items.length === 0) return '';

  // Temperature trend chart (last up to 8 entries, chronological left -> right)
  const recent = items.slice(0, 8).reverse();
  const w = 440;
  const h = 150;
  const padX = 28;
  const padY = 20;
  const chartW = w - padX * 2;
  const chartH = h - padY * 2;

  const toX = (i) => (recent.length === 1 ? w / 2 : padX + (i / (recent.length - 1)) * chartW);
  const toY = (val) => padY + chartH - ((Math.max(1, Math.min(10, val)) - 1) / 9) * chartH;

  const beforePts = recent.map((it, i) => `${toX(i).toFixed(1)},${toY(it.tempBefore || 5).toFixed(1)}`).join(' ');
  const afterPts = recent.map((it, i) => `${toX(i).toFixed(1)},${toY(it.tempAfter || 5).toFixed(1)}`).join(' ');

  const circles = recent
    .map((it, i) => {
      const x = toX(i).toFixed(1);
      const yB = toY(it.tempBefore || 5).toFixed(1);
      const yA = toY(it.tempAfter || 5).toFixed(1);
      return `
        <line x1="${x}" y1="${yB}" x2="${x}" y2="${yA}" stroke="#d5cbb9" stroke-dasharray="3,3" stroke-width="1.5" />
        <circle cx="${x}" cy="${yB}" r="4.5" fill="#c2714f" />
        <circle cx="${x}" cy="${yA}" r="5" fill="#486b5a" />
      `;
    })
    .join('');

  // Top recurring signals & erased senses
  const signalCounts = {};
  items.forEach((it) => {
    [...(it.bodySignals || []), ...(it.erasedSenses || [])].forEach((s) => {
      if (!s || s.includes('모르겠')) return;
      signalCounts[s] = (signalCounts[s] || 0) + 1;
    });
  });
  const topSignals = Object.entries(signalCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  return `
    <div class="insights-panel">
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong style="font-size:14px;">📈 최근 불안 온도 흐름 (장면 전 → 후)</strong>
          <span style="font-size:12px;color:var(--ink-muted);">
            <span style="color:#c2714f;font-weight:700;">● 전</span> &nbsp;
            <span style="color:#486b5a;font-weight:700;">● 후</span>
          </span>
        </div>
        <div class="chart-wrap">
          <svg viewBox="0 0 ${w} ${h}" width="100%" height="150" role="img" aria-label="불안 온도 변화 추이">
            <line x1="${padX}" y1="${toY(10)}" x2="${w - padX}" y2="${toY(10)}" stroke="#eee8dd" />
            <line x1="${padX}" y1="${toY(5)}" x2="${w - padX}" y2="${toY(5)}" stroke="#eee8dd" stroke-dasharray="4,4" />
            <line x1="${padX}" y1="${toY(1)}" x2="${w - padX}" y2="${toY(1)}" stroke="#eee8dd" />
            <text x="6" y="${toY(10) + 4}" font-size="10" fill="#7b8780">10</text>
            <text x="10" y="${toY(5) + 4}" font-size="10" fill="#7b8780">5</text>
            <text x="10" y="${toY(1) + 4}" font-size="10" fill="#7b8780">1</text>
            ${recent.length > 1 ? `<polyline fill="none" stroke="#c2714f" stroke-width="2" stroke-opacity="0.55" points="${beforePts}" />` : ''}
            ${recent.length > 1 ? `<polyline fill="none" stroke="#486b5a" stroke-width="2.5" points="${afterPts}" />` : ''}
            ${circles}
          </svg>
        </div>
      </div>

      <div>
        <strong style="font-size:14px;">🫀 자주 나타난 몸의 신호 · 눌러둔 마음</strong>
        <p style="font-size:12.5px;color:var(--ink-muted);margin:4px 0 8px;">
          반복해서 나타나는 신호는 내 신경계가 가장 먼저 보내는 알림입니다.
        </p>
        <div class="pattern-tags">
          ${
            topSignals.length > 0
              ? topSignals.map(([label, cnt]) => `<span class="pattern-tag">${escapeHtml(label)}<strong>${cnt}회</strong></span>`).join('')
              : `<span style="font-size:13px;color:var(--ink-muted);">기록이 조금 더 쌓이면 내 패턴이 여기에 나타납니다.</span>`
          }
        </div>
      </div>
    </div>
  `;
}

function renderJournal() {
  const items = state.journal;
  const total = items.length;

  let topTypeLabel = '—';
  let avgDrop = '—';
  if (total > 0) {
    const counts = {};
    let dropSum = 0;
    items.forEach((it) => {
      counts[it.typeId] = (counts[it.typeId] || 0) + 1;
      dropSum += (it.tempBefore || 0) - (it.tempAfter || 0);
    });
    const topId = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    topTypeLabel = getType(topId).shortName;
    const avg = (dropSum / total).toFixed(1);
    avgDrop = Number(avg) >= 0 ? `-${avg}도` : `+${Math.abs(Number(avg))}도`;
  }

  return `
    <div class="section-head">
      <div>
        <span class="eyebrow">📓 나만의 불안 → 안정 아카이브</span>
        <h2>내 마음 기록장</h2>
        <p>모든 기록은 이 브라우저(로컬)에만 보관됩니다. 성적표가 아니라, 다시 검토할 수 있는 내 삶의 관찰 자료입니다.</p>
      </div>
      <div class="journal-toolbar">
        <button class="btn btn-secondary btn-sm" id="btn-export-json">⬇️ 백업(JSON)</button>
        <button class="btn btn-secondary btn-sm" id="btn-import-json">⬆️ 복원</button>
        <input type="file" id="input-import-json" accept="application/json" style="display:none;" />
        <button class="btn btn-primary btn-sm" data-go-quiz>+ 새 장면 기록</button>
      </div>
    </div>

    <div class="stats-row">
      <div class="stat-card">
        <div class="stat-label">정리한 장면</div>
        <div class="stat-value">${total}건</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">자주 찾아온 불안</div>
        <div class="stat-value">${topTypeLabel}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">평균 불안 온도 변화</div>
        <div class="stat-value">${avgDrop}</div>
      </div>
    </div>

    ${renderJournalInsights(items)}

    ${
      total === 0
        ? `
        <div class="empty-state">
          <div style="font-size:36px;margin-bottom:10px;">📝</div>
          <h3 class="serif" style="font-size:20px;margin-bottom:8px;">아직 저장된 마음 처방전이 없어요</h3>
          <p style="color:var(--ink-secondary);max-width:440px;margin:0 auto 20px;font-size:14.5px;">
            가까운 불안 모습 하나를 골라 5단계 정리를 마치면, 나만의 마음 안정 카드와 10분 행동 기록이 여기에 차곡차곡 쌓입니다.
          </p>
          <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" data-go-quiz>내 불안 유형 찾기</button>
            <button class="btn btn-secondary btn-sm" id="btn-seed-sample">예시 기록 1건 채워보기</button>
          </div>
        </div>`
        : `
        <div class="journal-list">
          ${items
            .map((it) => {
              const t = getType(it.typeId);
              const dateStr = new Date(it.createdAt).toLocaleDateString('ko-KR', {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              });
              return `
              <article class="journal-item">
                <div class="journal-item-head">
                  <div style="display:flex;align-items:center;gap:10px;">
                    <span style="font-size:20px;">${t.icon}</span>
                    <div>
                      <strong>${t.name}</strong>
                      <span style="font-size:12.5px;color:var(--ink-muted);margin-left:8px;">${dateStr}</span>
                    </div>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span class="temp-pill">온도 ${it.tempBefore} → ${it.tempAfter}</span>
                    <button class="chip ${it.tried ? 'active' : ''}" data-toggle-tried="${it.id}">
                      ${it.tried ? '✓ 10분 실험 해봤어요' : '○ 실험 완료 체크'}
                    </button>
                  </div>
                </div>
                <p style="margin:0 0 8px;font-size:14.5px;"><strong>장면:</strong> ${escapeHtml(it.scene || '기록 생략')}</p>
                <p style="margin:0 0 8px;font-size:14px;color:var(--ink-secondary);"><strong>10분 작은 선택:</strong> ${escapeHtml(it.experiment || '—')}</p>
                <p style="margin:0 0 10px;font-family:var(--font-serif);color:var(--sage-dark);font-size:15px;">“${escapeHtml(it.calmingSentence)}”</p>

                <div class="reflection-box">
                  <label for="learned-${it.id}">🌱 해봤더니 어땠나요? (잘했다·못했다 평가 말고, 그냥 해본 느낌 한 줄)</label>
                  <div class="reflection-row">
                    <input id="learned-${it.id}" class="input" style="padding:9px 12px;font-size:13.5px;background:#fff;" type="text" value="${escapeHtml(it.learned || '')}" placeholder="예: 1시간 폰을 내려놓으니 생각보다 별일이 없었다 / 나랑 안 맞았다면 왜 그랬는지" />
                    <button class="btn btn-secondary btn-sm" data-save-learned="${it.id}">저장</button>
                  </div>
                </div>

                <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;flex-wrap:wrap;">
                  <button class="btn btn-ghost btn-sm" data-open-entry="${it.id}">🔍 안정 카드 다시 열기</button>
                  <button class="btn btn-ghost btn-sm" data-png-entry="${it.id}">🖼️ 이미지 저장</button>
                  <button class="btn btn-ghost btn-sm" data-copy-entry="${it.id}">📋 텍스트 복사</button>
                  <button class="btn btn-ghost btn-sm" data-delete-entry="${it.id}" style="color:#b85a5a;">삭제</button>
                </div>
              </article>`;
            })
            .join('')}
        </div>`
    }
  `;
}

/* ==================== MARKDOWN EXPORT ==================== */

function buildNotionMarkdown(entry) {
  const t = getType(entry.typeId);
  const dateStr = new Date(entry.createdAt || Date.now()).toLocaleDateString('ko-KR');
  const cutNode = t.autoLoop[Math.max(0, Math.min(entry.cutIndex ?? 1, t.autoLoop.length - 2))];
  return [
    `## 💊 오늘의 마음 안정 카드 — ${t.name} (${dateStr})`,
    `- **불안 온도 변화:** ${entry.tempBefore}/10 → ${entry.tempAfter}/10`,
    `- **장면:** ${entry.scene || '(미작성)'}`,
    `- **반복되던 내면의 말:** ${entry.innerVoice || t.tagline}`,
    `- **내가 고른 멈춤 지점:** 「${cutNode}」 직후`,
    `- **몸의 신호:** ${entry.bodySignals?.join(', ') || '(미선택)'}`,
    `- **확인된 사실:** ${entry.facts || '(미작성)'}`,
    `- **아직 모르는 추측:** ${entry.guesses || '(미작성)'}`,
    entry.hasRealityIssue ? `- **따로 챙길 현실 문제:** ${entry.realityNote || '현실 조정 필요'}` : null,
    `- **눌러둔 마음:** ${entry.erasedSenses?.join(', ') || '(비워둠)'}`,
    `- **지금 필요한 것:** ${entry.needed || '(미선택)'}`,
    `- **오늘 당장 안 해도 되는 것:** ${entry.letGo || t.letGoExamples[0]}`,
    `- **24시간 안에 해볼 10분 작은 선택:** ${entry.experiment || '(미작성)'}`,
    `- **혼자 버티지 않을 도움 · 선 긋기:** ${entry.supportLine || '(미작성)'}`,
    `- **오늘 나를 지켜줄 한 문장:** "${entry.calmingSentence || t.calmingSentences[0]}"`,
    entry.learned ? `- **해봤더니 느낀 점:** ${entry.learned}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

/* ==================== BREATHING ENGINE ==================== */

function toggleBreathing() {
  if (state.breathing.running) {
    stopBreathing();
    updateBreathingDom();
    return;
  }

  const sequence = [
    { phase: 'inhale', duration: 4, label: '천천히 들이마시기' },
    { phase: 'hold', duration: 2, label: '부드럽게 머물기' },
    { phase: 'exhale', duration: 6, label: '길게 내쉬기' },
  ];

  let seqIdx = 0;
  let left = sequence[0].duration;
  state.breathing.running = true;
  state.breathing.phase = sequence[0].phase;
  state.breathing.secondsLeft = left;
  updateBreathingDom();

  state.breathing.timerId = setInterval(() => {
    left -= 1;
    if (left <= 0) {
      seqIdx = (seqIdx + 1) % sequence.length;
      if (seqIdx === 0) {
        state.breathing.cycles += 1;
      }
      left = sequence[seqIdx].duration;
      state.breathing.phase = sequence[seqIdx].phase;
    }
    state.breathing.secondsLeft = left;
    updateBreathingDom();
  }, 1000);
}

function updateBreathingDom() {
  const circle = document.getElementById('breath-circle');
  const phaseEl = document.getElementById('breath-phase-text');
  const countEl = document.getElementById('breath-count');
  const btn = document.getElementById('btn-toggle-breath');
  const cyclesEl = document.getElementById('breath-cycles');
  if (!circle || !phaseEl || !countEl) return;

  const b = state.breathing;
  circle.className = `breath-circle ${b.phase}`;
  phaseEl.textContent =
    b.phase === 'inhale'
      ? '천천히 들이마시기'
      : b.phase === 'hold'
      ? '부드럽게 머물기'
      : b.phase === 'exhale'
      ? '길게 내쉬기'
      : '4 · 2 · 6 호흡';
  countEl.textContent = b.running ? `${b.secondsLeft}초` : '시작을 눌러주세요';
  if (btn) {
    btn.textContent = b.running ? '⏸ 잠시 멈추기' : '▶ 부드럽게 시작하기';
    btn.className = `btn ${b.running ? 'btn-secondary' : 'btn-primary'} btn-sm`;
  }
  if (cyclesEl) {
    cyclesEl.textContent = `완료한 호흡: ${b.cycles}회`;
  }
}

/* ==================== EVENT BINDING ==================== */

function syncWorkshopInputs() {
  const w = state.workshop;
  const val = (id) => document.getElementById(id)?.value;
  if (document.getElementById('ws-scene')) w.scene = val('ws-scene');
  if (document.getElementById('ws-voice')) w.innerVoice = val('ws-voice');
  if (document.getElementById('ws-facts')) w.facts = val('ws-facts');
  if (document.getElementById('ws-guesses')) w.guesses = val('ws-guesses');
  if (document.getElementById('ws-reality-note')) w.realityNote = val('ws-reality-note');
  if (document.getElementById('ws-letgo')) w.letGo = val('ws-letgo');
  if (document.getElementById('ws-exp')) w.experiment = val('ws-exp');
  if (document.getElementById('ws-support')) w.supportLine = val('ws-support');
  if (document.getElementById('ws-calm')) w.calmingSentence = val('ws-calm');
  saveDraft();
}

function bindLoopEvents() {
  document.querySelectorAll('[data-cut-idx]').forEach((el) => {
    el.addEventListener('click', () => {
      const scope = el.getAttribute('data-cut-scope');
      const idx = Number(el.getAttribute('data-cut-idx'));
      const type = scope === 'quiz' ? state.quizResult?.primary : getType(state.workshop.typeId);
      if (!type) return;
      const clamped = Math.min(idx, type.autoLoop.length - 2);
      if (scope === 'quiz') {
        state.quizCutIndex = clamped;
      } else {
        syncWorkshopInputs();
        state.workshop.cutIndex = clamped;
        saveDraft();
      }
      const container = document.getElementById(`loop-box-${scope}`);
      if (container) {
        container.outerHTML = renderInteractiveLoop(type, clamped, scope);
        bindLoopEvents();
      }
    });
  });
}

function bindViewEvents() {
  bindLoopEvents();

  // Draft resume / discard on Home
  const resumeBtn = document.getElementById('btn-resume-draft');
  if (resumeBtn) {
    resumeBtn.addEventListener('click', () => {
      const draft = loadDraft();
      if (!draft) return;
      state.workshop = { ...createEmptyWorkshop(draft.typeId), ...draft };
      navigate('workshop');
    });
  }

  const discardBtn = document.getElementById('btn-discard-draft');
  if (discardBtn) {
    discardBtn.addEventListener('click', () => {
      clearDraft();
      showToast('임시저장된 초안을 비웠어요.');
      render();
    });
  }

  // Start workshop by type
  document.querySelectorAll('[data-start-type]').forEach((el) => {
    el.addEventListener('click', () => startWorkshop(el.getAttribute('data-start-type')));
  });

  const startFromQuizBtn = document.getElementById('btn-start-from-quiz');
  if (startFromQuizBtn && state.quizResult?.primary) {
    startFromQuizBtn.addEventListener('click', () => {
      startWorkshop(state.quizResult.primary.id, state.quizCutIndex);
    });
  }

  const sendFbBtn = document.getElementById('btn-send-quiz-feedback');
  if (sendFbBtn && state.quizResult) {
    sendFbBtn.addEventListener('click', async () => {
      const inp = document.getElementById('quiz-anon-feedback');
      const text = inp?.value.trim() || '';
      if (!text) {
        showToast('보낼 한 줄을 적어주세요.');
        return;
      }
      sendFbBtn.disabled = true;
      sendFbBtn.textContent = '전달 중...';
      const ok = await submitAnonymousSurvey({ feedback: text, source: '결과 피드백' });
      if (ok) {
        state.quizResult.feedbackSent = true;
        showToast('익명으로 잘 전달되었어요. 고맙습니다!');
        render();
      } else {
        sendFbBtn.disabled = false;
        sendFbBtn.textContent = '익명 보내기';
        showToast('전달에 실패했어요. 잠시 후 다시 시도해 주세요.');
      }
    });
  }

  document.querySelectorAll('[data-go-quiz]').forEach((el) => {
    el.addEventListener('click', () => {
      state.quizIndex = 0;
      state.quizAnswers = [];
      navigate('quiz');
    });
  });

  document.querySelectorAll('[data-go-grounding]').forEach((el) => {
    el.addEventListener('click', () => navigate('grounding'));
  });

  document.querySelectorAll('[data-go-library]').forEach((el) => {
    el.addEventListener('click', () => navigate('library'));
  });

  // Quiz options (multi-select up to 2 with 1st/2nd priority)
  const advanceQuiz = () => {
    if (state.quizIndex < DIAGNOSTIC_QUESTIONS.length - 1) {
      state.quizIndex += 1;
      window.scrollTo({ top: 0, behavior: 'smooth' });
      render();
    } else {
      computeQuizResult();
      navigate('quizResult');
    }
  };

  document.querySelectorAll('[data-quiz-option]').forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.getAttribute('data-quiz-option'));
      const current = Array.isArray(state.quizAnswers[state.quizIndex])
        ? [...state.quizAnswers[state.quizIndex]]
        : [];
      const pos = current.indexOf(idx);
      if (pos >= 0) {
        current.splice(pos, 1);
      } else if (current.length < 2) {
        current.push(idx);
      } else {
        showToast('최대 2개까지 고를 수 있어요. 기존 선택을 다시 누르면 해제됩니다.');
        return;
      }
      state.quizAnswers[state.quizIndex] = current;

      // Update option buttons & status in-place (no fade flash)
      document.querySelectorAll('[data-quiz-option]').forEach((btn) => {
        const bIdx = Number(btn.getAttribute('data-quiz-option'));
        const r = current.indexOf(bIdx);
        btn.classList.toggle('selected', r === 0);
        btn.classList.toggle('selected-second', r === 1);
        const badgeEl = btn.lastElementChild;
        if (badgeEl) {
          if (r === 0) {
            badgeEl.outerHTML = '<span class="rank-pill">1순위</span>';
          } else if (r === 1) {
            badgeEl.outerHTML = '<span class="rank-pill second">2순위</span>';
          } else {
            badgeEl.outerHTML = '<span style="color:var(--ink-muted);font-size:13px;">선택</span>';
          }
        }
      });

      const statusEl = document.getElementById('quiz-status-text');
      if (statusEl) {
        statusEl.textContent =
          current.length === 0
            ? '최대 2개까지 고를 수 있어요. 1개만 골라도 바로 넘어갈 수 있습니다.'
            : current.length === 1
            ? '1순위 선택 완료! 하나 더 겹치는 게 있다면 2순위로 추가하거나, 바로 다음으로 넘어가세요.'
            : '1·2순위 2개 선택 완료! 충분합니다. 다음 질문으로 넘어가 볼까요?';
      }

      const nextBtn = document.getElementById('btn-quiz-next');
      if (nextBtn) {
        const disabled = current.length === 0;
        nextBtn.disabled = disabled;
        nextBtn.style.opacity = disabled ? '.45' : '';
        nextBtn.style.cursor = disabled ? 'not-allowed' : '';
      }
    });
  });

  const quizNextBtn = document.getElementById('btn-quiz-next');
  if (quizNextBtn) {
    quizNextBtn.addEventListener('click', () => {
      const current = state.quizAnswers[state.quizIndex];
      if (!Array.isArray(current) || current.length === 0) return;
      advanceQuiz();
    });
  }

  const quizSkipBtn = document.getElementById('btn-quiz-skip');
  if (quizSkipBtn) {
    quizSkipBtn.addEventListener('click', () => {
      state.quizAnswers[state.quizIndex] = [];
      showToast('고르기 어려우면 건너뛰어도 괜찮아요.');
      advanceQuiz();
    });
  }

  const prevBtn = document.querySelector('[data-quiz-prev]');
  if (prevBtn) {
    prevBtn.addEventListener('click', () => {
      if (state.quizIndex > 0) {
        state.quizIndex -= 1;
        render();
      }
    });
  }

  const retakeBtn = document.querySelector('[data-retake-quiz]');
  if (retakeBtn) {
    retakeBtn.addEventListener('click', () => {
      state.quizIndex = 0;
      state.quizAnswers = [];
      navigate('quiz');
    });
  }

  // Workshop auto-save on input
  document.querySelectorAll('[data-ws-autosave]').forEach((el) => {
    el.addEventListener('input', syncWorkshopInputs);
  });

  // Workshop navigation & inputs
  const typeSwitch = document.getElementById('ws-type-switch');
  if (typeSwitch) {
    typeSwitch.addEventListener('change', (e) => {
      syncWorkshopInputs();
      const newType = getType(e.target.value);
      state.workshop.typeId = newType.id;
      state.workshop.cutIndex = 1;
      if (!state.workshop.calmingSentence) {
        state.workshop.calmingSentence = newType.calmingSentences[0];
      }
      saveDraft();
      render();
    });
  }

  document.querySelectorAll('[data-ws-step], [data-ws-next]').forEach((el) => {
    el.addEventListener('click', () => {
      syncWorkshopInputs();
      stopBreathing();
      const next = Number(el.getAttribute('data-ws-step') || el.getAttribute('data-ws-next'));
      state.workshop.step = next;
      window.scrollTo({ top: 0, behavior: 'smooth' });
      render();
    });
  });

  document.querySelectorAll('[data-fill-voice]').forEach((el) => {
    el.addEventListener('click', () => {
      const text = el.getAttribute('data-fill-voice');
      state.workshop.innerVoice = text;
      const input = document.getElementById('ws-voice');
      if (input) input.value = text;
      saveDraft();
    });
  });

  // In-place toggle without full re-render jump
  document.querySelectorAll('[data-toggle-body]').forEach((el) => {
    el.addEventListener('click', () => {
      const sig = el.getAttribute('data-toggle-body');
      const arr = state.workshop.bodySignals;
      const idx = arr.indexOf(sig);
      if (idx >= 0) {
        arr.splice(idx, 1);
        el.classList.remove('active');
      } else {
        arr.push(sig);
        el.classList.add('active');
      }
      saveDraft();
    });
  });

  document.querySelectorAll('[data-toggle-sense]').forEach((el) => {
    el.addEventListener('click', () => {
      const s = el.getAttribute('data-toggle-sense');
      const arr = state.workshop.erasedSenses;
      const idx = arr.indexOf(s);
      if (idx >= 0) {
        arr.splice(idx, 1);
        el.classList.remove('active');
      } else {
        arr.push(s);
        el.classList.add('active');
      }
      saveDraft();
    });
  });

  const tempBefore = document.getElementById('ws-temp-before');
  if (tempBefore) {
    tempBefore.addEventListener('input', (e) => {
      state.workshop.tempBefore = Number(e.target.value);
      const label = document.getElementById('temp-before-val');
      if (label) label.textContent = `${state.workshop.tempBefore} / 10`;
      saveDraft();
    });
  }

  const realityCheck = document.getElementById('ws-reality-check');
  if (realityCheck) {
    realityCheck.addEventListener('change', (e) => {
      state.workshop.hasRealityIssue = e.target.checked;
      const wrap = document.getElementById('ws-reality-wrap');
      if (wrap) wrap.style.display = e.target.checked ? 'block' : 'none';
      saveDraft();
    });
  }

  document.querySelectorAll('[data-select-need]').forEach((el) => {
    el.addEventListener('click', () => {
      state.workshop.needed = el.getAttribute('data-select-need');
      document.querySelectorAll('[data-select-need]').forEach((btn) => {
        btn.classList.toggle('active', btn === el);
      });
      saveDraft();
    });
  });

  document.querySelectorAll('[data-fill-letgo]').forEach((el) => {
    el.addEventListener('click', () => {
      const t = el.getAttribute('data-fill-letgo');
      state.workshop.letGo = t;
      const inp = document.getElementById('ws-letgo');
      if (inp) inp.value = t;
      saveDraft();
    });
  });

  document.querySelectorAll('[data-fill-exp]').forEach((el) => {
    el.addEventListener('click', () => {
      const t = el.getAttribute('data-fill-exp');
      state.workshop.experiment = t;
      const inp = document.getElementById('ws-exp');
      if (inp) inp.value = t;
      saveDraft();
    });
  });

  document.querySelectorAll('[data-fill-calm]').forEach((el) => {
    el.addEventListener('click', () => {
      const t = el.getAttribute('data-fill-calm');
      state.workshop.calmingSentence = t;
      const inp = document.getElementById('ws-calm');
      if (inp) inp.value = t;
      saveDraft();
    });
  });

  // Fixed smooth slider update on Step 5 (no full render!)
  const tempAfter = document.getElementById('ws-temp-after');
  if (tempAfter) {
    tempAfter.addEventListener('input', (e) => {
      state.workshop.tempAfter = Number(e.target.value);
      const valEl = document.getElementById('temp-after-val');
      const diffEl = document.getElementById('temp-diff-text');
      if (valEl) valEl.textContent = `${state.workshop.tempBefore} → ${state.workshop.tempAfter} / 10`;
      if (diffEl) diffEl.textContent = getTempDiffMessage(state.workshop.tempBefore, state.workshop.tempAfter);
      saveDraft();
    });
  }

  const pngBtn = document.getElementById('btn-download-png');
  if (pngBtn) {
    pngBtn.addEventListener('click', () => {
      const ok = downloadPrescriptionPng(state.workshop, getType(state.workshop.typeId));
      showToast(ok ? '처방전 요약 카드(PNG)를 저장했어요.' : '이미지 저장을 지원하지 않는 환경입니다.');
    });
  }

  const copyMdBtn = document.getElementById('btn-copy-md');
  if (copyMdBtn) {
    copyMdBtn.addEventListener('click', async () => {
      const md = buildNotionMarkdown(state.workshop);
      try {
        await navigator.clipboard.writeText(md);
        showToast('노션에 바로 붙여넣을 수 있게 마크다운을 복사했어요.');
      } catch {
        showToast('복사에 실패했어요. 브라우저 권한을 확인해주세요.');
      }
    });
  }

  const printBtn = document.getElementById('btn-print-rx');
  if (printBtn) {
    printBtn.addEventListener('click', () => window.print());
  }

  const saveBtn = document.getElementById('btn-save-journal');
  if (saveBtn) {
    saveBtn.addEventListener('click', () => {
      const w = state.workshop;
      if (w.savedId) {
        const idx = state.journal.findIndex((it) => it.id === w.savedId);
        if (idx >= 0) {
          state.journal[idx] = { ...state.journal[idx], ...w };
        }
      } else {
        const id = `rx_${Date.now()}`;
        w.savedId = id;
        state.journal.unshift({
          ...w,
          id,
          createdAt: Date.now(),
          tried: false,
        });
      }
      clearDraft();
      saveJournal();
      showToast('오늘의 안정 처방전을 마음 기록장에 저장했어요.');
      render();
    });
  }

  // Breathing & Grounding
  const breathBtn = document.getElementById('btn-toggle-breath');
  if (breathBtn) {
    breathBtn.addEventListener('click', toggleBreathing);
  }

  const nextActBtn = document.getElementById('btn-next-action');
  if (nextActBtn) {
    nextActBtn.addEventListener('click', () => {
      state.rouletteIndex = (state.rouletteIndex + 1) % MICRO_BODY_ACTIONS.length;
      render();
    });
  }

  // 1->100 Brake events
  const brakeInput = document.getElementById('brake-decision');
  if (brakeInput) {
    brakeInput.addEventListener('input', (e) => {
      state.brakeForm.decision = e.target.value;
    });
  }

  document.querySelectorAll('[data-fill-brake]').forEach((el) => {
    el.addEventListener('click', () => {
      const text = el.getAttribute('data-fill-brake');
      state.brakeForm.decision = text;
      const inp = document.getElementById('brake-decision');
      if (inp) inp.value = text;
    });
  });

  document.querySelectorAll('[data-brake-hours]').forEach((el) => {
    el.addEventListener('click', () => {
      state.brakeForm.hours = Number(el.getAttribute('data-brake-hours'));
      document.querySelectorAll('[data-brake-hours]').forEach((b) => b.classList.toggle('active', b === el));
    });
  });

  document.querySelectorAll('[data-brake-midway]').forEach((el) => {
    el.addEventListener('click', () => {
      state.brakeForm.midwayIndex = Number(el.getAttribute('data-brake-midway'));
      document.querySelectorAll('[data-brake-midway]').forEach((c) => c.classList.toggle('selected', c === el));
    });
  });

  const parkBtn = document.getElementById('btn-park-decision');
  if (parkBtn) {
    parkBtn.addEventListener('click', () => {
      const decision = (document.getElementById('brake-decision')?.value || state.brakeForm.decision).trim();
      if (!decision) {
        showToast('유예할 0/100 결정을 한 줄 적어주세요.');
        return;
      }
      const midway = BRAKE_MIDWAY_ACTIONS[state.brakeForm.midwayIndex] || BRAKE_MIDWAY_ACTIONS[0];
      state.parkedDecisions.unshift({
        id: `brk_${Date.now()}`,
        decision,
        midwayAction: `${midway.level} · ${midway.title}`,
        createdAt: Date.now(),
        unlockAt: Date.now() + state.brakeForm.hours * 3600 * 1000,
      });
      state.brakeForm.decision = '';
      saveParkedDecisions();
      showToast(`${state.brakeForm.hours}시간 브레이크를 걸었어요. 지금은 중간값만 하면 충분합니다.`);
      render();
    });
  }

  document.querySelectorAll('[data-release-brake]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-release-brake');
      state.parkedDecisions = state.parkedDecisions.filter((d) => d.id !== id);
      saveParkedDecisions();
      showToast('유예 목록에서 정리했어요.');
      render();
    });
  });

  document.querySelectorAll('[data-analysis-check]').forEach((el) => {
    el.addEventListener('click', () => {
      state.analysisCheck = el.getAttribute('data-analysis-check');
      render();
    });
  });

  // Library search (in-place update without fade flash)
  const libSearch = document.getElementById('lib-search');
  if (libSearch) {
    libSearch.addEventListener('input', (e) => {
      state.libraryQuery = e.target.value;
      const grid = document.getElementById('library-grid');
      if (grid) grid.innerHTML = renderLibraryCards(state.libraryQuery);
    });
  }

  // Journal actions
  const exportJsonBtn = document.getElementById('btn-export-json');
  if (exportJsonBtn) {
    exportJsonBtn.addEventListener('click', () => {
      const payload = {
        version: 2,
        exportedAt: new Date().toISOString(),
        journal: state.journal,
        parkedDecisions: state.parkedDecisions,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `장면_마음기록장_백업_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('마음 기록장을 JSON 파일로 백업했어요.');
    });
  }

  const importJsonBtn = document.getElementById('btn-import-json');
  const importInput = document.getElementById('input-import-json');
  if (importJsonBtn && importInput) {
    importJsonBtn.addEventListener('click', () => importInput.click());
    importInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (Array.isArray(data.journal)) {
          const existingIds = new Set(state.journal.map((it) => it.id));
          const merged = [...data.journal.filter((it) => !existingIds.has(it.id)), ...state.journal];
          state.journal = merged;
          saveJournal();
        }
        if (Array.isArray(data.parkedDecisions)) {
          const existingB = new Set(state.parkedDecisions.map((it) => it.id));
          state.parkedDecisions = [...data.parkedDecisions.filter((it) => !existingB.has(it.id)), ...state.parkedDecisions];
          saveParkedDecisions();
        }
        showToast('백업 기록을 안전하게 복원했어요.');
        render();
      } catch {
        showToast('올바른 백업 JSON 파일이 아닙니다.');
      }
    });
  }

  const seedBtn = document.getElementById('btn-seed-sample');
  if (seedBtn) {
    seedBtn.addEventListener('click', () => {
      state.journal.unshift({
        id: `rx_sample_${Date.now()}`,
        typeId: 'attachment',
        cutIndex: 1,
        scene: '낮에 보낸 제안 메시지에 반나절째 답장이 없어서 계속 휴대폰을 확인했다.',
        innerVoice: '내가 이상하게 말했나? 혹시 싫어졌나?',
        bodySignals: ['가슴 답답함 · 두근거림'],
        tempBefore: 8,
        facts: '오후 2시에 메시지를 보냈고 아직 답장이 오지 않았다.',
        guesses: '상대가 나를 싫어하게 되거나 관계가 멀어질 것 같다.',
        hasRealityIssue: false,
        realityNote: '',
        erasedSenses: ['무서웠다 · 버거웠다'],
        needed: '확인',
        letGo: '상대의 침묵을 내 잘못으로 해석하는 자동 추측',
        experiment: '"내일까지 확인이 필요해서요. 가능할 때 알려주세요"라고 담백하게 한 번 묻고 1시간 휴대폰 내려놓기',
        supportLine: '추측이 다시 올라오면 10분 산책하며 몸 긴장 풀기',
        calmingSentence: '답장이 늦은 것은 사실이지만, 나를 싫어한다는 것은 아직 모르는 일이다.',
        tempAfter: 4,
        learned: '1시간 뒤 차분히 확인하니 그냥 회의 중이었다. 확인 1번으로 충분했다.',
        createdAt: Date.now(),
        tried: true,
      });
      saveJournal();
      showToast('예시 기록 1건을 불러왔어요.');
      render();
    });
  }

  document.querySelectorAll('[data-toggle-tried]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-toggle-tried');
      const item = state.journal.find((it) => it.id === id);
      if (item) {
        item.tried = !item.tried;
        saveJournal();
        render();
      }
    });
  });

  document.querySelectorAll('[data-save-learned]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-save-learned');
      const item = state.journal.find((it) => it.id === id);
      const inp = document.getElementById(`learned-${id}`);
      if (item && inp) {
        item.learned = inp.value.trim();
        if (item.learned) item.tried = true;
        saveJournal();
        showToast('실험 후 알게 된 관찰을 기록했어요.');
        render();
      }
    });
  });

  document.querySelectorAll('[data-open-entry]').forEach((el) => {
    el.addEventListener('click', () => {
      openJournalEntryInWorkshop(el.getAttribute('data-open-entry'));
    });
  });

  document.querySelectorAll('[data-png-entry]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-png-entry');
      const item = state.journal.find((it) => it.id === id);
      if (!item) return;
      const ok = downloadPrescriptionPng(item, getType(item.typeId));
      showToast(ok ? '처방전 요약 카드(PNG)를 저장했어요.' : '이미지 저장에 실패했어요.');
    });
  });

  document.querySelectorAll('[data-copy-entry]').forEach((el) => {
    el.addEventListener('click', async () => {
      const id = el.getAttribute('data-copy-entry');
      const item = state.journal.find((it) => it.id === id);
      if (!item) return;
      try {
        await navigator.clipboard.writeText(buildNotionMarkdown(item));
        showToast('기록을 노션용 마크다운으로 복사했어요.');
      } catch {
        showToast('복사에 실패했어요.');
      }
    });
  });

  document.querySelectorAll('[data-delete-entry]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-delete-entry');
      state.journal = state.journal.filter((it) => it.id !== id);
      saveJournal();
      showToast('기록을 삭제했어요.');
      render();
    });
  });
}

/* ==================== INIT ==================== */

document.querySelectorAll('[data-nav]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-nav');
    if (target === 'quiz') {
      state.quizIndex = 0;
      state.quizAnswers = [];
    }
    navigate(target);
  });
});

updateJournalBadge();
render();
