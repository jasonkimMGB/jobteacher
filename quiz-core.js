const SUBJECT_STORAGE_KEY = "vocationalQuizCurrentSubject";
const AUTH_SESSION_KEY = "vocationalQuizAuthHash";
const THEME_STORAGE_KEY = "vocationalQuizTheme";
const AUTO_NEXT_STORAGE_KEY = "vocationalQuizAutoNextSeconds";
const CHUNK_SIZE = 25;
const MOCK_EXAM_KEY = "mock_exam";

// 과목별 설정 (데이터 파일, localStorage 키, 모의고사 출제 기준, 검색 키워드 분리)
const SUBJECT_CONFIGS = {
  "job-teacher": {
    key: "job-teacher",
    label: "직업훈련교사 (직훈교)",
    title: "직업훈련교사 학습 퀴즈",
    file: "./job-teacher.json",
    // 기존 직훈교 학습 기록을 그대로 유지하기 위해 기존 키 사용
    storageKey: "vocationalQuizWrongNotesByDate",
    searchPrefix: "직업훈련교사 평가시험",
    mockRatioText: "출제비율: 수업설계 15 · 학습자 10 · 상담 10 · 책무역량 5 · 개관 5",
    mockBlueprint: [
      { id: "sec1", label: "수업설계의 이해", unitIds: ["unit3", "unit4"], count: 15 },
      { id: "sec2", label: "학습자 이해와 능력개발", unitIds: ["unit1"], count: 10 },
      { id: "sec3", label: "훈련생 상담 및 취업촉진", unitIds: ["unit6"], count: 10 },
      { id: "sec4", label: "직업훈련교사의 책무와 역량", unitIds: ["unit2", "unit5"], count: 5 },
      { id: "sec5", label: "직업능력개발훈련 개관", unitIds: ["unit7"], count: 5 }
    ]
  },
  "network": {
    key: "network",
    label: "네트워크관리사 2급",
    title: "네트워크관리사 2급 학습 퀴즈",
    file: "./network.json",
    storageKey: "networkQuizWrongNotesByDate",
    searchPrefix: "네트워크관리사 2급 필기",
    mockRatioText: "출제비율: TCP/IP 17 · 네트워크 일반 10 · NOS 18 · 운용기기 5",
    mockBlueprint: [
      { id: "sec1", label: "TCP/IP", unitIds: ["unit1"], count: 17 },
      { id: "sec2", label: "네트워크 일반", unitIds: ["unit2"], count: 10 },
      { id: "sec3", label: "NOS (Linux / Windows Server)", unitIds: ["unit3"], count: 18 },
      { id: "sec4", label: "네트워크 운용기기", unitIds: ["unit4"], count: 5 }
    ]
  }
};

// 접속 암호의 SHA-256 해시값 (원문 비노출)
const EXPECTED_PASSWORD_HASH = "60a997dea103f53c11f8724cb2db374f012525a8b204c6a2b067b58d5a5dfdf2";

const ICON_HIDE_OPTIONS = "▲";
const ICON_SHOW_OPTIONS = "▼";

// 전역 상태 관리
let currentSubjectKey = localStorage.getItem(SUBJECT_STORAGE_KEY) || "job-teacher";
if (!SUBJECT_CONFIGS[currentSubjectKey]) currentSubjectKey = "job-teacher";

let units = [];
let questions = [];
let currentQuestions = [];
let currentIndex = 0;
let selectedChoice = null; // 현재 화면에 표시된 보기 위치 인덱스 (0~3)
let mode = "test"; // "test" | "mock" | "review"
let activeSessionKey = null; // 단일: "unit3", 분할: "unit1__p1", 모의고사: "mock_exam"
let activeUnitId = null;
let activePartIndex = null;
let activeReviewDate = null;
let sessionCorrect = 0;
let sessionWrong = 0;
let sessionWrongItems = []; // 단원 테스트는 number, 모의고사는 question.id 저장
let sessionMockResults = []; // 모의고사 영역별·단원별 리포팅용 상세 기록
let lastSessionQuestions = []; // 결과 화면 역문제 복습용
let lastSessionWrongQuestions = []; // 결과 화면 즉시 오답/역문제 복습용
let selectedDashboardDate = "";
let wrongRateChart = null;
let isLoggedInState = false;
let autoNextTimeoutId = null;
let autoNextIntervalId = null;
let isAutoNextPaused = false;
let isHeaderOptionsExpanded = true;

