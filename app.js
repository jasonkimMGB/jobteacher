const STORAGE_KEY = "vocationalQuizWrongNotesByDate";
const AUTH_SESSION_KEY = "vocationalQuizAuthHash";
const THEME_STORAGE_KEY = "vocationalQuizTheme";
const AUTO_NEXT_STORAGE_KEY = "vocationalQuizAutoNextSeconds";

// 접속 암호의 SHA-256 해시값 (원문 비노출)
const EXPECTED_PASSWORD_HASH = "e8251fc4f213a10f4cbacd2d2221f48a4160fdf10019ffae0b7b4f26a978d264";

const ICON_HIDE_OPTIONS = "▲";
const ICON_SHOW_OPTIONS = "▼";

let units = [];
let questions = [];
let currentQuestions = [];
let currentIndex = 0;
let selectedChoice = null;
let mode = "test"; // "test" | "review"
let activeUnitId = null;
let activeReviewDate = null;
let sessionCorrect = 0;
let sessionWrong = 0;
let sessionWrongNumbers = [];
let selectedDashboardDate = "";
let wrongRateChart = null;
let isLoggedInState = false;
let autoNextTimeoutId = null;
let autoNextIntervalId = null;
let isAutoNextPaused = false;
let isHeaderOptionsExpanded = true;

// 단원명 앞 10자까지만 간략 표시
function formatShortUnitTitle(title, maxLen = 10) {
  if (!title) return "";
  return title.length > maxLen ? `${title.slice(0, maxLen)}…` : title;
}

// 상단 옵션 영역 보이기/숨기기 상태 및 아이콘/문구 제어
function setHeaderOptionsExpanded(expanded) {
  isHeaderOptionsExpanded = Boolean(expanded);
  const panelEl = document.getElementById("header-options-panel");
  const toggleBtn = document.getElementById("header-options-toggle");
  const iconEl = document.getElementById("header-options-toggle-icon");
  const labelEl = document.getElementById("header-options-toggle-label");

  if (panelEl) {
    panelEl.classList.toggle("d-none", !isHeaderOptionsExpanded);
  }
  if (toggleBtn) {
    toggleBtn.setAttribute("aria-expanded", String(isHeaderOptionsExpanded));
  }
  if (iconEl) {
    iconEl.textContent = isHeaderOptionsExpanded ? ICON_HIDE_OPTIONS : ICON_SHOW_OPTIONS;
  }
  if (labelEl) {
    labelEl.textContent = isHeaderOptionsExpanded ? "옵션 숨기기" : "옵션 보이기";
  }
}

function toggleHeaderOptions() {
  clearActiveFocus();
  setHeaderOptionsExpanded(!isHeaderOptionsExpanded);
}

// 모바일 터치 잔상 및 포커스 초기화 유틸리티
function clearActiveFocus() {
  if (document.activeElement && typeof document.activeElement.blur === "function") {
    document.activeElement.blur();
  }
}

// 오답 시 화면 3회 블링크 효과
function triggerWrongBlinkEffect() {
  document.body.classList.remove("screen-blink-wrong");
  void document.body.offsetWidth;
  document.body.classList.add("screen-blink-wrong");
  setTimeout(() => {
    document.body.classList.remove("screen-blink-wrong");
  }, 1000);
}

// 정답 자동 전환 시간(초) 설정 관리
function getSavedAutoNextDelay() {
  const saved = Number(localStorage.getItem(AUTO_NEXT_STORAGE_KEY));
  const allowed = [0, 1, 2, 3, 5, 10];
  return allowed.includes(saved) ? saved : 0;
}

function initAutoNextSelect() {
  const selectEl = document.getElementById("auto-next-select");
  if (!selectEl) return;
  selectEl.value = String(getSavedAutoNextDelay());
}

function onChangeAutoNextDelay(value) {
  const seconds = Number(value);
  localStorage.setItem(AUTO_NEXT_STORAGE_KEY, String(seconds));
}

function clearAutoNextTimers() {
  if (autoNextTimeoutId !== null) {
    clearTimeout(autoNextTimeoutId);
    autoNextTimeoutId = null;
  }
  if (autoNextIntervalId !== null) {
    clearInterval(autoNextIntervalId);
    autoNextIntervalId = null;
  }
  isAutoNextPaused = false;
}

function pauseAutoNextTimer(reasonText = "자동 전환 일시 중지됨 (다시 터치 또는 다음 버튼으로 이동)") {
  if (autoNextTimeoutId === null && autoNextIntervalId === null) return false;

  clearAutoNextTimers();
  isAutoNextPaused = true;

  const countdownEl = document.getElementById("auto-next-countdown");
  const modalCountdownEl = document.getElementById("modal-auto-next-countdown");
  const modalHintEl = document.getElementById("modal-touch-hint");

  if (countdownEl) {
    countdownEl.className = "small text-warning fw-semibold text-center mt-3";
    countdownEl.style.letterSpacing = "normal";
    countdownEl.textContent = reasonText;
  }
  if (modalCountdownEl) {
    modalCountdownEl.className = "small text-warning fw-semibold mt-3 text-center";
    modalCountdownEl.style.letterSpacing = "normal";
    modalCountdownEl.textContent = reasonText;
  }
  if (modalHintEl) {
    modalHintEl.textContent = "다시 터치하면 다음 문제로 이동합니다";
  }
  return true;
}

