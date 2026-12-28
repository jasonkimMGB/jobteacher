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

// 과목 선택 셀렉트 박스 초기화 및 변경 이벤트
function syncSubjectUI() {
  const cfg = getCurrentSubjectConfig();
  const titleEl = document.getElementById("header-app-title");
  const subjectSelectEl = document.getElementById("header-subject-select");

  if (titleEl) {
    titleEl.textContent = cfg.title;
  }
  document.title = cfg.title;
  if (subjectSelectEl) {
    subjectSelectEl.value = currentSubjectKey;
  }
}

async function onChangeSubject(subjectKey) {
  clearActiveFocus();
  if (!SUBJECT_CONFIGS[subjectKey] || subjectKey === currentSubjectKey) return;

  currentSubjectKey = subjectKey;
  localStorage.setItem(SUBJECT_STORAGE_KEY, currentSubjectKey);
  selectedDashboardDate = "";
  syncSubjectUI();

  if (isLoggedInState) {
    await loadQuizData();
  }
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

// 자동 전환 작동 중 화면 터치 시 일시 중지 (모의고사 모드에서는 즉시 전환이므로 제외)
function handleScreenTouchPause(event) {
  if (mode === "mock") return;
  if (selectedChoice === null) return;
  if (autoNextTimeoutId === null && autoNextIntervalId === null) return;

  if (event.target.closest("#choice-explanation-modal")) return;
  if (event.target.closest("#next-button, #google-ai-search-btn, header, button, select, input")) return;

  pauseAutoNextTimer();
}

document.addEventListener("pointerdown", handleScreenTouchPause);

// 해설 모달 터치 시: 자동 전환 작동 중이면 1차 터치로 일시 중지, 중지 상태면 다음 문제 이동
function onModalTouch(event) {
  if (event) event.stopPropagation();
  if (selectedChoice === null) return;

  if (autoNextTimeoutId !== null || autoNextIntervalId !== null) {
    pauseAutoNextTimer();
    return;
  }

  nextQuestion();
}

// 테마(라이트/다크) 초기화 및 전환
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

// 헤더 우측 액션(대시보드 · 모의고사 · 단원 선택 셀렉트 박스 + URL복사 + 로그아웃 버튼) 갱신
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

  let currentSelectValue = "home";
  if (mode === "mock") {
    currentSelectValue = MOCK_EXAM_KEY;
  } else if (mode === "test" && activeSessionKey) {
    currentSelectValue = activeSessionKey;
  }

  const optionsHtml = units.map((unit, idx) => {
    const parts = getUnitTestParts(unit);
    const shortTitle = formatShortUnitTitle(unit.title, 10);
    if (parts.length === 1) {
      return `
        <option value="${parts[0].sessionKey}" ${currentSelectValue === parts[0].sessionKey ? "selected" : ""}>
          ${idx + 1}. ${shortTitle}
        </option>
      `;
    }
    return parts.map(part => `
      <option value="${part.sessionKey}" ${currentSelectValue === part.sessionKey ? "selected" : ""}>
        ${idx + 1}. ${shortTitle} (${part.partLabel})
      </option>
    `).join("");
  }).join("");

  selectEl.innerHTML = `
    <option value="home" ${currentSelectValue === "home" ? "selected" : ""}>
      대시보드
    </option>
    <option value="${MOCK_EXAM_KEY}" ${currentSelectValue === MOCK_EXAM_KEY ? "selected" : ""}>
      ★ 실전 모의고사 (${getMockExamTotalCount()}문항)
    </option>
    ${optionsHtml}
  `;
  selectEl.value = currentSelectValue;
}

// 헤더 단원/모의고사 선택 셀렉트 박스 변경 시 즉시 이동
function onChangeHeaderNav(value) {
  clearActiveFocus();
  if (!value || value === "home") {
    showHome();
    return;
  }
  if (value === MOCK_EXAM_KEY) {
    startMockExam();
    return;
  }
  startUnitSession(value);
}

function logout() {
  clearAutoNextTimers();
  sessionStorage.removeItem(AUTH_SESSION_KEY);
  renderLogin();
}

// 로그인 화면 렌더링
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