function getCurrentSubjectConfig() {
  return SUBJECT_CONFIGS[currentSubjectKey] || SUBJECT_CONFIGS["job-teacher"];
}

function getCurrentStorageKey() {
  return getCurrentSubjectConfig().storageKey;
}

// 배열 셔플 유틸리티 (Fisher-Yates)
function shuffleArray(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// 원본 choices 및 answer 인덱스는 보존하면서 화면 표시 순서 인덱스 배열만 무작위 생성
function prepareShuffledQuestion(q) {
  const choiceCount = (q.choices || []).length;
  const indices = Array.from({ length: choiceCount }, (_, i) => i);
  const shuffledIndices = shuffleArray(indices);
  return {
    ...q,
    displayChoiceIndices: shuffledIndices
  };
}

// 현재 과목의 모의고사 출제 블루프린트 반환
function getActiveMockBlueprint() {
  const cfg = getCurrentSubjectConfig();
  if (Array.isArray(cfg.mockBlueprint) && cfg.mockBlueprint.length > 0) {
    return cfg.mockBlueprint;
  }
  // 블루프린트가 없는 과목(네트워크관리사 2급)은 전체 문항에서 50문항 랜덤
  return null;
}

// 모의고사 총 문항 수 계산 (직훈교 45문항, 네트워크관리사 2급 50문항)
function getMockExamTotalCount() {
  const bp = getActiveMockBlueprint();
  if (bp) {
    return bp.reduce((sum, item) => sum + item.count, 0);
  }
  return Math.min(50, questions.length || 50);
}

// 모의고사 랜덤 출제 생성 (영역별 랜덤 추출 후 출제 순서 및 보기 순서 셔플)
function buildMockExamQuestions() {
  const bp = getActiveMockBlueprint();
  const selected = [];

  if (bp) {
    bp.forEach(section => {
      const pool = units
        .filter(u => section.unitIds.includes(u.id))
        .flatMap(u =>
          (u.questions || []).map(q => ({
            ...q,
            unitId: u.id,
            rawUnitTitle: u.title,
            unitTitle: `${section.label} (${u.title})`,
            mockSectionId: section.id,
            mockSectionLabel: section.label
          }))
        );
      const picked = shuffleArray(pool).slice(0, section.count);
      selected.push(...picked);
    });
  } else {
    const pool = questions.map(q => ({
      ...q,
      rawUnitTitle: q.unitTitle,
      mockSectionId: q.unitId,
      mockSectionLabel: q.unitTitle
    }));
    const picked = shuffleArray(pool).slice(0, getMockExamTotalCount());
    selected.push(...picked);
  }

  return shuffleArray(selected).map(prepareShuffledQuestion);
}

// 단원별 25문항 고정 분할 파트 목록 생성
function getUnitTestParts(unit) {
  const allQuestions = unit.questions || [];
  const total = allQuestions.length;

  if (total <= CHUNK_SIZE) {
    return [
      {
        sessionKey: unit.id,
        unitId: unit.id,
        partIndex: null,
        partLabel: "테스트",
        rangeText: total > 0 ? `1~${total}번` : "0문항",
        questions: allQuestions
      }
    ];
  }

  const parts = [];
  const totalParts = Math.ceil(total / CHUNK_SIZE);
  for (let i = 0; i < totalParts; i++) {
    const startIdx = i * CHUNK_SIZE;
    const slice = allQuestions.slice(startIdx, startIdx + CHUNK_SIZE);
    const firstNum = slice[0] ? slice[0].number : startIdx + 1;
    const lastNum = slice[slice.length - 1] ? slice[slice.length - 1].number : startIdx + slice.length;
    const partNum = i + 1;

    parts.push({
      sessionKey: `${unit.id}__p${partNum}`,
      unitId: unit.id,
      partIndex: partNum,
      partLabel: `테스트 ${partNum}`,
      rangeText: `${firstNum}~${lastNum}번`,
      questions: slice
    });
  }
  return parts;
}

// sessionKey("unit1__p2" 또는 "unit3") 파싱
function parseSessionKey(sessionKey) {
  const match = String(sessionKey).match(/^(.+?)__p(\d+)$/);
  if (match) {
    return {
      unitId: match[1],
      partIndex: Number(match[2])
    };
  }
  return {
    unitId: sessionKey,
    partIndex: null
  };
}

// sessionKey에 해당하는 실제 문항 수/목록 반환
function getQuestionsBySessionKey(sessionKey) {
  if (sessionKey === MOCK_EXAM_KEY) {
    return Array(getMockExamTotalCount()).fill(null);
  }

  const { unitId, partIndex } = parseSessionKey(sessionKey);
  const unit = units.find(u => u.id === unitId);
  if (!unit) return [];

  const allQuestions = unit.questions || [];
  if (partIndex === null) {
    return allQuestions;
  }

  const startIdx = (partIndex - 1) * CHUNK_SIZE;
  return allQuestions.slice(startIdx, startIdx + CHUNK_SIZE);
}

// 단원명 앞 10자까지만 간략 표시
function formatShortUnitTitle(title, maxLen = 10) {
  if (!title) return "";
  return title.length > maxLen ? `${title.slice(0, maxLen)}…` : title;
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

// 현재 과목의 학습 기록이 포함된 URL을 클립보드에 복사
async function copyLearningRecordUrl() {
  clearActiveFocus();
  const store = getWrongNotesStore();
  const dates = Object.keys(store);
  const cfg = getCurrentSubjectConfig();

  if (dates.length === 0) {
    alert(`[${cfg.label}] 복사할 학습 기록이 아직 없습니다.`);
    return;
  }

  const encoded = encodeDataToBase64Url({
    subject: currentSubjectKey,
    data: store
  });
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
    alert(`[${cfg.label}] 학습 기록(${dates.length}일치)이 포함된 주소가 복사되었습니다.\n다른 기기 브라우저 주소창에 붙여넣어 접속하세요.`);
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
    const payload = decodeBase64UrlToData(encoded);
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      return;
    }

    // 신규 포맷({ subject, data })과 구버전 포맷({ "2026-...": ... }) 모두 호환
    const targetSubjectKey = payload.subject && SUBJECT_CONFIGS[payload.subject]
      ? payload.subject
      : "job-teacher";
    const incomingStore = payload.data && typeof payload.data === "object"
      ? payload.data
      : payload;

    const targetStorageKey = SUBJECT_CONFIGS[targetSubjectKey].storageKey;
    const rawCurrent = localStorage.getItem(targetStorageKey);
    const currentStore = rawCurrent ? JSON.parse(rawCurrent) : {};
    let importedCount = 0;

    Object.entries(incomingStore).forEach(([dateStr, sessionMap]) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return;
      if (typeof sessionMap !== "object" || sessionMap === null || Array.isArray(sessionMap)) return;

      if (!currentStore[dateStr]) {
        currentStore[dateStr] = {};
      }

      Object.entries(sessionMap).forEach(([sessionKey, wrongItems]) => {
        if (!Array.isArray(wrongItems)) return;
        if (!Object.prototype.hasOwnProperty.call(currentStore[dateStr], sessionKey)) {
          if (sessionKey === MOCK_EXAM_KEY) {
            currentStore[dateStr][sessionKey] = [...new Set(wrongItems.map(String))];
          } else {
            currentStore[dateStr][sessionKey] = [...new Set(wrongItems.map(Number))].sort((a, b) => a - b);
          }
          importedCount++;
        }
      });
    });

    localStorage.setItem(targetStorageKey, JSON.stringify(currentStore));
    history.replaceState(null, "", window.location.pathname + window.location.search);

    const targetLabel = SUBJECT_CONFIGS[targetSubjectKey].label;
    if (importedCount > 0) {
      alert(`[${targetLabel}] 주소에서 ${importedCount}건의 새로운 학습 기록을 불러와 병합했습니다!`);
    } else {
      alert(`[${targetLabel}] 주소에 포함된 학습 기록이 이미 현재 기기에 모두 반영되어 있습니다.`);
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

// localStorage 과목별 오답 기록 관리
function getWrongNotesStore() {
  try {
    const raw = localStorage.getItem(getCurrentStorageKey());
    const parsed = raw ? JSON.parse(raw) : {};
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
}

function setWrongNotesStore(store) {
  localStorage.setItem(getCurrentStorageKey(), JSON.stringify(store));
}

// 하루에 한 번 세션 키(단원/파트/모의고사)별로 기록하며, 이미 존재하면 덮어쓰지 않음
function recordDailyWrongNotes(dateStr, sessionKey, wrongItems) {
  const store = getWrongNotesStore();
  if (!store[dateStr]) {
    store[dateStr] = {};
  }

  if (Object.prototype.hasOwnProperty.call(store[dateStr], sessionKey)) {
    return false;
  }

  if (sessionKey === MOCK_EXAM_KEY) {
    store[dateStr][sessionKey] = [...new Set(wrongItems.map(String))];
  } else {
    store[dateStr][sessionKey] = [...new Set(wrongItems.map(Number))].sort((a, b) => a - b);
  }
  setWrongNotesStore(store);
  return true;
}

function getAvailableDates() {
  const store = getWrongNotesStore();
  return Object.keys(store).sort((a, b) => b.localeCompare(a));
}

// 일자별 실제 응시 세션(단원/파트/모의고사) 기준 총 문항 수, 정답 수, 오답 수, 정답률/오답률 계산
function getDailySummaryStats(dateStr) {
  const store = getWrongNotesStore();
  const dayData = store[dateStr] || {};

  let totalQuestions = 0;
  let totalWrong = 0;
  let testedSessions = 0;

  Object.entries(dayData).forEach(([sessionKey, wrongList]) => {
    const partQuestions = getQuestionsBySessionKey(sessionKey);
    if (partQuestions.length > 0) {
      const wrongCount = Array.isArray(wrongList) ? wrongList.length : 0;
      totalQuestions += partQuestions.length;
      totalWrong += wrongCount;
      testedSessions += 1;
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
    testedUnits: testedSessions,
    totalQuestions,
    totalCorrect,
    totalWrong,
    correctRate,
    wrongRate
  };
}

// 선택한 날짜에 틀린 문제 목록 추출 (모의고사 오답 + 분할/단일 단원 오답 중복 제거 후 통합)
function getWrongQuestionsForDate(dateStr) {
  const store = getWrongNotesStore();
  const dayRecord = store[dateStr];
  if (!dayRecord) return [];

  const result = [];
  const addedQuestionIds = new Set();

  // 1) 실전 모의고사 오답 기록("mock_exam": ["u1-q3", "u4-q12", ...])
  if (Object.prototype.hasOwnProperty.call(dayRecord, MOCK_EXAM_KEY)) {
    const wrongIds = Array.isArray(dayRecord[MOCK_EXAM_KEY]) ? dayRecord[MOCK_EXAM_KEY] : [];
    wrongIds.forEach(qId => {
      const matched = questions.find(q => q.id === qId);
      if (matched && !addedQuestionIds.has(matched.id)) {
        addedQuestionIds.add(matched.id);
        result.push({
          ...matched,
          unitTitle: `[모의고사 오답] ${matched.unitTitle}`
        });
      }
    });
  }

  // 2) 단원별/파트별 오답 기록
  units.forEach(unit => {
    const parts = getUnitTestParts(unit);

    if (Object.prototype.hasOwnProperty.call(dayRecord, unit.id) && parts.length > 1) {
      const wrongNums = dayRecord[unit.id] || [];
      (unit.questions || []).forEach(q => {
        if (wrongNums.includes(q.number) && !addedQuestionIds.has(q.id)) {
          addedQuestionIds.add(q.id);
          result.push({
            ...q,
            unitId: unit.id,
            unitTitle: unit.title
          });
        }
      });
    }

    parts.forEach(part => {
      if (Object.prototype.hasOwnProperty.call(dayRecord, part.sessionKey)) {
        const wrongNums = dayRecord[part.sessionKey] || [];
        part.questions.forEach(q => {
          if (wrongNums.includes(q.number) && !addedQuestionIds.has(q.id)) {
            addedQuestionIds.add(q.id);
            result.push({
              ...q,
              unitId: unit.id,
              unitTitle: part.partIndex ? `${unit.title} (${part.partLabel})` : unit.title
            });
          }
        });
      }
    });
  });

  return result;
}