function startAutoNextTimer(seconds, isCorrect = true) {
  clearAutoNextTimers();
  if (!seconds || seconds <= 0) return;

  isAutoNextPaused = false;

  // 전체 대기 시간(초)에 비례해 최대 8개의 큰 점(●)으로 차분하게 표시
  const totalDots = Math.min(8, Math.max(3, Math.round(seconds * 2)));
  const stepMs = (seconds * 1000) / totalDots;
  let remainingDots = totalDots;

  const updateDotsUI = (count) => {
    const dotsText = count > 0 ? Array(count).fill("●").join(" ") : "";
    const countdownEl = document.getElementById("auto-next-countdown");
    const modalCountdownEl = document.getElementById("modal-auto-next-countdown");

    if (countdownEl) {
      countdownEl.className = "small text-primary text-center mt-3";
      countdownEl.style.letterSpacing = "0.25em";
      countdownEl.textContent = dotsText;
    }
    if (modalCountdownEl) {
      modalCountdownEl.className = "small text-primary mt-3 text-center";
      modalCountdownEl.style.letterSpacing = "0.25em";
      modalCountdownEl.textContent = dotsText;
    }
  };

  updateDotsUI(remainingDots);

  autoNextIntervalId = setInterval(() => {
    remainingDots -= 1;
    if (remainingDots > 0) {
      updateDotsUI(remainingDots);
    }
  }, stepMs);

  autoNextTimeoutId = setTimeout(() => {
    clearAutoNextTimers();
    nextQuestion();
  }, seconds * 1000);
}

// 자동 전환 작동 중 화면 터치 시 일시 중지 (버튼/입력창/옵션 컨트롤 제외)
function handleScreenTouchPause(event) {
  if (selectedChoice === null) return;
  if (autoNextTimeoutId === null && autoNextIntervalId === null) return;

  if (event.target.closest("#choice-explanation-modal")) return;
  if (event.target.closest("#next-button, #google-ai-search-btn, header, button, select, input")) return;

  pauseAutoNextTimer();
}

document.addEventListener("pointerdown", handleScreenTouchPause);

// 해설 모달 터치 시: 자동 전환 작동 중이면 1차 터치로 일시 중지, 중지 상태(또는 자동OFF)면 다음 문제 이동
function onModalTouch(event) {
  if (event) event.stopPropagation();
  if (selectedChoice === null) return;

  if (autoNextTimeoutId !== null || autoNextIntervalId !== null) {
    pauseAutoNextTimer();
    return;
  }

  nextQuestion();
}

// 테마(라이트/다크) 초기화 및 전환 - 버튼에 현재 상태 표시
function getSavedTheme() {
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  return saved === "dark" ? "dark" : "light";
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-bs-theme", theme);
  localStorage.setItem(THEME_STORAGE_KEY, theme);

  const toggleBtn = document.getElementById("theme-toggle-btn");
  if (toggleBtn) {
    toggleBtn.textContent = theme === "dark" ? "다크" : "라이트";
  }

  if (document.getElementById("dailyGrowthChart")) {
    renderDashboardChart();
  }
}

function toggleTheme() {
  clearActiveFocus();
  const current = document.documentElement.getAttribute("data-bs-theme") || "light";
  const next = current === "dark" ? "light" : "dark";
  applyTheme(next);
}

// 날짜 유틸리티 (로컬 시간 기준)
function getTodayDateString() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

// UTF-8 안전 Base64 인코딩/디코딩 (URL 해시 전달용)
function encodeDataToBase64Url(obj) {
  const jsonStr = JSON.stringify(obj);
  const utf8Bytes = new TextEncoder().encode(jsonStr);
  let binary = "";
  utf8Bytes.forEach(b => { binary += String.fromCharCode(b); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64UrlToData(base64Url) {
  let base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4) base64 += "=";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const jsonStr = new TextDecoder().decode(bytes);
  return JSON.parse(jsonStr);
}

// 현재 학습 기록이 포함된 URL을 클립보드에 복사
async function copyLearningRecordUrl() {
  clearActiveFocus();
  const store = getWrongNotesStore();
  const dates = Object.keys(store);

  if (dates.length === 0) {
    alert("복사할 학습 기록이 아직 없습니다.");
    return;
  }

  const encoded = encodeDataToBase64Url(store);
  const baseUrl = window.location.href.split("#")[0];
  const shareUrl = `${baseUrl}#record=${encoded}`;

  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(shareUrl);
    } else {
      const textarea = document.createElement("textarea");
      textarea.value = shareUrl;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    alert(`학습 기록(${dates.length}일치)이 포함된 주소가 복사되었습니다.\n다른 기기 브라우저 주소창에 붙여넣어 접속하세요.`);
  } catch (err) {
    prompt("아래 주소를 전체 복사하여 다른 기기 주소창에 붙여넣으세요:", shareUrl);
  }
}

// 주소줄(#record=...)에 학습 기록이 붙어 있으면 자동으로 읽어 병합
function importLearningRecordFromUrlHash() {
  const hash = window.location.hash;
  if (!hash || !hash.startsWith("#record=")) return;

  const encoded = hash.slice("#record=".length).trim();
  if (!encoded) return;

  try {
    const incomingStore = decodeBase64UrlToData(encoded);
    if (typeof incomingStore !== "object" || incomingStore === null || Array.isArray(incomingStore)) {
      return;
    }

    const currentStore = getWrongNotesStore();
    let importedCount = 0;

    Object.entries(incomingStore).forEach(([dateStr, unitMap]) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return;
      if (typeof unitMap !== "object" || unitMap === null || Array.isArray(unitMap)) return;

      if (!currentStore[dateStr]) {
        currentStore[dateStr] = {};
      }

      Object.entries(unitMap).forEach(([unitId, wrongNums]) => {
        if (!Array.isArray(wrongNums)) return;
        if (!Object.prototype.hasOwnProperty.call(currentStore[dateStr], unitId)) {
          currentStore[dateStr][unitId] = [...new Set(wrongNums.map(Number))].sort((a, b) => a - b);
          importedCount++;
        }
      });
    });

    setWrongNotesStore(currentStore);
    history.replaceState(null, "", window.location.pathname + window.location.search);

    if (importedCount > 0) {
      alert(`주소에서 ${importedCount}건의 새로운 단원 학습 기록을 불러와 병합했습니다!`);
    } else {
      alert("주소에 포함된 학습 기록이 이미 현재 기기에 모두 반영되어 있습니다.");
    }
  } catch (e) {
    console.error("URL 학습 기록 파싱 오류:", e);
    alert("주소의 학습 기록 데이터가 손상되었거나 올바르지 않습니다.");
  }
}