// 현재 선택된 과목의 외부 JSON 파일(job-teacher.json / network.json)을 가져옵니다.
async function loadQuizData() {
  const cfg = getCurrentSubjectConfig();
  syncSubjectUI();

  try {
    const response = await fetch(cfg.file);

    if (!response.ok) {
      throw new Error(`데이터 요청 실패: ${response.status} (${cfg.file})`);
    }

    const data = await response.json();
    // { units: [...] } 구조와 단순 배열 [...] 구조 모두 지원
    if (Array.isArray(data)) {
      units = [{
        id: "all",
        title: `${cfg.label} 전체 문항`,
        questions: data
      }];
    } else {
      units = data.units || [];
    }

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
        <strong>${cfg.label}</strong> 퀴즈 데이터를 불러오지 못했습니다.
        <small>${error.message}</small>
        <hr>
        <div>
          <code>index.html</code>과 <code>${cfg.file}</code>이 같은 폴더에 있는지 확인하고,
          로컬 웹 서버로 실행해 주세요.
        </div>
      </div>
    `;
  }
}

// 대시보드 화면
function showHome() {
  clearAutoNextTimers();
  clearActiveFocus();
  activeSessionKey = null;
  activeUnitId = null;
  activePartIndex = null;
  activeReviewDate = null;
  mode = "test";
  setHeaderOptionsExpanded(true);
  updateHeaderActions(true);

  const cfg = getCurrentSubjectConfig();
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

  // 선택 일자 실전 모의고사 기록 계산
  const mockTotal = getMockExamTotalCount();
  const hasMockRecord = Object.prototype.hasOwnProperty.call(dayData, MOCK_EXAM_KEY);
  const isMockRecordedToday = Object.prototype.hasOwnProperty.call(todayStore, MOCK_EXAM_KEY);
  const mockWrongIds = hasMockRecord && Array.isArray(dayData[MOCK_EXAM_KEY]) ? dayData[MOCK_EXAM_KEY] : [];
  const mockCorrectCount = Math.max(0, mockTotal - mockWrongIds.length);
  const mockCorrectRate = hasMockRecord && mockTotal > 0 ? Math.round((mockCorrectCount / mockTotal) * 100) : 0;
  const mockWrongRate = hasMockRecord && mockTotal > 0 ? 100 - mockCorrectRate : 0;
  const mockWrongLabels = mockWrongIds.map(qId => {
    const found = questions.find(q => q.id === qId);
    if (!found) return qId;
    const unitIdx = units.findIndex(u => u.id === found.unitId);
    return `${unitIdx + 1}단원-${found.number}번`;
  });

  const app = document.getElementById("app");
  app.innerHTML = `
    <!-- 1. 일 단위 정답률·오답률 누적 그래프 카드 -->
    <div class="card p-4 mb-4">
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <div class="muted-label">${cfg.label} · 일별 학습 성취도 추이</div>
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
        * 각 일자의 실제 응시 문항(모의고사 + 단원 테스트)을 100% 기준으로 아래는 오답률(붉은색), 위는 정답률(녹색)을 표시합니다.
      </div>
    </div>

    <!-- 2. 통합 카드: 일자 선택 오답 다시 풀기 + 실전 모의고사 + 단원별 테스트 -->
    <div class="card p-4">
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3">
        <div>
          <div class="muted-label">실전 모의고사 · 단원별 학습 · 일자별 오답 노트</div>
          <h2 class="h5 fw-bold mb-0">모의고사 · 단원별 테스트 및 오답 다시 풀기</h2>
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

      <!-- 실전 모의고사 + 단원별 오답 기록 + 테스트 실행 통합 리스트 -->
      <div class="sub-surface rounded-4 p-3">
        <div class="muted-label mb-2">${selectedDashboardDate} 실전 모의고사 및 단원별 기록</div>
        <ul class="list-group list-group-flush bg-transparent small">
          <!-- 실전 모의고사 섹션 -->
          <li class="list-group-item bg-transparent px-0 py-3 border-bottom">
            <div class="d-flex flex-wrap justify-content-between align-items-start gap-2">
              <div class="me-auto">
                <div class="d-flex flex-wrap align-items-center gap-2">
                  <span class="badge bg-warning text-dark">실전 모의고사</span>
                  <span class="fw-bold">전 영역 랜덤 모의고사 (${mockTotal}문항)</span>
                  ${isMockRecordedToday
                    ? `<span class="badge bg-primary-subtle text-primary" style="font-size: 0.7rem;">오늘 기록완료</span>`
                    : ""}
                </div>
                <div class="text-secondary mt-1" style="font-size: 0.78rem;">
                  ${cfg.mockRatioText}
                </div>
                <div class="text-secondary mt-1" style="font-size: 0.8rem;">
                  ${hasMockRecord
                    ? (mockWrongLabels.length > 0
                        ? `오답 문항: ${mockWrongLabels.join(", ")}`
                        : "전 문항 정답 (만점)")
                    : "미응시 (기록 없음)"}
                </div>
              </div>

              <div class="d-flex align-items-center">
                ${hasMockRecord
                  ? `<span class="fw-semibold text-nowrap">
                      <span class="text-primary">정답 ${mockCorrectRate}%</span>
                      <span class="text-secondary mx-1">/</span>
                      <span class="text-danger">오답 ${mockWrongRate}%</span>
                    </span>`
                  : `<span class="text-secondary small">미응시</span>`}
              </div>
            </div>

            <div class="d-flex flex-wrap justify-content-end align-items-center gap-2 mt-2">
              <button
                type="button"
                class="btn btn-primary btn-sm text-nowrap"
                onclick="startMockExam()">
                모의고사 시작
              </button>
            </div>
          </li>

          <!-- 단원별 리스트 -->
          ${units.map((unit, idx) => {
            const parts = getUnitTestParts(unit);
            const isMultiPart = parts.length > 1;
            const hasLegacyFullRecord = isMultiPart && Object.prototype.hasOwnProperty.call(dayData, unit.id);

            let unitTestedQuestions = 0;
            let unitWrongNumbers = [];
            let todayCompletedPartsCount = 0;

            if (hasLegacyFullRecord) {
              unitTestedQuestions = (unit.questions || []).length;
              unitWrongNumbers = [...(dayData[unit.id] || [])];
            } else {
              parts.forEach(part => {
                if (Object.prototype.hasOwnProperty.call(dayData, part.sessionKey)) {
                  unitTestedQuestions += part.questions.length;
                  unitWrongNumbers.push(...(dayData[part.sessionKey] || []));
                }
                if (Object.prototype.hasOwnProperty.call(todayStore, part.sessionKey)) {
                  todayCompletedPartsCount += 1;
                }
              });
            }

            if (!isMultiPart && Object.prototype.hasOwnProperty.call(todayStore, unit.id)) {
              todayCompletedPartsCount = 1;
            }

            unitWrongNumbers = [...new Set(unitWrongNumbers)].sort((a, b) => a - b);
            const hasAnyRecord = unitTestedQuestions > 0;
            const unitCorrectCount = Math.max(0, unitTestedQuestions - unitWrongNumbers.length);
            const correctRate = unitTestedQuestions > 0
              ? Math.round((unitCorrectCount / unitTestedQuestions) * 100)
              : 0;
            const wrongRate = unitTestedQuestions > 0 ? 100 - correctRate : 0;

            return `
              <li class="list-group-item bg-transparent px-0 py-3">
                <div class="d-flex flex-wrap justify-content-between align-items-start gap-2">
                  <div class="me-auto">
                    <div class="d-flex flex-wrap align-items-center gap-2">
                      <span class="fw-semibold">${idx + 1}. ${unit.title}</span>
                      ${todayCompletedPartsCount > 0
                        ? `<span class="badge bg-primary-subtle text-primary" style="font-size: 0.7rem;">
                            오늘 ${isMultiPart ? `${todayCompletedPartsCount}/${parts.length} 완료` : "기록완료"}
                          </span>`
                        : ""}
                    </div>
                    <div class="text-secondary mt-1" style="font-size: 0.8rem;">
                      ${hasAnyRecord
                        ? (unitWrongNumbers.length > 0
                            ? `틀린 번호: ${unitWrongNumbers.join(", ")}번`
                            : "응시 문항 전 문항 정답 (만점)")
                        : "미응시 (기록 없음)"}
                    </div>
                  </div>

                  <div class="d-flex align-items-center">
                    ${hasAnyRecord
                      ? `<span class="fw-semibold text-nowrap">
                          <span class="text-primary">정답 ${correctRate}%</span>
                          <span class="text-secondary mx-1">/</span>
                          <span class="text-danger">오답 ${wrongRate}%</span>
                        </span>`
                      : `<span class="text-secondary small">미응시</span>`}
                  </div>
                </div>

                <!-- 테스트 버튼 영역 -->
                <div class="d-flex flex-wrap justify-content-end align-items-center gap-2 mt-2">
                  ${parts.map(part => {
                    const isPartDoneOnSelected = Object.prototype.hasOwnProperty.call(dayData, part.sessionKey) || hasLegacyFullRecord;
                    const partWrongList = hasLegacyFullRecord
                      ? (dayData[unit.id] || []).filter(num => part.questions.some(q => q.number === num))
                      : (dayData[part.sessionKey] || []);
                    const partCorrectRate = isPartDoneOnSelected && part.questions.length > 0
                      ? Math.round(((part.questions.length - partWrongList.length) / part.questions.length) * 100)
                      : null;

                    return `
                      <button
                        type="button"
                        class="btn ${isPartDoneOnSelected ? "btn-outline-success" : "btn-outline-primary"} btn-sm text-nowrap"
                        onclick="startUnitSession('${part.sessionKey}')">
                        ${part.partLabel}${partCorrectRate !== null ? ` <span class="ms-1 fw-bold">${partCorrectRate}%</span>` : ""}
                      </button>
                    `;
                  }).join("")}
                </div>
              </li>
            `;
          }).join("")}
        </ul>
        <div class="text-secondary mt-2" style="font-size: 0.78rem;">
          * 실전 모의고사와 각 단원 테스트는 일자별 최초 1회 완료 시 기록되며, 틀린 문제는 상단 '오답 다시 풀기'에서 함께 복습할 수 있습니다.
          ${selectedStats.testedUnits === 0 ? "<br>* 현재 선택한 날짜에 저장된 기록이 없습니다." : ""}
        </div>
      </div>
    </div>

    <!-- 3. 대시보드 하단 중앙 QR 코드 영역 -->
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

function isMockExamMode() {
  return mode === "mock" && activeSessionKey === MOCK_EXAM_KEY;
}

// 실전 모의고사 시작 (해설 미표시 · 즉시 전환 모드)
function startMockExam() {
  clearAutoNextTimers();
  clearActiveFocus();

  const mockQuestions = buildMockExamQuestions();
  if (mockQuestions.length === 0) {
    showHome();
    return;
  }

  currentQuestions = mockQuestions;
  lastSessionQuestions = [...mockQuestions];
  lastSessionWrongQuestions = [];
  currentIndex = 0;
  selectedChoice = null;
  mode = "mock";
  activeSessionKey = MOCK_EXAM_KEY;
  activeUnitId = null;
  activePartIndex = null;
  activeReviewDate = null;
  sessionCorrect = 0;
  sessionWrong = 0;
  sessionWrongItems = [];
  sessionMockResults = [];
  updateHeaderActions(true);
  setHeaderOptionsExpanded(false);
  renderQuestion();
}

// 단원 또는 25문항 분할 파트 세션 시작
function startUnitSession(sessionKey) {
  clearAutoNextTimers();
  clearActiveFocus();

  const { unitId, partIndex } = parseSessionKey(sessionKey);
  const unit = units.find(u => u.id === unitId);
  if (!unit) {
    showHome();
    return;
  }

  const partQuestions = getQuestionsBySessionKey(sessionKey);
  const displayUnitTitle = partIndex ? `${unit.title} · 테스트 ${partIndex}` : unit.title;

  const shuffledUnitQuestions = shuffleArray(partQuestions).map(q =>
    prepareShuffledQuestion({
      ...q,
      unitId: unit.id,
      unitTitle: displayUnitTitle
    })
  );

  currentQuestions = shuffledUnitQuestions;
  lastSessionQuestions = [...shuffledUnitQuestions];
  lastSessionWrongQuestions = [];
  currentIndex = 0;
  selectedChoice = null;
  mode = "test";
  activeSessionKey = sessionKey;
  activeUnitId = unitId;
  activePartIndex = partIndex;
  activeReviewDate = null;
  sessionCorrect = 0;
  sessionWrong = 0;
  sessionWrongItems = [];
  sessionMockResults = [];
  updateHeaderActions(true);
  setHeaderOptionsExpanded(false);
  renderQuestion();
}

function startUnit(unitId) {
  startUnitSession(unitId);
}

// 선택한 날짜의 오답 노트 다시 풀기 시작
function startReviewByDate(dateStr) {
  clearAutoNextTimers();
  clearActiveFocus();
  const targetQuestions = getWrongQuestionsForDate(dateStr);
  if (targetQuestions.length === 0) {
    showHome();
    return;
  }

  currentQuestions = shuffleArray(targetQuestions).map(prepareShuffledQuestion);
  lastSessionQuestions = [...currentQuestions];
  lastSessionWrongQuestions = [];
  currentIndex = 0;
  selectedChoice = null;
  mode = "review";
  activeSessionKey = null;
  activeUnitId = null;
  activePartIndex = null;
  activeReviewDate = dateStr;
  sessionCorrect = 0;
  sessionWrong = 0;
  sessionWrongItems = [];
  sessionMockResults = [];
  updateHeaderActions(true);
  setHeaderOptionsExpanded(false);
  renderQuestion();
}

// 현재 문제에 대해 현재 과목 키워드를 포함해 구글 AI 검색으로 추가 정보 조회
function searchWithGoogleAI() {
  const q = currentQuestions[currentIndex];
  if (!q) return;

  if (autoNextTimeoutId !== null || autoNextIntervalId !== null) {
    pauseAutoNextTimer("추가 정보 검색으로 자동 전환이 일시 중지되었습니다.");
  }

  const cfg = getCurrentSubjectConfig();
  const displayIndices = q.displayChoiceIndices || (q.choices || []).map((_, i) => i);
  const choicesText = displayIndices
    .map((origIdx, displayIdx) => `${displayIdx + 1}) ${q.choices[origIdx]}`)
    .join(" ");

  const query = `${cfg.searchPrefix} [${q.unitTitle}] ${q.question} (보기: ${choicesText}) 핵심 개념 및 해설`;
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
  const cfg = getCurrentSubjectConfig();
  const displayIndices = q.displayChoiceIndices || (q.choices || []).map((_, i) => i);
  const progress = Math.round((currentIndex / currentQuestions.length) * 100);
  const mockActive = isMockExamMode();

  const modeLabel = mode === "review"
    ? `오답 노트 복습 (${activeReviewDate})`
    : (mockActive
        ? `실전 모의고사 (${getMockExamTotalCount()}문항 · 해설 생략)`
        : (activePartIndex ? `단원 테스트 · 테스트 ${activePartIndex}` : "단원 테스트"));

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
        ${currentIndex + 1} / ${currentQuestions.length} · 원문항 ${q.number}번
      </div>

      <h3 class="h5 mb-4">${q.question}</h3>

      <!-- 보기 영역 및 해설 모달 컨테이너 -->
      <div class="choices-stage" id="choices-stage">
        <div class="d-grid gap-2" id="choices-container">
          ${displayIndices.map((origIndex, displayIndex) => `
            <button type="button"
              class="btn btn-outline-secondary choice-btn"
              id="q-${q.id}-choice-${displayIndex}"
              data-display-index="${displayIndex}"
              data-orig-index="${origIndex}"
              onclick="selectChoice(${displayIndex})">
              <strong class="me-2">${displayIndex + 1}.</strong>${q.choices[origIndex]}
            </button>
          `).join("")}
        </div>

        <!-- 단원 테스트 및 오답 다시 풀기 전용 해설 모달 팝업 -->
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
        ${!mockActive ? `
          <button
            type="button"
            id="google-ai-search-btn"
            class="btn btn-outline-info"
            onclick="searchWithGoogleAI()"
            title="${cfg.searchPrefix} 기준으로 구글 AI 검색에서 추가 정보를 확인합니다.">
            구글 AI 검색
          </button>
        ` : ""}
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

function selectChoice(displayChoiceIndex) {
  if (selectedChoice !== null) return;

  clearActiveFocus();
  selectedChoice = displayChoiceIndex;
  const q = currentQuestions[currentIndex];
  const displayIndices = q.displayChoiceIndices || (q.choices || []).map((_, i) => i);

  const selectedOrigIndex = displayIndices[displayChoiceIndex];
  const correctDisplayIndex = displayIndices.indexOf(q.answer);
  const isCorrect = selectedOrigIndex === q.answer;
  const mockActive = isMockExamMode();

  if (isCorrect) {
    sessionCorrect++;
  } else {
    sessionWrong++;
    lastSessionWrongQuestions.push(q);
    if (mockActive) {
      sessionWrongItems.push(q.id);
    } else {
      sessionWrongItems.push(q.number);
    }
  }

  // 1) 실전 모의고사 실행 시: 해설을 보이지 않고 즉시 다음 문제로 전환
  if (mockActive) {
    sessionMockResults.push({
      questionId: q.id,
      unitId: q.unitId,
      rawUnitTitle: q.rawUnitTitle || q.unitTitle,
      mockSectionId: q.mockSectionId,
      mockSectionLabel: q.mockSectionLabel,
      number: q.number,
      isCorrect
    });

    document.querySelectorAll(".choice-btn").forEach((button, dIdx) => {
      button.disabled = true;
      button.classList.remove("correct", "incorrect", "active", "focus");
      button.blur();
      if (dIdx === displayChoiceIndex) {
        button.classList.add("active");
      }
    });

    clearAutoNextTimers();
    autoNextTimeoutId = setTimeout(() => {
      clearAutoNextTimers();
      nextQuestion();
    }, 300);
    return;
  }

  // 2) 단원 테스트 및 오답 다시 풀기(review) 시: 정답/오답 표시 및 해설 모달 표시
  document.querySelectorAll(".choice-btn").forEach((button, dIdx) => {
    button.disabled = true;
    button.classList.remove("correct", "incorrect", "active", "focus");
    button.blur();
    if (dIdx === correctDisplayIndex) button.classList.add("correct");
    if (dIdx === displayChoiceIndex && !isCorrect) {
      button.classList.add("incorrect");
    }
  });

  if (!isCorrect) {
    triggerWrongBlinkEffect();
  }

  const autoDelay = getSavedAutoNextDelay();
  const hasAutoNext = autoDelay > 0;

  const modalEl = document.getElementById("choice-explanation-modal");
  if (modalEl) {
    const shownAnswerNumber = correctDisplayIndex + 1;
    const titleText = isCorrect
      ? "정답입니다! 훌륭해요, 정확히 맞히셨습니다."
      : "틀렸어요.. 핵심 내용을 다시 확인해 보세요.";
    const subAnswerText = isCorrect
      ? `선택한 ${shownAnswerNumber}번 보기가 정답입니다.`
      : `정답은 ${shownAnswerNumber}번 (${q.choices[q.answer]})입니다.`;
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
          ${q.memoryTip ? `<div class="mt-2 pt-2 border-top text-primary fw-semibold">암기 팁: ${q.memoryTip}</div>` : ""}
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

// 모의고사 영역별·단원별 채점 결과 및 보강 학습 추천 HTML 생성
function buildMockExamDetailedReportHtml() {
  if (mode !== "mock" || sessionMockResults.length === 0) return "";
  const bp = getActiveMockBlueprint();
  if (!bp) return "";

  const sectionStats = bp.map(sec => {
    const items = sessionMockResults.filter(r => r.mockSectionId === sec.id);
    const total = items.length;
    const correct = items.filter(r => r.isCorrect).length;
    const wrong = total - correct;
    const rate = total > 0 ? Math.round((correct / total) * 100) : 0;
    const unitNames = sec.unitIds
      .map(uid => {
        const idx = units.findIndex(u => u.id === uid);
        const uObj = units[idx];
        return uObj ? `${idx + 1}. ${uObj.title}` : "";
      })
      .filter(Boolean);

    return {
      ...sec,
      total,
      correct,
      wrong,
      rate,
      unitNames,
      needsReview: rate < 60
    };
  });

  const weakSections = sectionStats.filter(s => s.needsReview);
  const weakUnitButtons = weakSections.flatMap(sec =>
    sec.unitIds.map(uid => {
      const idx = units.findIndex(u => u.id === uid);
      const uObj = units[idx];
      if (!uObj) return "";
      const firstPartKey = getUnitTestParts(uObj)[0]?.sessionKey || uid;
      return `
        <button
          type="button"
          class="btn btn-outline-danger btn-sm"
          onclick="startUnitSession('${firstPartKey}')">
          ${idx + 1}. ${uObj.title} 학습하기
        </button>
      `;
    })
  ).filter(Boolean);

  return `
    <div class="sub-surface rounded-4 p-3 p-md-4 text-start mt-4">
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <div class="muted-label">출제 영역별 상세 채점 결과</div>
          <h3 class="h6 fw-bold mb-0">단원 · 영역별 성취도 분석</h3>
        </div>
        <span class="small text-secondary">* 합격 기준: 60% 이상</span>
      </div>

      <div class="table-responsive">
        <table class="table table-sm align-middle mb-0">
          <thead>
            <tr class="small text-secondary">
              <th>출제 영역 (해당 단원)</th>
              <th class="text-center text-nowrap">맞힘 / 출제</th>
              <th class="text-center text-nowrap">정답률</th>
              <th class="text-center text-nowrap">진단</th>
            </tr>
          </thead>
          <tbody>
            ${sectionStats.map(sec => `
              <tr>
                <td>
                  <div class="fw-semibold">${sec.label}</div>
                  <div class="text-secondary" style="font-size: 0.78rem;">
                    ${sec.unitNames.join(" / ")}
                  </div>
                </td>
                <td class="text-center text-nowrap fw-semibold">
                  <span class="text-success">${sec.correct}</span> / ${sec.total}
                </td>
                <td class="text-center text-nowrap">
                  <span class="fw-bold ${sec.needsReview ? "text-danger" : "text-primary"}">
                    ${sec.rate}%
                  </span>
                </td>
                <td class="text-center text-nowrap">
                  ${sec.needsReview
                    ? `<span class="badge bg-danger-subtle text-danger">보강 필요</span>`
                    : `<span class="badge bg-success-subtle text-success">양호</span>`}
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>

      <div class="mt-3 pt-3 border-top">
        ${weakSections.length > 0
          ? `
            <div class="small fw-semibold text-danger mb-2">
              보강 학습 권장 영역 (60% 미만): ${weakSections.map(s => `${s.label}(${s.rate}%)`).join(", ")}
            </div>
            <div class="d-flex flex-wrap gap-2">
              ${weakUnitButtons.join("")}
            </div>
          `
          : `
            <div class="small fw-semibold text-success mb-0">
              모든 출제 영역에서 60% 이상의 안정적인 성취도를 보였습니다! 틀린 문항만 오답 노트로 복습해 보세요.
            </div>
          `}
      </div>
    </div>
  `;
}

function renderResult() {
  clearAutoNextTimers();
  clearActiveFocus();
  setHeaderOptionsExpanded(true);
  const todayStr = getTodayDateString();
  let saveStatusMessage = "";
  let nextPartButtonHtml = "";

  if ((mode === "test" || mode === "mock") && activeSessionKey) {
    const saved = recordDailyWrongNotes(todayStr, activeSessionKey, sessionWrongItems);
    selectedDashboardDate = todayStr;
    const labelText = mode === "mock"
      ? "실전 모의고사"
      : (activePartIndex ? `테스트 ${activePartIndex}` : "단원 테스트");

    if (saved) {
      saveStatusMessage = `${todayStr} 기준 ${labelText} 기록(정답률 및 오답 문항)이 저장되었습니다.`;
    } else {
      saveStatusMessage = `${todayStr}에 이미 ${labelText} 기록이 존재하여 기존 기록을 유지했습니다(덮어쓰기 방지).`;
    }

    if (mode === "test" && activeUnitId && activePartIndex !== null) {
      const unit = units.find(u => u.id === activeUnitId);
      const parts = unit ? getUnitTestParts(unit) : [];
      const nextPart = parts.find(p => p.partIndex === activePartIndex + 1);
      if (nextPart) {
        nextPartButtonHtml = `
          <button type="button" class="btn btn-outline-primary" onclick="startUnitSession('${nextPart.sessionKey}')">
            다음 파트 이어서 풀기 (${nextPart.partLabel})
          </button>
        `;
      }
    }
  } else if (mode === "review") {
    saveStatusMessage = `${activeReviewDate} 일자의 오답 복습을 완료했습니다. (기존 일자별 기록은 보존됩니다.)`;
  }

  const totalCount = sessionCorrect + sessionWrong;
  const correctRate = totalCount > 0 ? ((sessionCorrect / totalCount) * 100).toFixed(1) : "0.0";
  const isPassScore = mode === "mock" && Number(correctRate) >= 60;
  const mockDetailedReportHtml = buildMockExamDetailedReportHtml();

  const wrongSummaryText = (() => {
    if (sessionWrongItems.length === 0) return "없음";
    if (mode === "mock") {
      return sessionWrongItems
        .map(qId => {
          const found = questions.find(q => q.id === qId);
          if (!found) return qId;
          const unitIdx = units.findIndex(u => u.id === found.unitId);
          return `${unitIdx + 1}단원-${found.number}번`;
        })
        .join(", ");
    }
    return sessionWrongItems.join(", ") + "번";
  })();

  const hasReverseWrong = lastSessionWrongQuestions.some(q => q.reverse);
  const hasReverseAll = lastSessionQuestions.some(q => q.reverse);

  document.getElementById("app").innerHTML = `
    <div class="card p-4 p-md-5 text-center">
      <div class="muted-label">
        ${mode === "review"
          ? `오답 노트 (${activeReviewDate})`
          : (mode === "mock"
              ? `실전 모의고사 (${getMockExamTotalCount()}문항)`
              : (activePartIndex ? `단원 테스트 · 테스트 ${activePartIndex}` : "단원 테스트"))}
      </div>
      <h2 class="display-6 fw-bold mt-2">
        ${mode === "review"
          ? "복습 완료!"
          : (mode === "mock"
              ? (isPassScore ? "모의고사 합격 기준 달성!" : "모의고사 완료!")
              : "테스트 완료!")}
      </h2>

      <p class="text-secondary mb-3">${saveStatusMessage}</p>

      <div class="row g-3 justify-content-center my-3">
        <div class="col-6 col-md-3">
          <div class="sub-surface rounded-3 p-3">
            <div class="muted-label">정답률${mode === "mock" ? " (60점 합격)" : ""}</div>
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
            <div class="muted-label">틀린 문항</div>
            <div class="h6 mb-0 mt-1">${wrongSummaryText}</div>
          </div>
        </div>
      </div>

      ${mockDetailedReportHtml}

      <div class="d-flex flex-wrap justify-content-center gap-2 mt-4">
        <button type="button" class="btn btn-primary" onclick="showHome()">대시보드 · 단원 선택으로</button>
        ${lastSessionWrongQuestions.length > 0
          ? `<button type="button" class="btn btn-danger" onclick="startImmediateWrongReview()">틀린 문제 바로 풀기 (${lastSessionWrongQuestions.length})</button>`
          : ""}
        ${hasReverseWrong
          ? `<button type="button" class="btn btn-outline-danger" onclick="startReverseReview(true)">틀린 문제 역문제 풀기</button>`
          : ""}
        ${hasReverseAll
          ? `<button type="button" class="btn btn-outline-secondary" onclick="startReverseReview(false)">전체 역문제 풀기</button>`
          : ""}
        ${mode === "mock"
          ? `<button type="button" class="btn btn-outline-primary" onclick="startMockExam()">새 모의고사 다시 풀기</button>`
          : ""}
        ${nextPartButtonHtml}
        ${mode === "review" && activeReviewDate
          ? `<button type="button" class="btn btn-outline-danger" onclick="startReviewByDate('${activeReviewDate}')">
              같은 날짜 오답 다시 풀기
            </button>`
          : ""}
      </div>
    </div>
  `;
}

// 모의고사/테스트 결과 화면에서 대시보드 이동 없이 오답 바로 풀기
function startImmediateWrongReview() {
  if (lastSessionWrongQuestions.length === 0) return;

  clearAutoNextTimers();
  clearActiveFocus();

  currentQuestions = shuffleArray(lastSessionWrongQuestions).map(prepareShuffledQuestion);
  currentIndex = 0;
  selectedChoice = null;
  mode = "review";
  activeSessionKey = null;
  activeUnitId = null;
  activePartIndex = null;
  activeReviewDate = "방금 완료한 세션";
  sessionCorrect = 0;
  sessionWrong = 0;
  sessionWrongItems = [];
  sessionMockResults = [];
  updateHeaderActions(true);
  setHeaderOptionsExpanded(false);
  renderQuestion();
}

// 역문제 모아 풀기 (onlyWrong = true: 틀린 문제만 / false: 전체 문제)
function startReverseReview(onlyWrong = true) {
  const sourceList = onlyWrong ? lastSessionWrongQuestions : lastSessionQuestions;
  const targetQuestions = sourceList
    .filter(q => q.reverse)
    .map(q =>
      prepareShuffledQuestion({
        id: `${q.id}_rev`,
        number: q.number,
        unitId: q.unitId,
        unitTitle: `${q.rawUnitTitle || q.unitTitle} · 역문제`,
        question: q.reverse.question,
        choices: q.reverse.choices,
        answer: q.reverse.answer,
        explanation: q.reverse.explanation,
        memoryTip: q.memoryTip || "",
        isReverse: true
      })
    );

  if (targetQuestions.length === 0) {
    alert("변환 가능한 역문제가 없습니다.");
    return;
  }

  clearAutoNextTimers();
  clearActiveFocus();

  currentQuestions = shuffleArray(targetQuestions);
  currentIndex = 0;
  selectedChoice = null;
  mode = "review";
  activeSessionKey = null;
  activeUnitId = null;
  activePartIndex = null;
  activeReviewDate = onlyWrong ? "역문제 · 틀린 문항" : "역문제 · 전체 문항";
  sessionCorrect = 0;
  sessionWrong = 0;
  sessionWrongItems = [];
  sessionMockResults = [];
  updateHeaderActions(true);
  setHeaderOptionsExpanded(false);
  renderQuestion();
}

// 앱 시작 진입점: URL 학습 기록 병합 · 테마 · 자동전환 설정 적용 및 인증 여부 확인 후 분기
async function initApp() {
  importLearningRecordFromUrlHash();
  applyTheme(getSavedTheme());
  initAutoNextSelect();
  syncSubjectUI();
  const loggedIn = await isAuthenticated();
  if (loggedIn) {
    await loadQuizData();
  } else {
    renderLogin();
  }
}

initApp();