// HTTP / HTTPS / 로컬 환경 모두에서 동작하는 SHA-256 해시 함수
async function sha256(text) {
  if (window.crypto && window.crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, "0")).join("");
  }
  return sha256Fallback(text);
}

// Non-HTTPS 환경용 순수 JS SHA-256 구현
function sha256Fallback(ascii) {
  function rightRotate(value, amount) {
    return (value >>> amount) | (value << (32 - amount));
  }
  const utf8 = unescape(encodeURIComponent(ascii));
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = "";
  const words = [];
  const asciiBitLength = utf8.length * 8;

  const hash = [];
  const k = [];
  let primeCounter = 0;

  const isComposite = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) {
        isComposite[i] = candidate;
      }
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }

  let padded = utf8 + "\x80";
  while ((padded.length % 64) - 56) padded += "\x00";
  for (let i = 0; i < padded.length; i++) {
    const j = padded.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);

    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

      hash.unshift((temp1 + temp2) | 0);
      hash[4] = (hash[4] + temp1) | 0;
      hash.pop();
    }

    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? 0 : "") + b.toString(16);
    }
  }
  return result;
}

async function isAuthenticated() {
  const savedHash = sessionStorage.getItem(AUTH_SESSION_KEY);
  if (!savedHash) return false;
  return savedHash === EXPECTED_PASSWORD_HASH;
}

// 헤더 우측 액션(단원 선택 셀렉트 박스 + URL복사 + 로그아웃 버튼) 갱신
function updateHeaderActions(loggedIn) {
  isLoggedInState = Boolean(loggedIn);
  const selectEl = document.getElementById("header-unit-select");
  const recordUrlBtn = document.getElementById("record-url-btn");
  const logoutBtn = document.getElementById("header-logout-btn");

  if (!selectEl || !logoutBtn) return;

  if (!isLoggedInState) {
    selectEl.classList.add("d-none");
    if (recordUrlBtn) recordUrlBtn.classList.add("d-none");
    logoutBtn.classList.add("d-none");
    return;
  }

  selectEl.classList.remove("d-none");
  if (recordUrlBtn) recordUrlBtn.classList.remove("d-none");
  logoutBtn.classList.remove("d-none");

  const currentSelectValue = mode === "test" && activeUnitId ? activeUnitId : "home";

  selectEl.innerHTML = `
    <option value="home" ${currentSelectValue === "home" ? "selected" : ""}>
      대시보드
    </option>
    ${units.map((unit, idx) => `
      <option value="${unit.id}" ${currentSelectValue === unit.id ? "selected" : ""}>
        ${idx + 1}. ${formatShortUnitTitle(unit.title, 10)}
      </option>
    `).join("")}
  `;
  selectEl.value = currentSelectValue;
}

// 헤더 단원 선택 셀렉트 박스 변경 시 즉시 이동
function onChangeHeaderNav(value) {
  clearActiveFocus();
  if (!value || value === "home") {
    showHome();
    return;
  }
  startUnit(value);
}

function logout() {
  clearAutoNextTimers();
  sessionStorage.removeItem(AUTH_SESSION_KEY);
  renderLogin();
}

// 로그인 화면 렌더링 (옵션 영역 보이기)
function renderLogin() {
  clearAutoNextTimers();
  setHeaderOptionsExpanded(true);
  updateHeaderActions(false);
  document.getElementById("app").innerHTML = `
    <div class="row justify-content-center mt-4">
      <div class="col-md-6 col-lg-5">
        <div class="card p-4 p-md-5">
          <div class="muted-label mb-1">학습자 인증</div>
          <h2 class="h4 fw-bold mb-3">로그인</h2>
          <p class="text-secondary small mb-4">
            접속 암호를 입력해 주세요.
          </p>

          <form id="login-form" onsubmit="handleLogin(event)">
            <div class="mb-3">
              <label for="password-input" class="form-label fw-semibold">접속 암호</label>
              <input
                type="password"
                id="password-input"
                class="form-control form-control-lg"
                placeholder="암호를 입력하세요"
                autocomplete="current-password"
                required>
            </div>
            <div id="login-error" class="text-danger small mb-3" style="display:none;"></div>
            <button type="submit" class="btn btn-primary w-100 btn-lg">
              로그인
            </button>
          </form>
        </div>
      </div>
    </div>
  `;
}

async function handleLogin(event) {
  event.preventDefault();
  const inputEl = document.getElementById("password-input");
  const errorEl = document.getElementById("login-error");
  const entered = inputEl.value.trim();

  const enteredHash = await sha256(entered);
  const isMatch = enteredHash === EXPECTED_PASSWORD_HASH;

  console.group("[로그인 인증 로그]");
  console.log("입력값:", entered);
  console.log("해싱값 (SHA-256):", enteredHash);
  console.log("비교값 (EXPECTED_PASSWORD_HASH):", EXPECTED_PASSWORD_HASH);
  console.log("일치 여부:", isMatch);
  console.groupEnd();

  if (isMatch) {
    sessionStorage.setItem(AUTH_SESSION_KEY, enteredHash);
    errorEl.style.display = "none";
    await loadQuizData();
  } else {
    errorEl.textContent = "암호가 일치하지 않습니다. 입력 내용을 다시 확인해 주세요.";
    errorEl.style.display = "block";
    inputEl.value = "";
    inputEl.focus();
  }
}

// 브라우저 애플리케이션 데이터(localStorage) 관리
function getWrongNotesStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
}

function setWrongNotesStore(store) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

// 하루에 한 번 기록하며, 이미 해당 일자에 기록이 존재하면 덮어쓰지 않음
function recordDailyWrongNotes(dateStr, unitId, wrongNumbers) {
  const store = getWrongNotesStore();
  if (!store[dateStr]) {
    store[dateStr] = {};
  }

  if (Object.prototype.hasOwnProperty.call(store[dateStr], unitId)) {
    return false;
  }

  const uniqueSortedNumbers = [...new Set(wrongNumbers)].sort((a, b) => a - b);
  store[dateStr][unitId] = uniqueSortedNumbers;
  setWrongNotesStore(store);
  return true;
}

function getAvailableDates() {
  const store = getWrongNotesStore();
  return Object.keys(store).sort((a, b) => b.localeCompare(a));
}

// 일자별 응시 단원 기준 총 문항 수, 정답 수, 오답 수, 정답률/오답률 계산
function getDailySummaryStats(dateStr) {
  const store = getWrongNotesStore();
  const dayData = store[dateStr] || {};

  let totalQuestions = 0;
  let totalWrong = 0;
  let testedUnits = 0;

  units.forEach(unit => {
    if (Object.prototype.hasOwnProperty.call(dayData, unit.id)) {
      const unitTotal = (unit.questions || []).length;
      const unitWrong = (dayData[unit.id] || []).length;
      totalQuestions += unitTotal;
      totalWrong += unitWrong;
      testedUnits += 1;
    }
  });

  const totalCorrect = Math.max(0, totalQuestions - totalWrong);
  const correctRate = totalQuestions > 0
    ? Number(((totalCorrect / totalQuestions) * 100).toFixed(1))
    : 0;
  const wrongRate = totalQuestions > 0
    ? Number(((totalWrong / totalQuestions) * 100).toFixed(1))
    : 0;

  return {
    date: dateStr,
    testedUnits,
    totalQuestions,
    totalCorrect,
    totalWrong,
    correctRate,
    wrongRate
  };
}

function getWrongQuestionsForDate(dateStr) {
  const store = getWrongNotesStore();
  const dayRecord = store[dateStr];
  if (!dayRecord) return [];

  const result = [];
  units.forEach(unit => {
    const wrongNums = dayRecord[unit.id] || [];
    if (wrongNums.length > 0) {
      const matched = (unit.questions || [])
        .filter(q => wrongNums.includes(q.number))
        .map(q => ({
          ...q,
          unitId: unit.id,
          unitTitle: unit.title
        }));
      result.push(...matched);
    }
  });
  return result;
}

// 외부 JSON 파일을 가져옵니다.
async function loadQuizData() {
  try {
    const response = await fetch("./quiz-data.json");

    if (!response.ok) {
      throw new Error(`데이터 요청 실패: ${response.status}`);
    }

    const data = await response.json();
    units = data.units || [];

    questions = units.flatMap(unit =>
      (unit.questions || []).map(question => ({
        ...question,
        unitId: unit.id,
        unitTitle: unit.title
      }))
    );

    showHome();
  } catch (error) {
    setHeaderOptionsExpanded(true);
    updateHeaderActions(true);
    document.getElementById("app").innerHTML = `
      <div class="alert alert-danger">
        퀴즈 데이터를 불러오지 못했습니다.
        <small>${error.message}</small>
        <hr>
        <div>
          <code>index.html</code>과 <code>quiz-data.json</code>이 같은 폴더에 있는지 확인하고,
          로컬 웹 서버로 실행해 주세요.
        </div>
      </div>
    `;
  }
}

// 대시보드 화면 (일 단위 그래프 카드 + 오답 다시 풀기 및 단원별 테스트 통합 카드 + 하단 중앙 QR)
function showHome() {
  clearAutoNextTimers();
  clearActiveFocus();
  activeUnitId = null;
  activeReviewDate = null;
  mode = "test";
  setHeaderOptionsExpanded(true);
  updateHeaderActions(true);

  const dates = getAvailableDates();
  const todayStr = getTodayDateString();

  if (!selectedDashboardDate || !dates.includes(selectedDashboardDate)) {
    selectedDashboardDate = dates.length > 0 ? dates[0] : todayStr;
  }

  const wrongQuestionsForSelected = getWrongQuestionsForDate(selectedDashboardDate);
  const store = getWrongNotesStore();
  const dayData = store[selectedDashboardDate] || {};
  const todayStore = store[todayStr] || {};
  const selectedStats = getDailySummaryStats(selectedDashboardDate);
  const latestDate = dates.length > 0 ? dates[0] : todayStr;
  const latestStats = getDailySummaryStats(latestDate);

  const app = document.getElementById("app");
  app.innerHTML = `
    <!-- 1. 일 단위 정답률·오답률 누적 그래프 카드 -->
    <div class="card p-4 mb-4">
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <div class="muted-label">일별 학습 성취도 추이</div>
          <h2 class="h5 fw-bold mb-0">일 단위 정답률 · 오답률 그래프</h2>
        </div>
        <div class="d-flex align-items-center gap-2">
          <span class="badge bg-success-subtle text-success fs-6">
            최근(${latestDate}) 정답률 ${latestStats.correctRate}%
          </span>
        </div>
      </div>

      <div class="chart-wrapper">
        <canvas id="dailyGrowthChart"></canvas>
      </div>
      <div class="text-secondary mt-2" style="font-size: 0.8rem;">
        * 각 일자의 응시 문항을 100% 기준으로 아래는 오답률(붉은색), 위는 정답률(녹색)을 표시하며 점선으로 일자별 정답률·오답률 변화를 연결합니다.
      </div>
    </div>

    <!-- 2. 통합 카드: 일자 선택 오답 다시 풀기 + 단원별 오답 기록 및 테스트 -->
    <div class="card p-4">
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3">
        <div>
          <div class="muted-label">단원별 학습 · 일자별 오답 노트</div>
          <h2 class="h5 fw-bold mb-0">단원별 테스트 및 오답 다시 풀기</h2>
        </div>

        <div class="d-flex flex-wrap align-items-center gap-2">
          <select
            id="dashboard-date-select"
            class="form-select form-select-sm"
            style="width: auto; min-width: 150px;"
            aria-label="조회 및 복습할 일자 선택"
            onchange="onChangeDashboardDate(this.value)">
            ${dates.length > 0
              ? dates.map(d => `
                  <option value="${d}" ${d === selectedDashboardDate ? "selected" : ""}>
                    ${d}${d === todayStr ? " (오늘)" : ""}
                  </option>
                `).join("")
              : `<option value="${todayStr}">${todayStr} (기록 없음)</option>`
            }
          </select>

          <button
            type="button"
            class="btn btn-danger btn-sm"
            onclick="startReviewByDate('${selectedDashboardDate}')"
            ${wrongQuestionsForSelected.length === 0 ? "disabled" : ""}>
            오답 다시 풀기 (${wrongQuestionsForSelected.length}문항)
          </button>
        </div>
      </div>

      <!-- 선택 일자 정답률 중심 요약 배너 -->
      <div class="row g-2 mb-3">
        <div class="col-4">
          <div class="sub-surface rounded-3 p-3 text-center">
            <div class="muted-label">정답률</div>
            <div class="h4 fw-bold text-success mb-0">${selectedStats.correctRate}%</div>
          </div>
        </div>
        <div class="col-4">
          <div class="sub-surface rounded-3 p-3 text-center">
            <div class="muted-label">맞힌 문항</div>
            <div class="h4 fw-bold text-success mb-0">${selectedStats.totalCorrect} / ${selectedStats.totalQuestions}</div>
          </div>
        </div>
        <div class="col-4">
          <div class="sub-surface rounded-3 p-3 text-center">
            <div class="muted-label">오답 문항</div>
            <div class="h4 fw-bold text-danger mb-0">${selectedStats.totalWrong}문항</div>
          </div>
        </div>
      </div>

      <!-- 단원별 오답 기록 + 테스트 실행 통합 리스트 -->
      <div class="sub-surface rounded-4 p-3">
        <div class="muted-label mb-2">${selectedDashboardDate} 단원별 기록 및 테스트</div>
        <ul class="list-group list-group-flush bg-transparent small">
          ${units.map((unit, idx) => {
            const total = (unit.questions || []).length;
            const hasRecord = Object.prototype.hasOwnProperty.call(dayData, unit.id);
            const isRecordedToday = Object.prototype.hasOwnProperty.call(todayStore, unit.id);
            const wrongList = dayData[unit.id] || [];
            const correctCount = Math.max(0, total - wrongList.length);
            const correctRate = total > 0 ? Math.round((correctCount / total) * 100) : 0;
            const wrongRate = total > 0 ? 100 - correctRate : 0;

            return `
              <li class="list-group-item bg-transparent px-0 py-2 d-flex flex-wrap justify-content-between align-items-center gap-2">
                <div class="me-auto">
                  <div class="d-flex flex-wrap align-items-center gap-2">
                    <span class="fw-semibold">${idx + 1}. ${unit.title}</span>
                    ${isRecordedToday
                      ? `<span class="badge bg-primary-subtle text-primary" style="font-size: 0.7rem;">오늘 기록완료</span>`
                      : ""}
                  </div>
                  <div class="text-secondary mt-1" style="font-size: 0.8rem;">
                    ${hasRecord
                      ? (wrongList.length > 0 ? `틀린 번호: ${wrongList.join(", ")}번` : "전 문항 정답 (만점)")
                      : "미응시 (기록 없음)"}
                  </div>
                </div>

                <div class="d-flex align-items-center gap-2">
                  ${hasRecord
                    ? `<span class="fw-semibold text-nowrap">
                        <span class="text-primary">정답 ${correctRate}%</span>
                        <span class="text-secondary mx-1">/</span>
                        <span class="text-danger">오답 ${wrongRate}%</span>
                      </span>`
                    : `<span class="text-secondary small">미응시</span>`}
                  <button
                    type="button"
                    class="btn btn-outline-primary btn-sm text-nowrap"
                    onclick="startUnit('${unit.id}')">
                    테스트
                  </button>
                </div>
              </li>
            `;
          }).join("")}
        </ul>
        <div class="text-secondary mt-2" style="font-size: 0.78rem;">
          * 일자별 단원 오답 기록은 하루 1회 최초 완료 시 저장되며 덮어쓰지 않습니다.
          ${selectedStats.testedUnits === 0 ? "<br>* 현재 선택한 날짜에 저장된 기록이 없습니다." : ""}
        </div>
      </div>
    </div>

    <!-- 3. 대시보드 하단 중앙 QR 코드 영역 (대시보드 상태에서만 표시) -->
    <div class="d-flex flex-column align-items-center justify-content-center mt-4">
      <div class="bg-white p-2 rounded-3 shadow-sm">
        <img src="./qr.png" alt="학습 퀴즈 접속 QR 코드" style="width: 200px; height: 200px;">
      </div>
    </div>
  `;

  renderDashboardChart();
}

function onChangeDashboardDate(newDate) {
  selectedDashboardDate = newDate;
  showHome();
}

// 일 단위 100% 누적 막대(하단 오답률 붉은색 + 상단 정답률 녹색) + 정답률·오답률 변화 점선 그래프
function renderDashboardChart() {
  const canvas = document.getElementById("dailyGrowthChart");
  if (!canvas) return;

  if (wrongRateChart) {
    wrongRateChart.destroy();
    wrongRateChart = null;
  }

  const isDark = (document.documentElement.getAttribute("data-bs-theme") || "light") === "dark";
  const textColor = isDark ? "#cbd3e6" : "#495057";
  const gridColor = isDark ? "rgba(255, 255, 255, 0.1)" : "rgba(0, 0, 0, 0.08)";

  const chronologicalDates = getAvailableDates().slice().reverse();
  const displayDates = chronologicalDates.length > 0 ? chronologicalDates : [getTodayDateString()];

  const dailyStatsList = displayDates.map(d => getDailySummaryStats(d));

  const labels = dailyStatsList.map(s => s.date.slice(5));
  const wrongRates = dailyStatsList.map(s => s.wrongRate);
  const correctRates = dailyStatsList.map(s => s.correctRate);

  wrongRateChart = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          type: "line",
          label: "정답률 추이 (%)",
          data: correctRates,
          borderColor: isDark ? "#3ddc84" : "#15803d",
          backgroundColor: isDark ? "#3ddc84" : "#15803d",
          borderWidth: 2.5,
          borderDash: [6, 4],
          pointRadius: 5,
          pointHoverRadius: 7,
          pointBackgroundColor: isDark ? "#6ee7b7" : "#16a34a",
          pointBorderColor: isDark ? "#1c2230" : "#ffffff",
          pointBorderWidth: 2,
          tension: 0.25,
          fill: false,
          stack: "trend-line-correct",
          order: 0
        },
        {
          type: "line",
          label: "오답률 추이 (%)",
          data: wrongRates,
          borderColor: isDark ? "#f87171" : "#dc2626",
          backgroundColor: isDark ? "#f87171" : "#dc2626",
          borderWidth: 2.5,
          borderDash: [6, 4],
          pointRadius: 5,
          pointHoverRadius: 7,
          pointBackgroundColor: isDark ? "#fca5a5" : "#ef4444",
          pointBorderColor: isDark ? "#1c2230" : "#ffffff",
          pointBorderWidth: 2,
          tension: 0.25,
          fill: false,
          stack: "trend-line-wrong",
          order: 0
        },
        {
          type: "bar",
          label: "오답률 (%)",
          data: wrongRates,
          backgroundColor: isDark ? "rgba(239, 68, 68, 0.72)" : "rgba(220, 53, 69, 0.72)",
          borderColor: isDark ? "rgba(239, 68, 68, 1)" : "rgba(220, 53, 69, 1)",
          borderWidth: 1,
          borderRadius: { bottomLeft: 6, bottomRight: 6 },
          maxBarThickness: 46,
          stack: "daily-100",
          order: 1
        },
        {
          type: "bar",
          label: "정답률 (%)",
          data: correctRates,
          backgroundColor: isDark ? "rgba(34, 197, 94, 0.72)" : "rgba(25, 135, 84, 0.72)",
          borderColor: isDark ? "rgba(34, 197, 94, 1)" : "rgba(25, 135, 84, 1)",
          borderWidth: 1,
          borderRadius: { topLeft: 6, topRight: 6 },
          maxBarThickness: 46,
          stack: "daily-100",
          order: 1
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: "index",
        intersect: false
      },
      plugins: {
        legend: {
          display: true,
          position: "top",
          labels: {
            color: textColor,
            usePointStyle: true
          }
        },
        tooltip: {
          callbacks: {
            title: (items) => {
              const idx = items[0].dataIndex;
              return `${dailyStatsList[idx].date} 학습 결과`;
            },
            label: (ctx) => {
              const idx = ctx.dataIndex;
              const stat = dailyStatsList[idx];
              if (stat.totalQuestions === 0) {
                return " 기록된 응시 내역 없음";
              }
              if (ctx.dataset.label === "정답률 추이 (%)") {
                return ` 정답률 변화선: ${stat.correctRate}%`;
              }
              if (ctx.dataset.label === "오답률 추이 (%)") {
                return ` 오답률 변화선: ${stat.wrongRate}%`;
              }
              if (ctx.dataset.label === "오답률 (%)") {
                return ` 오답률 (하단): ${stat.wrongRate}% (${stat.totalWrong} / ${stat.totalQuestions}문항)`;
              }
              return ` 정답률 (상단): ${stat.correctRate}% (${stat.totalCorrect} / ${stat.totalQuestions}문항)`;
            }
          }
        }
      },
      scales: {
        x: {
          stacked: true,
          ticks: {
            color: textColor
          },
          grid: {
            color: gridColor
          }
        },
        y: {
          stacked: true,
          beginAtZero: true,
          max: 100,
          ticks: {
            color: textColor,
            callback: (value) => `${value}%`
          },
          grid: {
            color: gridColor
          },
          title: {
            display: true,
            text: "일별 정답률 · 오답률 구성 (%)",
            color: textColor
          }
        }
      }
    }
  });
}

// 단원별 테스트 시작 (상단 옵션 자동 숨기기)
function startUnit(unitId) {
  clearAutoNextTimers();
  clearActiveFocus();
  currentQuestions = questions.filter(q => q.unitId === unitId);
  currentIndex = 0;
  selectedChoice = null;
  mode = "test";
  activeUnitId = unitId;
  activeReviewDate = null;
  sessionCorrect = 0;
  sessionWrong = 0;
  sessionWrongNumbers = [];
  updateHeaderActions(true);
  setHeaderOptionsExpanded(false);
  renderQuestion();
}

// 선택한 날짜의 오답 노트 다시 풀기 시작 (상단 옵션 자동 숨기기)
function startReviewByDate(dateStr) {
  clearAutoNextTimers();
  clearActiveFocus();
  const targetQuestions = getWrongQuestionsForDate(dateStr);
  if (targetQuestions.length === 0) {
    showHome();
    return;
  }

  currentQuestions = targetQuestions;
  currentIndex = 0;
  selectedChoice = null;
  mode = "review";
  activeUnitId = null;
  activeReviewDate = dateStr;
  sessionCorrect = 0;
  sessionWrong = 0;
  sessionWrongNumbers = [];
  updateHeaderActions(true);
  setHeaderOptionsExpanded(false);
  renderQuestion();
}

// 현재 문제에 대해 '직업훈련교사 평가시험' 키워드를 포함해 구글 AI 검색으로 추가 정보 조회
function searchWithGoogleAI() {
  const q = currentQuestions[currentIndex];
  if (!q) return;

  if (autoNextTimeoutId !== null || autoNextIntervalId !== null) {
    pauseAutoNextTimer("추가 정보 검색으로 자동 전환이 일시 중지되었습니다.");
  }

  const choicesText = (q.choices || [])
    .map((choice, idx) => `${idx + 1}) ${choice}`)
    .join(" ");

  const query = `직업훈련교사 평가시험 [${q.unitTitle}] ${q.question} (보기: ${choicesText}) 핵심 개념 및 해설`;
  const googleAiSearchUrl = `https://www.google.com/search?udm=50&q=${encodeURIComponent(query)}`;

  window.open(googleAiSearchUrl, "_blank", "noopener,noreferrer");
}

function renderQuestion() {
  clearAutoNextTimers();
  clearActiveFocus();

  if (currentIndex >= currentQuestions.length) {
    renderResult();
    return;
  }

  selectedChoice = null;
  const q = currentQuestions[currentIndex];
  const progress = Math.round((currentIndex / currentQuestions.length) * 100);
  const modeLabel = mode === "review"
    ? `오답 노트 복습 (${activeReviewDate})`
    : "단원 테스트";

  const appEl = document.getElementById("app");
  appEl.innerHTML = "";

  appEl.innerHTML = `
    <div class="d-flex justify-content-between align-items-center mb-3">
      <div>
        <div class="muted-label">${modeLabel}</div>
        <h2 class="h5 mb-0">${q.unitTitle}</h2>
      </div>
      <button type="button" class="btn btn-outline-secondary btn-sm" onclick="showHome()">나가기</button>
    </div>

    <div class="progress mb-4">
      <div class="progress-bar" style="width:${progress}%"></div>
    </div>

    <div class="card p-4 p-md-5" data-question-id="${q.id}">
      <div class="muted-label mb-2">
        ${currentIndex + 1} / ${currentQuestions.length} · ${q.number}번
      </div>

      <h3 class="h5 mb-4">${q.question}</h3>

      <!-- 보기 영역 및 해설 모달 컨테이너 -->
      <div class="choices-stage" id="choices-stage">
        <div class="d-grid gap-2" id="choices-container">
          ${q.choices.map((choice, index) => `
            <button type="button"
              class="btn btn-outline-secondary choice-btn"
              id="q-${q.id}-choice-${index}"
              data-choice-index="${index}"
              onclick="selectChoice(${index})">
              <strong class="me-2">${index + 1}.</strong>${choice}
            </button>
          `).join("")}
        </div>

        <!-- 보기 선택 시 보기 영역 위에 뜨는 해설 모달 팝업 -->
        <div
          id="choice-explanation-modal"
          class="choice-explanation-modal d-none"
          role="dialog"
          aria-modal="true"
          onclick="onModalTouch(event)">
        </div>
      </div>

      <div id="auto-next-countdown" class="small text-primary text-center mt-3" style="min-height: 1.25rem; letter-spacing: 0.25em;"></div>

      <div class="d-flex flex-wrap justify-content-end align-items-center gap-2 mt-3">
        <button
          type="button"
          id="google-ai-search-btn"
          class="btn btn-outline-info"
          onclick="searchWithGoogleAI()"
          title="직업훈련교사 평가시험 기준으로 구글 AI 검색에서 추가 정보를 확인합니다.">
          구글 AI 검색
        </button>
        <button type="button" id="next-button" class="btn btn-primary"
          onclick="nextQuestion()" disabled>
          ${currentIndex === currentQuestions.length - 1 ? "결과 보기" : "다음 문제"}
        </button>
      </div>
    </div>
  `;

  document.querySelectorAll(".choice-btn").forEach(btn => {
    btn.disabled = false;
    btn.classList.remove("correct", "incorrect", "active", "focus");
    btn.blur();
  });
}

function selectChoice(choiceIndex) {
  if (selectedChoice !== null) return;

  clearActiveFocus();
  selectedChoice = choiceIndex;
  const q = currentQuestions[currentIndex];
  const isCorrect = choiceIndex === q.answer;

  document.querySelectorAll(".choice-btn").forEach((button, index) => {
    button.disabled = true;
    button.classList.remove("correct", "incorrect", "active", "focus");
    button.blur();
    if (index === q.answer) button.classList.add("correct");
    if (index === choiceIndex && !isCorrect) {
      button.classList.add("incorrect");
    }
  });

  if (isCorrect) {
    sessionCorrect++;
  } else {
    sessionWrong++;
    sessionWrongNumbers.push(q.number);
    triggerWrongBlinkEffect();
  }

  const autoDelay = getSavedAutoNextDelay();
  const hasAutoNext = autoDelay > 0;

  const modalEl = document.getElementById("choice-explanation-modal");
  if (modalEl) {
    const titleText = isCorrect
      ? "정답입니다! 훌륭해요, 정확히 맞히셨습니다."
      : "틀렸어요.. 핵심 내용을 다시 확인해 보세요.";
    const subAnswerText = isCorrect
      ? `선택한 ${q.answer + 1}번 보기가 정답입니다.`
      : `정답은 ${q.answer + 1}번 (${q.choices[q.answer]})입니다.`;
    const touchHintText = hasAutoNext
      ? "화면을 터치하면 자동 전환이 일시 중지됩니다"
      : "화면을 터치하면 다음으로 이동합니다";

    modalEl.innerHTML = `
      <div class="choice-explanation-dialog ${isCorrect ? "is-correct" : "is-incorrect"}">
        <div class="d-flex justify-content-between align-items-center mb-2">
          <span class="badge ${isCorrect ? "bg-success" : "bg-danger"} fs-6">
            ${isCorrect ? "정답" : "오답"}
          </span>
          <span id="modal-touch-hint" class="small text-secondary">${touchHintText}</span>
        </div>

        <h4 class="h6 fw-bold ${isCorrect ? "text-success" : "text-danger"} mb-1">
          ${titleText}
        </h4>
        <div class="small fw-semibold mb-3">${subAnswerText}</div>

        <div class="explanation p-3 small">
          <strong>해설</strong>
          <div class="mt-1">${q.explanation || "등록된 설명이 없습니다."}</div>
        </div>

        <div id="modal-auto-next-countdown" class="small text-primary mt-3 text-center" style="min-height: 1.25rem; letter-spacing: 0.25em;"></div>
      </div>
    `;
    modalEl.classList.remove("d-none");
  }

  document.getElementById("next-button").disabled = false;

  if (hasAutoNext) {
    const appliedDelay = isCorrect ? autoDelay : Number((autoDelay * 1.5).toFixed(1));
    startAutoNextTimer(appliedDelay, isCorrect);
  }
}

function nextQuestion() {
  if (selectedChoice === null) return;
  clearAutoNextTimers();
  clearActiveFocus();
  selectedChoice = null;
  currentIndex++;
  renderQuestion();
}

function renderResult() {
  clearAutoNextTimers();
  clearActiveFocus();
  setHeaderOptionsExpanded(true);
  const todayStr = getTodayDateString();
  let saveStatusMessage = "";

  if (mode === "test" && activeUnitId) {
    const saved = recordDailyWrongNotes(todayStr, activeUnitId, sessionWrongNumbers);
    selectedDashboardDate = todayStr;
    if (saved) {
      saveStatusMessage = `${todayStr} 기준 학습 기록(정답률 및 오답 번호)이 저장되었습니다.`;
    } else {
      saveStatusMessage = `${todayStr}에 이미 해당 단원의 기록이 존재하여 기존 기록을 유지했습니다(덮어쓰기 방지).`;
    }
  } else if (mode === "review") {
    saveStatusMessage = `${activeReviewDate} 일자의 오답 복습을 완료했습니다. (기존 일자별 기록은 보존됩니다.)`;
  }

  const totalCount = sessionCorrect + sessionWrong;
  const correctRate = totalCount > 0 ? ((sessionCorrect / totalCount) * 100).toFixed(1) : "0.0";

  document.getElementById("app").innerHTML = `
    <div class="card p-4 p-md-5 text-center">
      <div class="muted-label">${mode === "review" ? `오답 노트 (${activeReviewDate})` : "단원 테스트"}</div>
      <h2 class="display-6 fw-bold mt-2">
        ${mode === "review" ? "복습 완료!" : "테스트 완료!"}
      </h2>

      <p class="text-secondary mb-3">${saveStatusMessage}</p>

      <div class="row g-3 justify-content-center my-3">
        <div class="col-6 col-md-3">
          <div class="sub-surface rounded-3 p-3">
            <div class="muted-label">정답률</div>
            <div class="h3 mb-0 text-success">${correctRate}%</div>
          </div>
        </div>
        <div class="col-6 col-md-3">
          <div class="sub-surface rounded-3 p-3">
            <div class="muted-label">정답</div>
            <div class="h3 mb-0 text-success">${sessionCorrect}</div>
          </div>
        </div>
        <div class="col-6 col-md-3">
          <div class="sub-surface rounded-3 p-3">
            <div class="muted-label">오답</div>
            <div class="h3 mb-0 text-danger">${sessionWrong}</div>
          </div>
        </div>
        <div class="col-6 col-md-3">
          <div class="sub-surface rounded-3 p-3">
            <div class="muted-label">틀린 번호</div>
            <div class="h6 mb-0 mt-1">
              ${sessionWrongNumbers.length > 0 ? sessionWrongNumbers.join(", ") + "번" : "없음"}
            </div>
          </div>
        </div>
      </div>

      <div class="d-flex flex-wrap justify-content-center gap-2 mt-3">
        <button type="button" class="btn btn-primary" onclick="showHome()">대시보드 · 단원 선택으로</button>
        ${mode === "review" && activeReviewDate
          ? `<button type="button" class="btn btn-outline-danger" onclick="startReviewByDate('${activeReviewDate}')">
              같은 날짜 오답 다시 풀기
            </button>`
          : ""}
      </div>
    </div>
  `;
}

// 앱 시작 진입점: URL 학습 기록 병합 · 테마 · 자동전환 설정 적용 및 인증 여부 확인 후 분기
async function initApp() {
  importLearningRecordFromUrlHash();
  applyTheme(getSavedTheme());
  initAutoNextSelect();
  const loggedIn = await isAuthenticated();
  if (loggedIn) {
    await loadQuizData();
  } else {
    renderLogin();
  }
}

initApp();