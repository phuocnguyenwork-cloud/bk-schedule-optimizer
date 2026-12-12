/**
 * BK Schedule Optimizer — Frontend Application Logic
 * Handles UI interactions, course management, and parse result rendering.
 */

const ENABLE_GOOGLE_CALENDAR = false;

// ──────────────────────────────────────────────
// Theme Manager (Dark / Light)
// ──────────────────────────────────────────────

const ThemeManager = (() => {
  const KEY = 'BK_THEME';
  const ROOT = document.documentElement;
  const mediaQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function getSystemTheme() {
    return mediaQuery && mediaQuery.matches ? 'dark' : 'light';
  }

  function syncUI(theme) {
    const $toggle = document.getElementById('btnThemeToggle');
    if (!$toggle) return;
    $toggle.querySelectorAll('[data-theme-target]').forEach((btn) => {
      const isMatch = btn.getAttribute('data-theme-target') === theme;
      btn.classList.toggle('is-active', isMatch);
      btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    });
  }

  /** Áp dụng theme lên <html> element */
  function apply(theme) {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    ROOT.setAttribute('data-theme', resolved);
    syncUI(resolved);
  }

  /** Lấy theme hiện tại */
  function current() {
    return ROOT.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  /** Đặt và ghi nhớ lựa chọn theme của người dùng */
  function set(theme) {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    apply(resolved);
    localStorage.setItem(KEY, resolved);
  }

  /** Khởi tạo từ localStorage hoặc cài đặt hệ điều hành */
  function init() {
    const saved = localStorage.getItem(KEY);
    apply(saved || getSystemTheme());
    if (mediaQuery) {
      const onSystemChange = (e) => {
        if (!localStorage.getItem(KEY)) {
          apply(e.matches ? 'dark' : 'light');
        }
      };
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', onSystemChange);
      } else if (typeof mediaQuery.addListener === 'function') {
        mediaQuery.addListener(onSystemChange);
      }
    }
  }

  /** Toggle giữa dark và light, lưu preference */
  function toggle() {
    set(current() === 'dark' ? 'light' : 'dark');
  }

  return { init, set, toggle, current, syncUI };
})();

// Khởi tạo theme ngay lập tức (trước khi render DOM) để tránh flash
ThemeManager.init();

const COURSE_COLOR_VARS = [
  'var(--course-0)',
  'var(--course-1)',
  'var(--course-2)',
  'var(--course-3)',
  'var(--course-4)',
];

function getCourseColorVar(courseCode, fallbackIdx = 0) {
  const idx = allCourses.findIndex((c) => c.code === courseCode);
  const resolved = idx !== -1 ? idx : fallbackIdx;
  return COURSE_COLOR_VARS[((resolved % COURSE_COLOR_VARS.length) + COURSE_COLOR_VARS.length) % COURSE_COLOR_VARS.length];
}

// ──────────────────────────────────────────────
// State
// ──────────────────────────────────────────────

/** @type {import('./parser.js').Course[]} */
const allCourses = [];

/** @type {number|null} Index of currently selected course for detail view */
let activeCourseIndex = null;

// ──────────────────────────────────────────────
// State Persistence (localStorage, TTL 24h)
// ──────────────────────────────────────────────

const StateManager = (() => {
  const CACHE_KEY = 'BK_SCHEDULE_STATE';
  const TTL_MS = 24 * 60 * 60 * 1000; // 24 giờ

  /**
   * Lưu toàn bộ trạng thái hiện tại vào localStorage.
   * @param {object} [solverResult] - Kết quả solver (tuỳ chọn, chỉ lưu khi đã chạy tối ưu).
   */
  function save(solverResult) {
    try {
      const criteria = {};
      ['critFewestDays', 'critMostDays', 'critEarlyWeek', 'critLateWeek',
        'critMorning', 'critAfternoon', 'critClose', 'critFar',
        'critMinBreak', 'critMinBreakAtLeast'].forEach(id => {
          const el = document.getElementById(id);
          if (el) criteria[id] = el.checked;
        });
      const $minBreakVal = document.getElementById('critMinBreakValue');
      if ($minBreakVal) {
        criteria.critMinBreakValue = $minBreakVal.value;
      }

      // Lưu trạng thái filter nhóm lớp
      const filters = {};
      ['filterA', 'filterCC', 'filterL', 'filterTN'].forEach(id => {
        const el = document.getElementById(id);
        if (el) filters[id] = el.checked;
      });

      const payload = {
        timestamp: Date.now(),
        courses: allCourses,
        criteria,
        filters,
        solverResult: solverResult || window._solverResults || null,
      };
      localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
    } catch (e) {
      // localStorage đầy hoặc bị chặn — không crash ứng dụng
      console.warn('[StateManager] Không thể lưu trạng thái:', e.message);
    }
  }

  /**
   * Tải trạng thái từ localStorage.
   * @returns {object|null} payload đã lưu, hoặc null nếu không có / đã hết hạn.
   */
  function load() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || !data.timestamp) return null;
      if (Date.now() - data.timestamp > TTL_MS) {
        localStorage.removeItem(CACHE_KEY);
        return null;
      }
      return data;
    } catch (e) {
      return null;
    }
  }

  /** Xoá toàn bộ session đã lưu. */
  function clear() {
    localStorage.removeItem(CACHE_KEY);
  }

  /**
   * Trả về chuỗi thời gian còn lại theo định dạng "Xh Ym" hoặc null.
   * @param {number} timestamp
   */
  function remainingTime(timestamp) {
    const remainMs = TTL_MS - (Date.now() - timestamp);
    if (remainMs <= 0) return null;
    const h = Math.floor(remainMs / 3600000);
    const m = Math.floor((remainMs % 3600000) / 60000);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  }

  return { save, load, clear, remainingTime };
})();

// ──────────────────────────────────────────────
// DOM Elements
// ──────────────────────────────────────────────

const $input = document.getElementById('courseInput');
const $btnParse = document.getElementById('btnParse');
const $btnClear = document.getElementById('btnClear');
const $btnSample = document.getElementById('btnSample');
const $warnings = document.getElementById('warnings');
const $warningsList = document.getElementById('warningsList');
const $coursesSection = document.getElementById('coursesSection');
const $coursesList = document.getElementById('coursesList');
const $btnClearAllCourses = document.getElementById('btnClearAllCourses');
const $resultSection = document.getElementById('resultSection');
const $resultTitle = document.getElementById('resultTitle');
const $resultDesc = document.getElementById('resultDesc');
const $resultContent = document.getElementById('resultContent');
const $headerStats = document.getElementById('headerStats');
const $btnCollapseResult = document.getElementById('btnCollapseResult');

const $filterA = document.getElementById('filterA');
const $filterCC = document.getElementById('filterCC');
const $filterL = document.getElementById('filterL');
const $filterTN = document.getElementById('filterTN');

const $optimizeSection = document.getElementById('optimizeSection');
const $btnOptimize = document.getElementById('btnOptimize');
const $btnThemeToggle = document.getElementById('btnThemeToggle');
const $btnToggleManualInput = document.getElementById('btnToggleManualInput');
const $manualInputWrap = document.getElementById('manualInputWrap');
const $coursesCount = document.getElementById('coursesCount');

// ──────────────────────────────────────────────
// Sample Data
// ──────────────────────────────────────────────

const SAMPLE_DATA = `STT\t\tMã MH\tTên MH\tSố tín chỉ\tBB/TC\t
1\t\tCO3093\tMạng máy tính\t3.0\t\t
CO3093 - Mạng máy tính
Nhóm lớp\tDK/ Sĩ số\tNgôn ngữ\tNhóm LT\tGiảng viên\tNhóm BT\tGiảng viên BT/TN\tSĩ số LT\t#
A01_A01\t40/40\tV\tA01\t\tA01\t\t80\t
Thứ\tTiết\tPhòng\tCS\tBT/TN\tTuần học
Thứ 4\t- - - - - - - 8 9 10 11 12 - - - -\tC6-509\t1\t\t-----6---0-2-4----------------
Thứ 5\t- 2 3 - - - - - - - - - - - - -\tB1-214\t1\t\t1234567-90123456--------------
A01_A02\t22/40\tV\tA01\t\tA02\t\t80\t
Thứ\tTiết\tPhòng\tCS\tBT/TN\tTuần học
Thứ 3\t- - - - - - - 8 9 10 11 12 - - - -\tC6-102\t1\t\t-----6---0-2-4----------------
Thứ 5\t- 2 3 - - - - - - - - - - - - -\tB1-214\t1\t\t1234567-90123456--------------
CC01_CC01\t38/40\tTA\tCC01\t\tCC01\t\t80\t
Thứ\tTiết\tPhòng\tCS\tBT/TN\tTuần học
Thứ 4\t- - - - - - - - 9 10 - - - - - -\tB1-208\t1\t\t1234567-90123456--------------
Thứ 5\t- - - - - - - 8 9 10 11 12 - - - -\tC6-103\t1\t\t------7-9-1-3-----------------`;

// ──────────────────────────────────────────────
// Event Listeners
// ──────────────────────────────────────────────

$input.addEventListener('input', () => {
  const hasData = $input.value.trim().length > 0;
  $btnParse.disabled = !hasData;
  if (hasData) {
    $input.classList.add('textarea--has-data');
  } else {
    $input.classList.remove('textarea--has-data');
  }
});

$btnParse.addEventListener('click', handleParse);
$btnClear.addEventListener('click', handleClear);
$btnSample.addEventListener('click', handleSample);
$btnCollapseResult.addEventListener('click', () => {
  $resultSection.style.display = 'none';
  activeCourseIndex = null;
  renderCoursesList(); // update active state
});

if ($btnThemeToggle) {
  ThemeManager.syncUI(ThemeManager.current());
  $btnThemeToggle.addEventListener('click', (e) => {
    const targetBtn = e.target.closest('[data-theme-target]');
    if (targetBtn) {
      ThemeManager.set(targetBtn.getAttribute('data-theme-target'));
    } else {
      ThemeManager.toggle();
    }
  });
}

if ($btnToggleManualInput && $manualInputWrap) {
  $btnToggleManualInput.addEventListener('click', () => {
    const isHidden = $manualInputWrap.hidden;
    $manualInputWrap.hidden = !isHidden;
    $btnToggleManualInput.textContent = isHidden ? 'Đóng ô nhập' : 'Mở ô nhập';
    $btnToggleManualInput.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
    if (isHidden && $input) $input.focus();
  });
}

if ($btnClearAllCourses) {
  $btnClearAllCourses.addEventListener('click', clearAllCourses);
}

[$filterA, $filterCC, $filterL, $filterTN].forEach(el => {
  if (el) {
    el.addEventListener('change', () => {
      if (activeCourseIndex !== null) {
        renderCourseDetail(activeCourseIndex);
      }
      if (activePickerCourseCode && window._solverResults) {
        renderOptimizeGroupPicker(activeResultIndex);
      }
      StateManager.save();
    });
  }
});

// Các cặp tiêu chí đối kháng nhau (loại trừ lẫn nhau, chỉ chọn tối đa 1 trong mỗi cặp)
const CONFLICTING_CRITERIA_PAIRS = [
  ['critFewestDays', 'critMostDays'],
  ['critEarlyWeek', 'critLateWeek'],
  ['critMorning', 'critAfternoon'],
  ['critMinBreak', 'critMinBreakAtLeast'],
];

CONFLICTING_CRITERIA_PAIRS.forEach(([idA, idB]) => {
  const elA = document.getElementById(idA);
  const elB = document.getElementById(idB);
  if (elA && elB) {
    elA.addEventListener('change', () => {
      if (elA.checked) {
        elB.checked = false;
      }
      StateManager.save();
    });
    elB.addEventListener('change', () => {
      if (elB.checked) {
        elA.checked = false;
      }
      StateManager.save();
    });
  }
});

// Tự động lưu khi thay đổi các tiêu chí độc lập
['critClose', 'critFar'].forEach(id => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('change', () => {
      StateManager.save();
    });
  }
});

// Khi người dùng nhập số tiết nghỉ tối thiểu → tự bật lựa chọn tương ứng và tắt lựa chọn đối kháng
const $critMinBreakValue = document.getElementById('critMinBreakValue');
if ($critMinBreakValue) {
  $critMinBreakValue.addEventListener('input', () => {
    const elAtLeast = document.getElementById('critMinBreakAtLeast');
    const elShort = document.getElementById('critMinBreak');
    if (elAtLeast && !elAtLeast.checked) elAtLeast.checked = true;
    if (elShort && elShort.checked) elShort.checked = false;
    StateManager.save();
  });
  $critMinBreakValue.addEventListener('change', () => {
    const n = Math.max(1, Math.min(10, parseInt($critMinBreakValue.value, 10) || 1));
    $critMinBreakValue.value = String(n);
    StateManager.save();
  });
}

// Allow Ctrl+Enter to parse
$input.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !$btnParse.disabled) {
    handleParse();
  }
});

// ──────────────────────────────────────────────
// Handlers
// ──────────────────────────────────────────────

function handleParse() {
  const raw = $input.value.trim();
  if (!raw) return;



  // ── DEBUG: Log phân tích dữ liệu đầu vào ──
  const lines = raw.split('\n');
  console.group('🔍 DEBUG: Phân tích dữ liệu đầu vào');
  console.log(`Tổng dòng: ${lines.length}`);
  lines.slice(0, 15).forEach((line, i) => {
    const tabCount = (line.match(/\t/g) || []).length;
    const maxSpaces = Math.max(...(line.match(/ +/g) || ['']).map(s => s.length));
    const hasTab = tabCount > 0;
    console.log(`  Dòng ${i + 1}: tabs=${tabCount} maxSpaces=${maxSpaces} ${hasTab ? '✅TAB' : '⚠️SPACE'} | "${line.substring(0, 80)}"`);
  });
  console.groupEnd();

  const result = window.CourseParser.parseCourseData(raw);

  // ── DEBUG: Log kết quả parse ──
  console.group('📊 DEBUG: Kết quả parse');
  console.log(`Courses: ${result.courses.length}, Warnings: ${result.warnings.length}`);
  result.courses.forEach(c => {
    console.log(`  ${c.code}: ${c.classGroups.length} nhóm`);
    c.classGroups.forEach(g => {
      console.log(`    ${g.groupCode}: ${g.schedules.length} schedules`);
      g.schedules.forEach(s => {
        console.log(`      ${s.dayLabel} | Tiết ${s.periods.join(',')} | ${s.room} (CS${s.campus})`);
      });
    });
  });
  if (result.warnings.length > 0) {
    console.log('⚠️ Warnings:');
    result.warnings.forEach(w => console.log(`  ${w}`));
  }
  console.groupEnd();



  // Show warnings
  if (result.warnings.length > 0) {
    $warnings.style.display = 'block';
    $warningsList.innerHTML = result.warnings
      .map((w) => `<li>${escapeHtml(w)}</li>`)
      .join('');
  } else {
    $warnings.style.display = 'none';
  }

  // Add parsed courses
  if (result.courses.length === 0) {
    showToast('Không tìm thấy môn học nào trong dữ liệu!', true);
    return;
  }

  let addedCount = 0;
  for (const course of result.courses) {
    // Check duplicate
    const exists = allCourses.find((c) => c.code === course.code);
    if (exists) {
      showToast(`Môn ${course.code} đã tồn tại! hihi Bỏ qua.`, true);
      allCourses.pop(course);
      allCourses.push(course);

      continue;
    }
    allCourses.push(course);
    addedCount++;
  }

  if (addedCount > 0) {
    showToast(`Đã thêm ${addedCount} môn học (${result.courses.reduce((s, c) => s + c.classGroups.length, 0)} nhóm lớp)`);

    // Clear input
    $input.value = '';
    $input.classList.remove('textarea--has-data');
    $btnParse.disabled = true;

    // Show and render courses
    renderCoursesList();
    updateHeaderStats();

    // Auto-show detail of the last added course
    activeCourseIndex = allCourses.length - 1;
    renderCourseDetail(activeCourseIndex);
    renderCoursesList();

    // Lưu trạng thái sau khi thêm môn
    StateManager.save();
  }
}

function handleClear() {
  $input.value = '';
  $input.classList.remove('textarea--has-data');
  $btnParse.disabled = true;
  $warnings.style.display = 'none';
}

function handleSample() {
  if ($manualInputWrap && $manualInputWrap.hidden) {
    $manualInputWrap.hidden = false;
    if ($btnToggleManualInput) {
      $btnToggleManualInput.textContent = 'Đóng ô nhập';
      $btnToggleManualInput.setAttribute('aria-expanded', 'true');
    }
  }
  $input.value = SAMPLE_DATA;
  $input.classList.add('textarea--has-data');
  $btnParse.disabled = false;
  $input.focus();
  showToast('Đã điền dữ liệu mẫu. Nhấn "Thêm môn" để tiếp tục.');
}

// ──────────────────────────────────────────────
// Renderers
// ──────────────────────────────────────────────

function getCourseTypeBadge(course) {
  if (course.allowedGroupTypes && course.allowedGroupTypes.length > 0) {
    return course.allowedGroupTypes.join('+');
  }
  const types = getGroupTypesForCourse(course);
  if (types.includes('TN')) return 'TN';
  if (types.includes('L')) return 'L';
  if (types.includes('CC')) return 'CC';
  if (types.includes('A')) return 'A';
  return types[0] || 'L';
}

function renderCoursesList() {
  if ($coursesCount) {
    $coursesCount.textContent = `${allCourses.length} môn`;
  }
  if ($btnClearAllCourses) {
    $btnClearAllCourses.hidden = allCourses.length === 0;
  }

  $coursesSection.style.display = 'block';
  if ($optimizeSection) $optimizeSection.style.display = 'block';

  if (allCourses.length === 0) {
    $coursesList.innerHTML = '<div class="courses-empty">Chưa có môn học nào.</div>';
    return;
  }

  $coursesList.innerHTML = allCourses
    .map((course, idx) => {
      const isActive = idx === activeCourseIndex;
      const groupCount = course.classGroups.length;
      const availCount = course.classGroups.filter((g) => g.enrolled < g.capacity).length;
      const courseColor = getCourseColorVar(course.code, idx);
      const typeLabel = getCourseTypeBadge(course);
      const disabledCount = Array.isArray(course.disabledGroupCodes) ? course.disabledGroupCodes.length : 0;
      const titleHint = disabledCount > 0
        ? `${course.name} (đang ẩn ${disabledCount} nhóm)`
        : course.name;

      return `
        <div class="course-row ${isActive ? 'course-row--active' : ''}"
             onclick="selectCourse(${idx})"
             data-idx="${idx}"
             title="${escapeHtml(titleHint)}">
          <span class="course-row__code" style="color: ${courseColor}">${escapeHtml(course.code)}</span>
          <span class="course-row__name">${escapeHtml(course.name)}</span>
          <div class="course-row__right">
            <span class="course-row__meta">${course.credits} TC · ${availCount}/${groupCount}</span>
            <span class="course-row__type">${escapeHtml(typeLabel)}</span>
            <button type="button"
                    class="course-row__remove"
                    onclick="event.stopPropagation(); removeCourse(${idx})"
                    title="Xóa môn ${escapeHtml(course.code)}"
                    aria-label="Xóa môn ${escapeHtml(course.code)}">×</button>
          </div>
        </div>
      `;
    })
    .join('');
}

function getGlobalTypeFilters() {
  return {
    showA: $filterA ? $filterA.checked : true,
    showCC: $filterCC ? $filterCC.checked : true,
    showL: $filterL ? $filterL.checked : true,
    showTN: $filterTN ? $filterTN.checked : true,
  };
}

function filterGroupsByType(course, globalFilters = getGlobalTypeFilters()) {
  const hasCustomFilter = course.allowedGroupTypes && course.allowedGroupTypes.length > 0;
  return course.classGroups.filter((group) => {
    const gc = group.groupCode;
    if (hasCustomFilter) {
      return course.allowedGroupTypes.some(type => gc.startsWith(type));
    }
    if (gc.startsWith('CC')) return globalFilters.showCC;
    if (gc.startsWith('A')) return globalFilters.showA;
    if (gc.startsWith('L')) return globalFilters.showL;
    if (gc.startsWith('TN')) return globalFilters.showTN;
    return true;
  });
}

function getGroupTypeFromCode(groupCode) {
  const code = String(groupCode || '').toUpperCase();
  if (code.startsWith('CC')) return 'CC';
  if (code.startsWith('TN')) return 'TN';
  if (code.startsWith('L')) return 'L';
  if (code.startsWith('A')) return 'A';
  return null;
}

function getRegisteredGroupTypes(course) {
  return (course.classGroups || [])
    .filter((group) => group.registered === true)
    .map((group) => getGroupTypeFromCode(group.groupCode))
    .filter(Boolean)
    .filter((type, index, types) => types.indexOf(type) === index)
    .sort();
}

function isUsingRegisteredGroupDefault(course) {
  const registeredTypes = getRegisteredGroupTypes(course);
  if (registeredTypes.length === 0) return false;
  if (typeof course.useRegisteredGroupDefault === 'boolean') return course.useRegisteredGroupDefault;

  const hasCustomTypeFilter = Array.isArray(course.allowedGroupTypes) && course.allowedGroupTypes.length > 0;
  const hasManualGroupFilter = Array.isArray(course.disabledGroupCodes) && course.disabledGroupCodes.length > 0;
  return !hasCustomTypeFilter && !hasManualGroupFilter;
}

function filterCourseGroups(course, globalFilters = getGlobalTypeFilters()) {
  const typeFiltered = filterGroupsByType(course, globalFilters);
  if (!isUsingRegisteredGroupDefault(course)) return typeFiltered;
  const registeredTypes = new Set(getRegisteredGroupTypes(course));
  return typeFiltered.filter((group) => registeredTypes.has(getGroupTypeFromCode(group.groupCode)));
}

function renderCourseDetail(idx, { scroll = true } = {}) {
  const course = allCourses[idx];
  if (!course) return;

  const expandedGroupCodes = new Set(
    Array.from($resultContent.querySelectorAll('.group-card--expanded'))
      .filter((card) => card.dataset.courseCode === course.code)
      .map((card) => card.dataset.groupCode)
  );

  const hasCustomFilter = course.allowedGroupTypes && course.allowedGroupTypes.length > 0;
  const registeredGroupTypes = getRegisteredGroupTypes(course);
  const usesRegisteredGroupDefault = isUsingRegisteredGroupDefault(course);
  const filteredGroups = filterCourseGroups(course);
  const disabledSet = new Set(Array.isArray(course.disabledGroupCodes) ? course.disabledGroupCodes : []);
  const activeForOptimizeCount = filteredGroups.filter(g => !disabledSet.has(g.groupCode)).length;

  // Render pills lọc nhóm xếp lịch
  const availableTypes = getGroupTypesForCourse(course);
  const pillsHtml = availableTypes.map(type => {
    const countForType = course.classGroups.filter(g => g.groupCode.startsWith(type)).length;
    const isActive = hasCustomFilter && course.allowedGroupTypes.includes(type);
    return `<button class="filter-pill ${isActive ? 'filter-pill--active' : ''}" onclick="event.stopPropagation(); setCourseGroupFilter(${idx}, '${type}')">${escapeHtml(type)} (${countForType})</button>`;
  }).join('');

  const registeredTypeLabel = registeredGroupTypes.join(', ');
  const registeredFilterHtml = registeredGroupTypes.length > 0
    ? `<button type="button" class="filter-pill ${usesRegisteredGroupDefault ? 'filter-pill--active' : ''}"
               onclick="event.stopPropagation(); setCourseRegisteredGroupFilter(${idx})"
               title="Chỉ xét các nhóm thuộc loại mã đã đăng ký trên MyBK">
         Loại đã đăng ký: ${escapeHtml(registeredTypeLabel)}
       </button>`
    : '';
  const isAllActive = !hasCustomFilter && !usesRegisteredGroupDefault;
  const registeredHint = usesRegisteredGroupDefault
    ? `<span class="filter-pill-hint">Mặc định xét mọi nhóm loại ${escapeHtml(registeredTypeLabel)}; ví dụ đăng ký L01 thì các nhóm L01, L02 đều được xét. Chọn Tất cả hoặc loại khác để mở rộng.</span>`
    : '';
  const noRegisteredMatchWarning = usesRegisteredGroupDefault && filteredGroups.length === 0
    ? '<span class="filter-pill-warning">Không có nhóm thuộc loại đã đăng ký khớp bộ lọc chung. Chọn Tất cả để xem các nhóm khác.</span>'
    : '';
  const resetDisabledHtml = disabledSet.size > 0
    ? `<button type="button" class="filter-pill filter-pill--reset" onclick="event.stopPropagation(); resetCourseDisabledGroups(${idx})" title="Bật lại các nhóm lớp đã bỏ qua">Bật lại tất cả (${disabledSet.size} đã bỏ)</button>`
    : '';
  const noActiveWarning = filteredGroups.length > 0 && activeForOptimizeCount === 0
    ? '<span class="filter-pill-warning">Chưa chọn nhóm nào để xếp lịch</span>'
    : '';

  const groupFilterHtml = `
    <div class="result-group-filter">
      <span class="result-group-filter__label">Nhóm xếp lịch:</span>
      ${registeredFilterHtml}
      <button type="button" class="filter-pill ${isAllActive ? 'filter-pill--active' : ''}" onclick="event.stopPropagation(); setCourseGroupFilter(${idx}, null)">Tất cả</button>
      ${pillsHtml}
      ${resetDisabledHtml}
      ${filteredGroups.length === 0 && hasCustomFilter ? '<span class="filter-pill-warning">0 nhóm khả dụng</span>' : ''}
      ${noActiveWarning}
      ${noRegisteredMatchWarning}
      ${registeredHint}
    </div>
  `;

  $resultSection.style.display = 'block';
  $resultTitle.textContent = `${course.code} — ${course.name}`;
  $resultDesc.textContent = `${course.credits} tín chỉ · ${course.classGroups.length} nhóm lớp (hiển thị ${filteredGroups.length}, dùng xếp lịch ${activeForOptimizeCount})`;

  // Thêm hàng pills filter nhóm ngay sau desc
  let $groupFilter = document.getElementById('resultGroupFilter');
  if (!$groupFilter) {
    $groupFilter = document.createElement('div');
    $groupFilter.id = 'resultGroupFilter';
    $resultDesc.insertAdjacentElement('afterend', $groupFilter);
  }
  $groupFilter.innerHTML = groupFilterHtml;

  if (filteredGroups.length === 0) {
    $resultContent.innerHTML = '<div class="empty-state">Không có nhóm lớp nào khớp với bộ lọc.</div>';
    return;
  }

  $resultContent.innerHTML = filteredGroups
    .map((group, gIdx) => {
      const capacity = Number(group.capacity);
      const enrolled = Number(group.enrolled);
      const hasKnownCapacity = Number.isFinite(capacity) && capacity > 0 && Number.isFinite(enrolled);
      const isFull = hasKnownCapacity && enrolled >= capacity;
      const isWatched = Boolean(window.MyBKImport?.isCapacityWatched?.(course.code, group.groupCode));
      const capacityClass = isFull ? 'capacity--full' : 'capacity--avail';
      const langClass = group.language === 'V' ? 'lang--vi' : 'lang--en';
      const langLabel = group.language === 'V' ? 'VN' : 'EN';
      const watchButtonHtml = isFull || isWatched
        ? `<button type="button" class="btn-watch-slot ${isWatched ? 'btn-watch-slot--active' : ''}"
                   onclick="event.stopPropagation(); toggleCapacityWatch(${idx}, '${escapeHtml(group.groupCode)}')"
                   title="${isWatched ? 'Dừng theo dõi lớp này' : 'Báo khi lớp có chỗ trống'}">
             ${isWatched ? 'Dừng theo dõi' : 'Báo khi có chỗ'}
           </button>`
        : '';

      const scheduleRows = group.schedules
        .map((s) => {
          const periodsStr = s.periods.length > 0
            ? `${s.periods[0]}-${s.periods[s.periods.length - 1]}`
            : '—';
          const weeksStr = window.CourseParser.formatWeekRanges(s.weeks);

          return `
            <tr>
              <td class="td-day">${escapeHtml(s.dayLabel)}</td>
              <td class="td-periods">Tiết ${periodsStr}</td>
              <td class="td-room">${escapeHtml(s.room)}</td>
              <td>CS${escapeHtml(s.campus)}</td>
              <td class="td-weeks">Tuần ${escapeHtml(weeksStr)}</td>
            </tr>
          `;
        })
        .join('');

      const isGroupDisabled = disabledSet.has(group.groupCode);
      const toggleBtnClass = isGroupDisabled ? 'btn-group-toggle--off' : 'btn-group-toggle--on';
      const toggleBtnLabel = isGroupDisabled ? 'Bỏ qua' : 'Xếp lịch';
      const toggleBtnTitle = isGroupDisabled
        ? 'Nhóm này đang bị loại khỏi danh sách xếp lịch. Bấm để bật lại.'
        : 'Nhóm này sẽ được dùng để xếp lịch. Bấm để bỏ qua.';

      return `
        <div class="group-card ${isGroupDisabled ? 'group-card--disabled' : ''} ${expandedGroupCodes.has(group.groupCode) ? 'group-card--expanded' : ''}"
             id="group-${idx}-${gIdx}"
             data-course-code="${escapeHtml(course.code)}"
             data-group-code="${escapeHtml(group.groupCode)}">
          <div class="group-card__header" onclick="toggleGroup('group-${idx}-${gIdx}')">
            <div class="group-card__left">
              <span class="group-card__code">${escapeHtml(group.groupCode)}</span>
              ${group.registered ? '<span class="group-card__registered">Đã đăng ký</span>' : ''}
              <span class="group-card__lang ${langClass}">${langLabel}</span>
              <span class="group-card__lt-bt">LT: ${escapeHtml(group.theoryGroup)} · BT: ${escapeHtml(group.practiceGroup)}</span>
            </div>
            <div class="group-card__right">
              ${watchButtonHtml}
              <button type="button" class="btn-group-toggle ${toggleBtnClass}"
                      onclick="event.stopPropagation(); toggleCourseGroup(${idx}, '${escapeHtml(group.groupCode)}')"
                      title="${toggleBtnTitle}">
                ${toggleBtnLabel}
              </button>
              <span class="group-card__capacity ${capacityClass}">
                ${group.enrolled}/${group.capacity}
              </span>
              <span class="group-card__arrow">+</span>
            </div>
          </div>
          <div class="group-card__body">
            <table class="schedule-table">
              <thead>
                <tr>
                  <th>Thứ</th>
                  <th>Tiết</th>
                  <th>Phòng</th>
                  <th>CS</th>
                  <th>Tuần học</th>
                </tr>
              </thead>
              <tbody>
                ${scheduleRows}
              </tbody>
            </table>
          </div>
        </div>
      `;
    })
    .join('');

  if (scroll) {
    $resultSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

async function toggleCapacityWatch(courseIdx, groupCode) {
  const course = allCourses[courseIdx];
  const group = course && course.classGroups.find((item) => item.groupCode === groupCode);
  const monitor = window.MyBKImport;
  if (!course || !group || !monitor) return;

  const isWatched = monitor.isCapacityWatched(course.code, group.groupCode);
  if (!isWatched && typeof window.Notification !== 'undefined' && window.Notification.permission === 'default') {
    try { await window.Notification.requestPermission(); } catch (e) {}
  }

  const nowWatched = monitor.toggleCapacityWatch({
    courseCode: course.code,
    courseName: course.name,
    groupCode: group.groupCode,
    enrolled: Number(group.enrolled),
    capacity: Number(group.capacity),
  });

  if (!isWatched && !nowWatched) {
    showToast('Lớp này không còn đầy hoặc chưa có dữ liệu sĩ số để theo dõi.', true);
    renderCourseDetail(courseIdx, { scroll: false });
    return;
  }

  if (nowWatched) {
    if (typeof window.Notification === 'undefined' || window.Notification.permission !== 'granted') {
      showToast('Đã lưu theo dõi. Hãy cho phép thông báo trình duyệt để nhận báo khi có chỗ.', true);
    } else {
      showToast(`Đang theo dõi ${course.code} · ${group.groupCode}.`);
    }
  } else {
    showToast(`Đã dừng theo dõi ${course.code} · ${group.groupCode}.`);
  }

  renderCourseDetail(courseIdx, { scroll: false });
}

function updateHeaderStats() {
  const totalCourses = allCourses.length;
  const totalGroups = allCourses.reduce((s, c) => s + c.classGroups.length, 0);
  const totalCredits = allCourses.reduce((s, c) => s + c.credits, 0);

  if (totalCourses === 0) {
    $headerStats.innerHTML = '';
    return;
  }

  $headerStats.innerHTML = `
    <span class="header-stat"><strong>${totalCourses}</strong> môn</span>
    <span class="header-stat"><strong>${totalCredits}</strong> tín chỉ</span>
    <span class="header-stat"><strong>${totalGroups}</strong> nhóm lớp</span>
  `;
}

// ──────────────────────────────────────────────
// Actions
// ──────────────────────────────────────────────

function selectCourse(idx) {
  activeCourseIndex = idx;
  renderCourseDetail(idx);
  renderCoursesList();
}

function removeCourse(idx) {
  const course = allCourses[idx];
  allCourses.splice(idx, 1);

  if (activeCourseIndex === idx) {
    activeCourseIndex = null;
    $resultSection.style.display = 'none';
  } else if (activeCourseIndex !== null && activeCourseIndex > idx) {
    activeCourseIndex--;
  }

  renderCoursesList();
  updateHeaderStats();
  showToast(`Đã xóa môn ${course.code}`);

  // Cập nhật trạng thái đã lưu sau khi xóa môn
  StateManager.save();
}

function toggleGroup(id) {
  const el = document.getElementById(id);
  if (el) {
    el.classList.toggle('group-card--expanded');
  }
}

// ──────────────────────────────────────────────
// Per-Course Group Filter Helpers
// ──────────────────────────────────────────────

/**
 * Trả về danh sách các loại nhóm thực tế có trong môn học.
 * Ví dụ: ['A', 'CC', 'TN']
 * @param {object} course
 * @returns {string[]}
 */
function getGroupTypesForCourse(course) {
  const types = new Set();
  for (const group of course.classGroups) {
    const gc = group.groupCode;
    if (gc.startsWith('CC')) types.add('CC');
    else if (gc.startsWith('TN')) types.add('TN');
    else if (gc.startsWith('L')) types.add('L');
    else if (gc.startsWith('A')) types.add('A');
    else types.add(gc.split('_')[0] || gc); // fallback cho tiền tố lạ
  }
  return Array.from(types).sort();
}

/**
 * Toggle loại nhóm trong allowedGroupTypes của một môn.
 * Nếu type === null → reset về null (dùng bộ lọc chung).
 * @param {number} courseIdx
 * @param {string|null} type
 */
function setCourseGroupFilter(courseIdx, type) {
  const course = allCourses[courseIdx];
  if (!course) return;
  course.useRegisteredGroupDefault = false;

  if (type === null) {
    // Reset về bộ lọc chung
    course.allowedGroupTypes = null;
  } else {
    if (!course.allowedGroupTypes) {
      course.allowedGroupTypes = [type];
    } else {
      const idx = course.allowedGroupTypes.indexOf(type);
      if (idx === -1) {
        course.allowedGroupTypes.push(type);
      } else {
        course.allowedGroupTypes.splice(idx, 1);
        // Nếu mảng rỗng → reset về null (giống Tất cả)
        if (course.allowedGroupTypes.length === 0) {
          course.allowedGroupTypes = null;
        }
      }
    }
  }

  // Re-render để phản ánh thay đổi
  renderCourseDetail(courseIdx, { scroll: false });
  renderCoursesList();
  StateManager.save();
}

function setCourseRegisteredGroupFilter(courseIdx) {
  const course = allCourses[courseIdx];
  if (!course || getRegisteredGroupTypes(course).length === 0) return;
  course.allowedGroupTypes = null;
  course.useRegisteredGroupDefault = true;
  renderCourseDetail(courseIdx, { scroll: false });
  renderCoursesList();
  StateManager.save();
}

/**
 * Bật/tắt một nhóm lớp cụ thể (theo groupCode) cho việc xếp lịch của một môn.
 * @param {number} courseIdx
 * @param {string} groupCode
 */
function toggleCourseGroup(courseIdx, groupCode) {
  const course = allCourses[courseIdx];
  if (!course) return;
  if (isUsingRegisteredGroupDefault(course)) course.useRegisteredGroupDefault = false;

  if (!Array.isArray(course.disabledGroupCodes)) {
    course.disabledGroupCodes = [];
  }

  const idx = course.disabledGroupCodes.indexOf(groupCode);
  if (idx === -1) {
    course.disabledGroupCodes.push(groupCode);
  } else {
    course.disabledGroupCodes.splice(idx, 1);
  }

  renderCourseDetail(courseIdx, { scroll: false });
  renderCoursesList();
  StateManager.save();
}

/**
 * Bật lại toàn bộ nhóm lớp đã bị bỏ qua cho một môn.
 * @param {number} courseIdx
 */
function resetCourseDisabledGroups(courseIdx) {
  const course = allCourses[courseIdx];
  if (!course) return;
  course.disabledGroupCodes = [];
  renderCourseDetail(courseIdx, { scroll: false });
  renderCoursesList();
  StateManager.save();
}

// Expose globally for inline onclick handlers
window.setCourseGroupFilter = setCourseGroupFilter;
window.setCourseRegisteredGroupFilter = setCourseRegisteredGroupFilter;
window.toggleCourseGroup = toggleCourseGroup;
window.resetCourseDisabledGroups = resetCourseDisabledGroups;

// ──────────────────────────────────────────────
// Utilities
// ──────────────────────────────────────────────

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function showToast(message, isError = false) {
  // Remove existing toast
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = `toast ${isError ? 'toast--error' : ''}`;
  toast.textContent = message;
  document.body.appendChild(toast);

  setTimeout(() => toast.remove(), 3000);
}

// ──────────────────────────────────────────────
// Optimize Handler
// ──────────────────────────────────────────────


if ($btnOptimize) {
  $btnOptimize.addEventListener('click', handleOptimize);
}

const CRITERIA_CHECKBOX_IDS = [
  'critFewestDays', 'critMostDays', 'critEarlyWeek', 'critLateWeek',
  'critMorning', 'critAfternoon', 'critClose', 'critFar',
  'critMinBreak', 'critMinBreakAtLeast'
];

function getMinBreakInputValue() {
  const el = document.getElementById('critMinBreakValue');
  const parsed = el ? parseInt(el.value, 10) : 1;
  return Number.isFinite(parsed) && parsed >= 1 ? Math.min(10, parsed) : 1;
}

function collectActiveCriteriaFromUI() {
  const map = {};
  for (const id of CRITERIA_CHECKBOX_IDS) {
    const el = document.getElementById(id);
    if (el && el.checked) {
      map[id] = id === 'critMinBreakAtLeast' ? getMinBreakInputValue() : 1;
    }
  }
  return map;
}

function handleOptimize() {
  if (allCourses.length === 0) {
    showToast('Vui lòng thêm ít nhất 1 môn học trước khi tối ưu!', true);
    return;
  }

  // Đảm bảo không kích hoạt đồng thời các tiêu chí đối kháng trước khi thu thập
  CONFLICTING_CRITERIA_PAIRS.forEach(([idA, idB]) => {
    const elA = document.getElementById(idA);
    const elB = document.getElementById(idB);
    if (elA && elB && elA.checked && elB.checked) {
      elB.checked = false;
    }
  });

  // Thu thập tiêu chí đã chọn
  const activeCriteria = collectActiveCriteriaFromUI();
  if (Object.keys(activeCriteria).length === 0) {
    showToast('Vui lòng chọn ít nhất 1 tiêu chí tối ưu!', true);
    return;
  }

  // Disable nút trong lúc chạy
  $btnOptimize.disabled = true;
  $btnOptimize.textContent = 'Đang tối ưu...';

  // Lọc theo loại nhóm, mặc định giữ đúng nhóm đã đăng ký trên MyBK, rồi bỏ các nhóm đã tắt.
  const globalFilters = getGlobalTypeFilters();

  const filteredCourses = allCourses.map(course => {
    const disabledSet = new Set(Array.isArray(course.disabledGroupCodes) ? course.disabledGroupCodes : []);
    const filteredGroups = filterCourseGroups(course, globalFilters)
      .filter(group => !disabledSet.has(group.groupCode));
    return { ...course, classGroups: filteredGroups };
  });

  // Kiểm tra xem có môn nào bị lọc sạch nhóm lớp không
  const emptyCourses = filteredCourses.filter(c => c.classGroups.length === 0);
  if (emptyCourses.length > 0) {
    showToast(`Môn ${emptyCourses.map(c => c.code).join(', ')} không còn nhóm lớp nào sau khi lọc. Sẽ không có lịch hợp lệ!`, true);
  }

  // Chạy solver (dùng setTimeout để UI kịp update)
  setTimeout(() => {
    try {
      const result = window.BKOptimizerModel.solveSchedule(filteredCourses, activeCriteria, {
        maxSolutions: 500,
        topK: 10,
        timeoutMs: 15000,
      });

      console.group('🧠 DEBUG: Kết quả Solver');
      console.log(`Tổng giải pháp hợp lệ: ${result.stats.totalValid}`);
      console.log(`Tổng nhánh đã duyệt: ${result.stats.totalExplored}`);
      console.log(`Thời gian: ${result.stats.elapsedMs}ms`);
      console.log(`Timeout: ${result.stats.timedOut}`);
      console.log(`Top ${result.results.length} kết quả:`);
      result.results.forEach(r => {
        console.log(`  #${r.rank}: Score=${r.totalScore}`, r.breakdown,
          r.groups.map(g => `${g.courseCode}(${g.groupCode})`).join(', '));
      });
      console.groupEnd();

      window._lastActiveCriteria = activeCriteria;
      renderOptimizeResults(result);

      // Lưu kết quả tối ưu vào localStorage
      StateManager.save(result.results);

    } catch (err) {
      console.error('Solver error:', err);
      showToast('Lỗi khi chạy thuật toán tối ưu: ' + err.message, true);
    } finally {
      $btnOptimize.disabled = false;
      $btnOptimize.textContent = 'Tối ưu lịch học';
    }
  }, 50);
}

// ──────────────────────────────────────────────
// Optimize Result Renderers
// ──────────────────────────────────────────────

/** @type {number|null} Index of currently selected schedule result */
let activeResultIndex = 0;

/** @type {number|null} Week currently shown in the practice-session timetable */
let activePracticeWeek = null;

/** Hides extra BT/TN sessions from the main result timetable only. */
let hidePracticeSessionsInMainTimetable = false;

/** @type {string|null} Course code currently open in optimize group-switcher */
let activePickerCourseCode = null;

/** Nhóm lớp đã đăng ký trên MyBK, dùng để dựng lịch hiện tại độc lập với solver. */
let currentScheduleGroups = [];
let activeCurrentPickerCourseCode = null;
let activeCurrentPracticeWeek = null;
let hideCurrentPracticeSessionsInMainTimetable = false;

function getActiveCriteriaMap() {
  const map = collectActiveCriteriaFromUI();
  return Object.keys(map).length > 0 ? map : (window._lastActiveCriteria || {});
}

function ensureOptimizeResultSection() {
  let $optimizeResult = document.getElementById('optimizeResultSection');
  if (!$optimizeResult) {
    $optimizeResult = document.createElement('section');
    $optimizeResult.id = 'optimizeResultSection';
    $optimizeResult.className = 'card card--optimize-result';
    const $layoutRight = document.querySelector('.layout-right');
    if ($layoutRight) {
      $layoutRight.appendChild($optimizeResult);
    } else if ($optimizeSection && $optimizeSection.parentNode) {
      $optimizeSection.parentNode.insertBefore($optimizeResult, $optimizeSection.nextSibling);
    }
  }
  return $optimizeResult;
}

function renderOptimizeEmptyState() {
  const $optimizeResult = ensureOptimizeResultSection();
  $optimizeResult.style.display = 'block';
  $optimizeResult.innerHTML = `
    <div class="optimize-empty">
      <p>Chưa có phương án nào. Thêm môn học ở cột trái rồi nhấn Tối ưu lịch học.</p>
    </div>
  `;
}

function renderOptimizeResults(solverResult) {
  const $optimizeResult = ensureOptimizeResultSection();

  const { results, stats } = solverResult;
  activePickerCourseCode = null;
  activePracticeWeek = null;

  if (results.length === 0) {
    $optimizeResult.innerHTML = `
      <div class="optimize-result__head">
        <h3 class="result-detail__title">Không tìm thấy phương án phù hợp</h3>
      </div>
      <div class="optimize-empty">
        <p>Không có tổ hợp nhóm lớp nào thỏa mãn ràng buộc trùng lịch hoặc di chuyển cơ sở.</p>
        <p class="optimize-empty__hint">Thử điều chỉnh tiêu chí hoặc bộ lọc nhóm lớp của từng môn.</p>
      </div>
    `;
    $optimizeResult.style.display = 'block';
    $optimizeResult.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }

  const statsHtml = stats.timedOut
    ? '<div class="optimize-stats">Hết thời gian tìm kiếm — kết quả có thể chưa đầy đủ.</div>'
    : '';

  const tabsHtml = results.map((r, i) => `
    <button type="button"
            class="result-tab ${i === 0 ? 'result-tab--active' : ''}"
            onclick="selectResult(${i})"
            data-result-idx="${i}">
      <span class="result-tab__rank">#${r.rank}</span>
      <span class="result-tab__score">${r.totalScore.toFixed(1)}</span>
    </button>
  `).join('');

  $optimizeResult.innerHTML = `
    <div class="optimize-result__top" id="optimizeResultHeader"></div>
    ${statsHtml}
    <div class="result-tabs" id="resultTabs">
      ${tabsHtml}
    </div>
    <div id="optimizeResultDetail">
      <div class="timetable-wrap" id="optimizeTimetableWrap"></div>
      <div id="practiceWeekViewer"></div>
      <div id="optimizeGroupPicker" hidden></div>
      <div class="selected-groups-section" id="optimizeSelectedGroups"></div>
    </div>
  `;

  // Lưu results vào window để selectResult truy cập
  window._solverResults = results;
  activeResultIndex = 0;

  $optimizeResult.style.display = 'block';
  renderResultDetail(0);
  if (window.innerWidth < 1000) {
    $optimizeResult.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

/** Dựng lịch hiện tại từ các nhóm mà MyBK đánh dấu registered. */
function refreshCurrentScheduleGroups() {
  currentScheduleGroups = allCourses.flatMap((course) => {
    const modeled = window.BKOptimizerModel.modelCourse(course);
    return modeled.classGroups.filter((group) => group.rawGroup && group.rawGroup.registered === true);
  });
  activeCurrentPickerCourseCode = null;
  activeCurrentPracticeWeek = null;
  renderCurrentSchedule();
}

function renderCurrentSchedule() {
  const $section = document.getElementById('currentScheduleSection');
  if (!$section) return;
  if (currentScheduleGroups.length === 0) {
    $section.hidden = true;
    return;
  }

  $section.hidden = false;
  renderCurrentScheduleDetail();
}

function renderCurrentScheduleDetail() {
  const $title = document.getElementById('currentScheduleTitle');
  const $subtitle = document.getElementById('currentScheduleSubtitle');
  const $actions = document.getElementById('currentScheduleActions');
  const $timetable = document.getElementById('currentTimetableWrap');
  const $weeks = document.getElementById('currentPracticeWeekViewer');
  const $selected = document.getElementById('currentSelectedGroups');
  if (!$actions || !$timetable || !$selected) return;

  const courseOrderMap = {};
  currentScheduleGroups.forEach((group, index) => {
    if (!(group.courseCode in courseOrderMap)) courseOrderMap[group.courseCode] = index;
  });
  const groupsList = currentScheduleGroups.map((group, index) => {
    const color = getCourseColorVar(group.courseCode, courseOrderMap[group.courseCode] ?? index);
    const isPicked = group.courseCode === activeCurrentPickerCourseCode;
    return `
      <div class="selected-group ${isPicked ? 'selected-group--active' : ''}"
           onclick="openCurrentGroupPicker('${escapeHtml(group.courseCode)}')"
           title="Nhấn để xem lựa chọn nhóm lớp khác cho ${escapeHtml(group.courseCode)}">
        <span class="selected-group__code" style="color: ${color}">${escapeHtml(group.courseCode)}</span>
        <span class="selected-group__name">${escapeHtml(group.courseName || group.courseCode)}</span>
        <span class="selected-group__group">${escapeHtml(group.groupCode)}</span>
      </div>
    `;
  }).join('');
  const hasPracticeSessions = currentScheduleGroups.some((group) =>
    (group.schedules || []).some((schedule) => isPracticeSession(group, schedule))
  );
  const isRegisteredSchedule = currentScheduleGroups.every((group) =>
    group.rawGroup && group.rawGroup.registered === true
  );
  if ($title) $title.textContent = isRegisteredSchedule
    ? 'Lịch học đang đăng ký'
    : 'Lịch tham khảo theo nhóm đã chọn';
  if ($subtitle) $subtitle.textContent = isRegisteredSchedule
    ? 'Theo dữ liệu lấy từ MyBK'
    : 'Đã đổi ít nhất một nhóm để xem thử; lựa chọn này chưa được đăng ký trên MyBK.';

  $actions.innerHTML = hasPracticeSessions ? `
    <button type="button" class="btn btn--secondary btn--small"
            onclick="toggleCurrentMainPracticeSessions()"
            title="Chỉ áp dụng cho lịch chính; lịch tuần có BT/TN vẫn hiển thị đầy đủ."
            aria-pressed="${hideCurrentPracticeSessionsInMainTimetable}">
      ${hideCurrentPracticeSessionsInMainTimetable ? 'Hiện' : 'Ẩn'} buổi BT/TN
    </button>
  ` : '';
  $timetable.innerHTML = renderTimetableGrid(currentScheduleGroups, {
    context: 'current',
    hidePracticeSessions: hideCurrentPracticeSessionsInMainTimetable,
  });
  if ($weeks) $weeks.innerHTML = renderPracticeWeekViewer(currentScheduleGroups, 'current');
  $selected.innerHTML = `
    <div class="selected-groups__head">
      <h4 class="selected-groups__title">Nhóm lớp đang đăng ký</h4>
      <span class="selected-groups__hint">Nhấn vào môn trên lịch để xem nhóm khác</span>
    </div>
    <div class="selected-groups-list">${groupsList}</div>
  `;
  renderCurrentGroupPicker();
}

function openCurrentGroupPicker(courseCode) {
  activeCurrentPickerCourseCode = activeCurrentPickerCourseCode === courseCode ? null : courseCode;
  renderCurrentScheduleDetail();
}

function closeCurrentGroupPicker() {
  activeCurrentPickerCourseCode = null;
  renderCurrentScheduleDetail();
}

function renderCurrentGroupPicker() {
  const $picker = document.getElementById('currentGroupPicker');
  if (!$picker) return;
  if (!activeCurrentPickerCourseCode) {
    $picker.hidden = true;
    $picker.innerHTML = '';
    return;
  }

  const course = allCourses.find((item) => item.code === activeCurrentPickerCourseCode);
  if (!course) {
    $picker.hidden = true;
    return;
  }
  const currentGroup = currentScheduleGroups.find((group) => group.courseCode === course.code);
  const typeFilteredGroups = filterGroupsByType(course, getGlobalTypeFilters());
  const candidates = window.BKOptimizerModel.modelCourse({ ...course, classGroups: typeFilteredGroups }).classGroups;
  const itemsHtml = candidates.length === 0
    ? '<div class="group-picker__empty">Không có nhóm lớp nào khớp bộ lọc loại nhóm lớp hiện tại.</div>'
    : candidates.map((group) => {
      const raw = group.rawGroup || {};
      const capacity = raw.capacity ? `${raw.enrolled ?? 0}/${raw.capacity}` : '';
      const schedule = formatGroupScheduleBrief(group);
      if (currentGroup && group.groupCode === currentGroup.groupCode) {
        return `
          <div class="group-picker-item group-picker-item--current">
            <div class="group-picker-item__top"><strong>${escapeHtml(group.groupCode)}</strong>
              <span class="group-picker-item__badge group-picker-item__badge--current">Đang xem</span></div>
            <div class="group-picker-item__meta">${escapeHtml(schedule)}${capacity ? ' · ' + escapeHtml(capacity) : ''}</div>
          </div>
        `;
      }
      return `
        <button type="button" class="group-picker-item group-picker-item--valid"
                onclick="selectCurrentScheduleGroup('${escapeHtml(course.code)}', '${escapeHtml(group.groupCode)}')">
          <div class="group-picker-item__top"><strong>${escapeHtml(group.groupCode)}</strong>
            <span class="group-picker-item__badge group-picker-item__badge--valid">Xem nhóm này</span></div>
          <div class="group-picker-item__meta">${escapeHtml(schedule)}${capacity ? ' · ' + escapeHtml(capacity) : ''}</div>
        </button>
      `;
    }).join('');

  $picker.hidden = false;
  $picker.innerHTML = `
    <div class="group-picker-card">
      <div class="group-picker-card__head">
        <div><h4>Xem nhóm khác: ${escapeHtml(course.code)} — ${escapeHtml(course.name)}</h4>
          <p class="group-picker-item__meta">Chọn nhóm để xem lịch của nhóm đó.</p></div>
        <button type="button" class="link-btn" onclick="closeCurrentGroupPicker()" title="Đóng">Đóng</button>
      </div>
      <div class="group-picker-list">${itemsHtml}</div>
    </div>
  `;
}

function selectCurrentScheduleGroup(courseCode, groupCode) {
  const course = allCourses.find((item) => item.code === courseCode);
  if (!course) return;
  const selected = window.BKOptimizerModel.modelCourse(course).classGroups
    .find((group) => group.groupCode === groupCode);
  if (!selected) return;
  currentScheduleGroups = currentScheduleGroups.map((group) =>
    group.courseCode === courseCode ? selected : group
  );
  activeCurrentPickerCourseCode = courseCode;
  activeCurrentPracticeWeek = null;
  renderCurrentScheduleDetail();
}

function selectResult(idx) {
  activeResultIndex = idx;
  activePickerCourseCode = null;
  activePracticeWeek = null;

  // Update tab active state
  const tabs = document.querySelectorAll('.result-tab');
  tabs.forEach((tab, i) => {
    tab.classList.toggle('result-tab--active', i === idx);
  });

  renderResultDetail(idx);
}

function updateResultTabLabel(idx) {
  const results = window._solverResults;
  if (!results || !results[idx]) return;
  const tab = document.querySelector(`.result-tab[data-result-idx="${idx}"] .result-tab__score`);
  if (tab) {
    tab.textContent = `${results[idx].totalScore.toFixed(1)}`;
  }
}

function renderResultDetail(idx) {
  const results = window._solverResults;
  if (!results || !results[idx]) return;

  const result = results[idx];
  const $header = document.getElementById('optimizeResultHeader');
  const $timetableWrap = document.getElementById('optimizeTimetableWrap');
  const $practiceWeekViewer = document.getElementById('practiceWeekViewer');
  if (!$header || !$timetableWrap) return;

  const courseOrderMap = {};
  result.groups.forEach((g, i) => {
    if (!(g.courseCode in courseOrderMap)) courseOrderMap[g.courseCode] = i;
  });

  // Danh sách nhóm lớp được chọn (bấm vào từng môn để xem/đổi nhóm lớp khác)
  const groupsList = result.groups.map((g, i) => {
    const isPicked = g.courseCode === activePickerCourseCode;
    const courseColor = getCourseColorVar(g.courseCode, courseOrderMap[g.courseCode] ?? i);
    return `
      <div class="selected-group ${isPicked ? 'selected-group--active' : ''}"
           onclick="openOptimizeGroupPicker('${escapeHtml(g.courseCode)}')"
           title="Nhấn để đổi nhóm lớp cho ${escapeHtml(g.courseCode)}">
        <span class="selected-group__code" style="color: ${courseColor}">${escapeHtml(g.courseCode)}</span>
        <span class="selected-group__name">${escapeHtml(g.courseName)}</span>
        <span class="selected-group__group">${escapeHtml(g.groupCode)}</span>
      </div>
    `;
  }).join('');

  const timetableHtml = renderTimetableGrid(result.groups, {
    hidePracticeSessions: hidePracticeSessionsInMainTimetable,
  });
  const hasPracticeSessions = result.groups.some((group) =>
    (group.schedules || []).some((schedule) => isPracticeSession(group, schedule))
  );
  const modifiedHtml = result._isModified
    ? `<span class="result-modified-badge">Đã chỉnh tay</span>
       <button type="button" class="link-btn" onclick="resetModifiedResult(${idx})" title="Khôi phục lại tổ hợp ban đầu của phương án này">Khôi phục</button>`
    : '';

  $header.innerHTML = `
    <div class="result-detail__title-wrap">
      <h3 class="result-detail__title">Phương án #${result.rank}</h3>
      <span class="result-detail__score">Điểm phù hợp <strong class="result-detail__score-val">${result.totalScore.toFixed(1)}</strong></span>
      ${modifiedHtml}
    </div>
    <div class="result-detail__actions">
      ${hasPracticeSessions ? `
      <button type="button" class="btn btn--secondary btn--small"
              onclick="toggleMainPracticeSessions()"
              title="Chỉ áp dụng cho lịch chính; lịch tuần có BT/TN vẫn hiển thị đầy đủ."
              aria-pressed="${hidePracticeSessionsInMainTimetable}">
        ${hidePracticeSessionsInMainTimetable ? 'Hiện' : 'Ẩn'} buổi BT/TN
      </button>
      ` : ''}
      ${ENABLE_GOOGLE_CALENDAR ? `
      <button type="button" class="btn btn--secondary btn--small" onclick="openGoogleCalendarModal(${idx})">
        Thêm vào Google Lịch
      </button>
      ` : ''}
    </div>
  `;

  $timetableWrap.innerHTML = timetableHtml;
  if ($practiceWeekViewer) {
    $practiceWeekViewer.innerHTML = renderPracticeWeekViewer(result.groups);
  }

  const $selectedGroups = document.getElementById('optimizeSelectedGroups');
  if ($selectedGroups) {
    $selectedGroups.innerHTML = `
      <div class="selected-groups__head">
        <h4 class="selected-groups__title">Nhóm lớp được chọn</h4>
        <span class="selected-groups__hint">Nhấn vào môn trên lịch để đổi nhóm</span>
      </div>
      <div class="selected-groups-list">
        ${groupsList}
      </div>
    `;
  }

  renderOptimizeGroupPicker(idx);
}

function openOptimizeGroupPicker(courseCode) {
  if (activePickerCourseCode === courseCode) {
    activePickerCourseCode = null;
  } else {
    activePickerCourseCode = courseCode;
  }
  renderResultDetail(activeResultIndex);
}

function closeOptimizeGroupPicker() {
  activePickerCourseCode = null;
  renderResultDetail(activeResultIndex);
}

function formatGroupScheduleBrief(group) {
  if (!group.schedules || group.schedules.length === 0) return 'Chưa có lịch';
  return group.schedules.map(s => {
    const pStr = s.periods && s.periods.length > 0
      ? `T${s.periods[0]}${s.periods.length > 1 ? '-' + s.periods[s.periods.length - 1] : ''}`
      : '—';
    const dayStr = s.dayOfWeek === 8 ? 'CN' : `T${s.dayOfWeek}`;
    const roomStr = s.room ? `${s.room}` : '';
    const csStr = s.campus ? `CS${s.campus}` : '';
    return `${dayStr} (${pStr}${roomStr ? ' • ' + roomStr : ''}${csStr ? ' ' + csStr : ''})`;
  }).join(' | ');
}

function renderOptimizeGroupPicker(idx) {
  const $picker = document.getElementById('optimizeGroupPicker');
  if (!$picker) return;

  if (!activePickerCourseCode) {
    $picker.hidden = true;
    $picker.innerHTML = '';
    return;
  }

  const results = window._solverResults;
  const result = results && results[idx];
  if (!result) {
    $picker.hidden = true;
    return;
  }

  const course = allCourses.find(c => c.code === activePickerCourseCode);
  if (!course) {
    $picker.hidden = true;
    return;
  }

  const currentSelected = result.groups.find(g => g.courseCode === activePickerCourseCode);
  const currentGroupCode = currentSelected ? currentSelected.groupCode : null;

  // Lọc các nhóm lớp theo đúng bộ lọc loại nhóm lớp người dùng đang chọn
  const typeFilteredGroups = filterGroupsByType(course, getGlobalTypeFilters());
  const modeledCourse = window.BKOptimizerModel.modelCourse({ ...course, classGroups: typeFilteredGroups });
  const otherGroups = result.groups.filter(g => g.courseCode !== activePickerCourseCode);
  const disabledSet = new Set(Array.isArray(course.disabledGroupCodes) ? course.disabledGroupCodes : []);

  const candidates = modeledCourse.classGroups.map(mg => {
    const conflicts = [];
    for (const og of otherGroups) {
      if (window.BKOptimizerModel.hasGroupConflict(mg, og)) {
        conflicts.push(`${og.courseCode} (${og.groupCode})`);
      }
    }
    return {
      modeled: mg,
      isCurrent: mg.groupCode === currentGroupCode,
      conflicts,
      isExcludedInStep2: disabledSet.has(mg.groupCode),
    };
  });

  let itemsHtml = '';
  if (candidates.length === 0) {
    itemsHtml = '<div class="group-picker__empty">Không có nhóm lớp nào khớp bộ lọc loại nhóm lớp hiện tại.</div>';
  } else {
    itemsHtml = candidates.map(c => {
      const g = c.modeled;
      const raw = g.rawGroup || {};
      const capText = raw.capacity ? `${raw.enrolled ?? 0}/${raw.capacity}` : '';
      const schedBrief = formatGroupScheduleBrief(g);
      const hasConflict = c.conflicts.length > 0;

      if (c.isCurrent) {
        return `
          <div class="group-picker-item group-picker-item--current">
            <div class="group-picker-item__top">
              <strong>${escapeHtml(g.groupCode)}</strong>
              <span class="group-picker-item__badge group-picker-item__badge--current">Đang chọn</span>
            </div>
            <div class="group-picker-item__meta">${escapeHtml(schedBrief)}${capText ? ' • ' + escapeHtml(capText) : ''}</div>
          </div>
        `;
      }

      if (!hasConflict) {
        return `
          <button type="button"
                  class="group-picker-item group-picker-item--valid"
                  onclick="applyGroupSwapInResult('${escapeHtml(course.code)}', '${escapeHtml(g.groupCode)}')">
            <div class="group-picker-item__top">
              <strong>${escapeHtml(g.groupCode)}</strong>
              <span class="group-picker-item__badge group-picker-item__badge--valid">Chọn</span>
            </div>
            <div class="group-picker-item__meta">
              ${escapeHtml(schedBrief)}${capText ? ' · ' + escapeHtml(capText) : ''}${c.isExcludedInStep2 ? ' · đã ẩn trong môn học' : ''}
            </div>
          </button>
        `;
      }

      return `
        <div class="group-picker-item group-picker-item--conflict" title="Không thể chọn vì trùng lịch hoặc thiếu thời gian chuyển cơ sở">
          <div class="group-picker-item__top">
            <strong>${escapeHtml(g.groupCode)}</strong>
            <span class="group-picker-item__badge group-picker-item__badge--conflict">Trùng lịch</span>
          </div>
          <div class="group-picker-item__meta">${escapeHtml(schedBrief)}</div>
          <div class="group-picker-item__conflict">Trùng với: ${escapeHtml(c.conflicts.join(', '))}</div>
        </div>
      `;
    }).join('');
  }

  $picker.hidden = false;
  $picker.innerHTML = `
    <div class="group-picker-card">
      <div class="group-picker-card__head">
        <div>
          <h4>Đổi nhóm: ${escapeHtml(course.code)} — ${escapeHtml(course.name)}</h4>
        </div>
        <button type="button" class="link-btn" onclick="closeOptimizeGroupPicker()" title="Đóng">Đóng</button>
      </div>
      <div class="group-picker-list">
        ${itemsHtml}
      </div>
    </div>
  `;
}

function applyGroupSwapInResult(courseCode, newGroupCode) {
  const results = window._solverResults;
  const result = results && results[activeResultIndex];
  if (!result) return;

  const course = allCourses.find(c => c.code === courseCode);
  if (!course) return;

  const modeledCourse = window.BKOptimizerModel.modelCourse(course);
  const newModeledGroup = modeledCourse.classGroups.find(g => g.groupCode === newGroupCode);
  if (!newModeledGroup) return;

  if (!result._originalGroups) {
    result._originalGroups = [...result.groups];
    result._originalScore = result.totalScore;
    result._originalBreakdown = result.breakdown;
  }

  result.groups = result.groups.map(g => (g.courseCode === courseCode ? newModeledGroup : g));
  const criteria = getActiveCriteriaMap();
  if (Object.keys(criteria).length > 0) {
    const evalRes = window.BKOptimizerModel.evaluateSchedule(result.groups, criteria);
    result.totalScore = evalRes.totalScore;
    result.breakdown = evalRes.breakdown;
  }
  result._isModified = true;

  updateResultTabLabel(activeResultIndex);
  renderResultDetail(activeResultIndex);
  StateManager.save(results);
}

function resetModifiedResult(idx) {
  const results = window._solverResults;
  const result = results && results[idx];
  if (!result || !result._originalGroups) return;

  result.groups = [...result._originalGroups];
  result.totalScore = result._originalScore;
  result.breakdown = result._originalBreakdown;
  delete result._originalGroups;
  delete result._originalScore;
  delete result._originalBreakdown;
  result._isModified = false;

  updateResultTabLabel(idx);
  renderResultDetail(idx);
  StateManager.save(results);
  showToast('Đã khôi phục phương án gốc.');
}

/**
 * Tách mảng tiết (tăng dần) thành các đoạn liên tiếp [ [2,3], [7,8] ].
 */
function splitContiguousPeriods(periods) {
  if (!Array.isArray(periods) || periods.length === 0) return [];
  const sorted = [...new Set(periods)].sort((a, b) => a - b);
  const runs = [];
  let cur = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === sorted[i - 1] + 1) {
      cur.push(sorted[i]);
    } else {
      runs.push(cur);
      cur = [sorted[i]];
    }
  }
  runs.push(cur);
  return runs;
}

/**
 * MyBK ghi buổi thực hành dưới dạng buổi 5 tiết bổ sung trong nhóm lớp;
 * một số nguồn còn có cờ BT/TN rõ ràng.
 */
function isPracticeSession(group, schedule) {
  const periods = Array.isArray(schedule.periods) ? [...new Set(schedule.periods)] : [];
  if (periods.length !== 5) return false;

  const hasPracticeFlag = Boolean(String(schedule.practiceFlag || '').trim());
  const hasAnotherWeeklySession = (group.schedules || []).length > 1;
  return hasPracticeFlag || hasAnotherWeeklySession;
}

function getPracticeWeekData(groups) {
  const coursesByWeek = new Map();

  (groups || []).forEach((group) => {
    (group.schedules || []).forEach((schedule) => {
      if (!isPracticeSession(group, schedule)) return;

      (schedule.weeks || []).forEach((week) => {
        const weekNumber = Number(week);
        if (!Number.isInteger(weekNumber) || weekNumber < 1) return;
        if (!coursesByWeek.has(weekNumber)) coursesByWeek.set(weekNumber, new Set());
        coursesByWeek.get(weekNumber).add(group.courseCode);
      });
    });
  });

  return [...coursesByWeek.entries()]
    .sort(([weekA], [weekB]) => weekA - weekB)
    .map(([week, courseCodes]) => ({
      week,
      courseCodes: [...courseCodes].sort((a, b) => a.localeCompare(b)),
    }));
}

function renderPracticeWeekViewer(groups, context = 'optimize') {
  const weeks = getPracticeWeekData(groups);
  if (weeks.length === 0) {
    if (context === 'current') activeCurrentPracticeWeek = null;
    else activePracticeWeek = null;
    return '';
  }

  let selectedWeek = context === 'current' ? activeCurrentPracticeWeek : activePracticeWeek;
  if (!weeks.some((item) => item.week === selectedWeek)) {
    selectedWeek = weeks[0].week;
    if (context === 'current') activeCurrentPracticeWeek = selectedWeek;
    else activePracticeWeek = selectedWeek;
  }
  const selectedInfo = weeks.find((item) => item.week === selectedWeek);

  const weekButtons = weeks.map((item) => {
    const isActive = item.week === selectedWeek;
    return `
      <button type="button"
              class="practice-week-tab ${isActive ? 'practice-week-tab--active' : ''}"
              onclick="${context === 'current' ? 'selectCurrentPracticeWeek' : 'selectPracticeWeek'}(${item.week})"
              aria-pressed="${isActive}">
        <span class="practice-week-tab__week">Tuần ${item.week}</span>
        <span class="practice-week-tab__courses">${item.courseCodes.map(escapeHtml).join(' · ')}</span>
      </button>
    `;
  }).join('');

  return `
    <section class="practice-week-view" aria-labelledby="practiceWeekTitle">
      <div class="practice-week-view__head">
        <div>
          <h4 class="practice-week-view__title" id="practiceWeekTitle">Tuần có thí nghiệm / bài tập</h4>
          <p class="practice-week-view__hint">Chọn một tuần để xem đầy đủ các buổi học diễn ra trong tuần đó.</p>
        </div>
      </div>
      <div class="practice-week-view__tabs" aria-label="Các tuần có buổi thực hành 5 tiết">
        ${weekButtons}
      </div>
      <div class="practice-week-view__schedule">
        <div class="practice-week-view__schedule-head">
          <h5 class="practice-week-view__schedule-title">Thời khóa biểu tuần ${selectedWeek}</h5>
          <span class="practice-week-view__courses">Có buổi 5 tiết: ${selectedInfo.courseCodes.map(escapeHtml).join(' · ')}</span>
        </div>
        <div class="practice-week-view__table timetable-wrap">
          ${renderTimetableGrid(groups, { week: selectedWeek, context })}
        </div>
      </div>
    </section>
  `;
}

function selectPracticeWeek(week) {
  const weekNumber = Number(week);
  if (!Number.isInteger(weekNumber) || weekNumber < 1) return;
  activePracticeWeek = weekNumber;
  renderResultDetail(activeResultIndex);
}

function selectCurrentPracticeWeek(week) {
  const weekNumber = Number(week);
  if (!Number.isInteger(weekNumber) || weekNumber < 1) return;
  activeCurrentPracticeWeek = weekNumber;
  renderCurrentScheduleDetail();
}

function toggleMainPracticeSessions() {
  hidePracticeSessionsInMainTimetable = !hidePracticeSessionsInMainTimetable;
  renderResultDetail(activeResultIndex);
}

function toggleCurrentMainPracticeSessions() {
  hideCurrentPracticeSessionsInMainTimetable = !hideCurrentPracticeSessionsInMainTimetable;
  renderCurrentScheduleDetail();
}

/**
 * Render lưới thời khóa biểu (Timetable Grid) từ danh sách nhóm lớp.
 * Gộp các tiết liên tiếp cùng buổi thành một khối duy nhất (rowspan).
 * Cột: Tiết + Thứ 2 → CN (7 cột). Hàng: Tiết 1 → 12/maxPeriod.
 */
function renderTimetableGrid(groups, options = {}) {
  const selectedWeek = Number.isInteger(options.week) ? options.week : null;
  const isCurrentSchedule = options.context === 'current';
  const pickerCourseCode = isCurrentSchedule ? activeCurrentPickerCourseCode : activePickerCourseCode;
  const pickerHandler = isCurrentSchedule ? 'openCurrentGroupPicker' : 'openOptimizeGroupPicker';
  let maxPeriod = 12;
  const blocks = {};   // key: "day_startPeriod" -> block object with span
  const occupied = {}; // key: "day_period" -> true
  const covered = {};  // key: "day_period" -> true (covered by earlier rowspan)

  const courseOrderMap = {};
  let nextIdx = 0;

  for (const g of groups) {
    if (!(g.courseCode in courseOrderMap)) {
      courseOrderMap[g.courseCode] = nextIdx++;
    }
    const colorVar = getCourseColorVar(g.courseCode, courseOrderMap[g.courseCode]);

    for (const s of (g.schedules || [])) {
      if (options.hidePracticeSessions && isPracticeSession(g, s)) continue;
      if (selectedWeek !== null) {
        const weeks = Array.isArray(s.weeks) ? s.weeks : [];
        if (weeks.length > 0 && !weeks.includes(selectedWeek)) continue;
      }

      const practiceLabel = selectedWeek !== null && isPracticeSession(g, s)
        ? (String(s.practiceFlag || '').trim() || 'BT/TN · 5 tiết')
        : '';
      const runs = splitContiguousPeriods(s.periods);
      for (const run of runs) {
        const startP = run[0];
        const endP = run[run.length - 1];
        if (endP > maxPeriod) maxPeriod = endP;

        // Kiểm tra tất cả tiết trong đoạn đã rảnh chưa; nếu rảnh -> gộp 1 khối duy nhất
        let allFree = true;
        for (let p = startP; p <= endP; p++) {
          if (occupied[`${s.dayOfWeek}_${p}`]) {
            allFree = false;
            break;
          }
        }

        if (allFree) {
          for (let p = startP; p <= endP; p++) {
            occupied[`${s.dayOfWeek}_${p}`] = true;
            if (p > startP) covered[`${s.dayOfWeek}_${p}`] = true;
          }
          blocks[`${s.dayOfWeek}_${startP}`] = {
            courseCode: g.courseCode,
            courseName: g.courseName || g.courseCode,
            groupCode: g.groupCode,
            room: s.room || '',
            campus: s.campus || '',
            practiceLabel,
            colorVar,
            span: endP - startP + 1,
          };
        } else {
          // Fallback hiếm gặp (tuần chẵn/lẻ trùng tiết): đặt riêng từng tiết còn trống
          for (let p = startP; p <= endP; p++) {
            const key = `${s.dayOfWeek}_${p}`;
            if (!occupied[key]) {
              occupied[key] = true;
              blocks[key] = {
                courseCode: g.courseCode,
                courseName: g.courseName || g.courseCode,
                groupCode: g.groupCode,
                room: s.room || '',
                campus: s.campus || '',
                practiceLabel,
                colorVar,
                span: 1,
              };
            }
          }
        }
      }
    }
  }

  const days = [
    { num: 2, label: 'T2' }, { num: 3, label: 'T3' }, { num: 4, label: 'T4' },
    { num: 5, label: 'T5' }, { num: 6, label: 'T6' }, { num: 7, label: 'T7' },
    { num: 8, label: 'CN' },
  ];

  let html = '<table class="timetable">';
  html += '<thead><tr><th class="timetable__period-header">Tiết</th>';
  for (const d of days) {
    html += `<th class="timetable__day-header">${d.label}</th>`;
  }
  html += '</tr></thead><tbody>';

  for (let p = 1; p <= maxPeriod; p++) {
    html += `<tr><td class="timetable__period-cell">${p}</td>`;
    for (const d of days) {
      const key = `${d.num}_${p}`;
      if (covered[key]) continue;

      const block = blocks[key];
      if (block) {
        const isPicked = block.courseCode === pickerCourseCode;
        const courseName = block.courseName || block.courseCode;
        const courseTitle = `${block.courseCode} · ${courseName} · ${block.groupCode}`;
        const roomStr = block.room ? escapeHtml(block.room) : '';
        const csStr = block.campus ? `CS${escapeHtml(block.campus)}` : '';
        const locStr = [roomStr, csStr].filter(Boolean).join(' · ');

        html += `<td class="timetable__cell timetable__cell--block" rowspan="${block.span}">
          <div class="timetable-block ${isPicked ? 'timetable-block--selected' : ''}"
               onclick="${pickerHandler}('${escapeHtml(block.courseCode)}')"
               title="${escapeHtml(courseTitle)} · Nhấn để đổi nhóm lớp"
               style="--c-color: ${block.colorVar}">
            <div class="timetable-block__heading">
              <span class="timetable-block__code">${escapeHtml(block.courseCode)}</span>
              <span class="timetable-block__name">${escapeHtml(courseName)}</span>
            </div>
            <div class="timetable-block__group">${escapeHtml(block.groupCode)}</div>
            ${block.practiceLabel ? `<div class="timetable-block__type">${escapeHtml(block.practiceLabel)}</div>` : ''}
            ${locStr ? `<div class="timetable-block__loc">${locStr}</div>` : ''}
          </div>
        </td>`;
      } else {
        html += '<td class="timetable__cell timetable__cell--empty"></td>';
      }
    }
    html += '</tr>';
  }

  html += '</tbody></table>';
  return html;
}

// ──────────────────────────────────────────────
// Clear All Courses
// ──────────────────────────────────────────────

/**
 * Xoá toàn bộ môn học đã thêm và kết quả tối ưu.
 */
function clearAllCourses() {
  if (allCourses.length === 0) return;
  if (!confirm('Bạn chắc chắn muốn xóa toàn bộ môn học đã thêm?\nCác môn học và kết quả tối ưu sẽ bị xóa.')) return;

  StateManager.clear();
  allCourses.length = 0;
  currentScheduleGroups = [];
  renderCurrentSchedule();
  activeCourseIndex = null;
  window._solverResults = null;

  $resultSection.style.display = 'none';
  renderCoursesList();
  updateHeaderStats();
  renderOptimizeEmptyState();
  showToast('Đã xóa toàn bộ môn học.');
}

// ──────────────────────────────────────────────
// Auto-restore on Page Load
// ──────────────────────────────────────────────

(function restoreStateOnLoad() {
  const saved = StateManager.load();
  if (!saved || !Array.isArray(saved.courses) || saved.courses.length === 0) {
    renderCoursesList();
    updateHeaderStats();
    renderCurrentSchedule();
    renderOptimizeEmptyState();
    return;
  }

  const { courses, criteria, filters, solverResult } = saved;

  courses.forEach(c => allCourses.push(c));
  renderCoursesList();
  updateHeaderStats();
  refreshCurrentScheduleGroups();

  // Khôi phục tiêu chí đã chọn
  if (criteria) {
    Object.entries(criteria).forEach(([id, val]) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (id === 'critMinBreakValue') {
        el.value = String(val || '1');
      } else {
        el.checked = !!val;
      }
    });

    // Đảm bảo tính đối kháng (loại trừ lẫn nhau) sau khi khôi phục cache
    CONFLICTING_CRITERIA_PAIRS.forEach(([idA, idB]) => {
      const elA = document.getElementById(idA);
      const elB = document.getElementById(idB);
      if (elA && elB && elA.checked && elB.checked) {
        elB.checked = false;
      }
    });
  }

  // Khôi phục filter nhóm lớp
  if (filters) {
    Object.entries(filters).forEach(([id, checked]) => {
      const el = document.getElementById(id);
      if (el) el.checked = checked;
    });
  }

  // Khôi phục kết quả tối ưu nếu có
  if (Array.isArray(solverResult) && solverResult.length > 0) {
    window._solverResults = solverResult;
    renderOptimizeResults({
      results: solverResult,
      stats: { totalValid: solverResult.length, totalExplored: 0, elapsedMs: 0, timedOut: false },
    });
    showToast(`Đã khôi phục ${courses.length} môn và ${solverResult.length} phương án từ phiên trước.`);
  } else {
    renderOptimizeEmptyState();
    showToast(`Đã khôi phục ${courses.length} môn học từ phiên trước.`);
  }
})();

// ──────────────────────────────────────────────
// Thêm / cập nhật môn từ nguồn bên ngoài (MyBK bridge)
// ──────────────────────────────────────────────

/**
 * Thêm môn mới hoặc cập nhật môn đã có (cùng mã) bằng dữ liệu mới nhất.
 * Với môn đã có: giữ nguyên lựa chọn lọc nhóm lớp của người dùng khi lấy lại dữ liệu.
 *
 * @param {object[]} newCourses - Course đúng mô hình của parser.js
 * @returns {{added: number, updated: number}}
 */
function upsertCourses(newCourses) {
  let added = 0;
  let updated = 0;

  for (const course of newCourses) {
    const idx = allCourses.findIndex((c) => c.code === course.code);
    if (idx === -1) {
      allCourses.push(course);
      added++;
    } else {
      const old = allCourses[idx];
      if (old.allowedGroupTypes) course.allowedGroupTypes = old.allowedGroupTypes;
      if (typeof old.useRegisteredGroupDefault === 'boolean') {
        course.useRegisteredGroupDefault = old.useRegisteredGroupDefault;
      }
      if (Array.isArray(old.disabledGroupCodes)) {
        course.disabledGroupCodes = old.disabledGroupCodes.filter((code) =>
          course.classGroups.some((g) => g.groupCode === code));
      }
      allCourses[idx] = course;
      updated++;
    }
  }

  renderCoursesList();
  updateHeaderStats();
  refreshCurrentScheduleGroups();
  if (activeCourseIndex !== null && allCourses[activeCourseIndex]) {
    renderCourseDetail(activeCourseIndex, { scroll: false });
  }
  StateManager.save();
  return { added, updated };
}

function updateMonitoredClassCounts(updates) {
  let changed = false;
  (updates || []).forEach((update) => {
    const course = allCourses.find((item) => item.code === update.courseCode);
    const group = course && course.classGroups.find((item) => item.groupCode === update.groupCode);
    if (!group || !Number.isFinite(update.enrolled) || !Number.isFinite(update.capacity)) return;
    if (group.enrolled === update.enrolled && group.capacity === update.capacity) return;
    group.enrolled = update.enrolled;
    group.capacity = update.capacity;
    changed = true;
  });

  if (!changed) return;
  renderCoursesList();
  if (activeCourseIndex !== null && allCourses[activeCourseIndex]) {
    renderCourseDetail(activeCourseIndex, { scroll: false });
  }
  StateManager.save();
}

// ──────────────────────────────────────────────
// Google Calendar Modal Controller
// ──────────────────────────────────────────────

let gcalModalResultIndex = 0;

function openGoogleCalendarModal(idx) {
  if (!ENABLE_GOOGLE_CALENDAR) return;
  const results = window._solverResults;
  const result = results && results[typeof idx === 'number' ? idx : activeResultIndex];
  if (!result || !window.BKGoogleCalendar) return;

  gcalModalResultIndex = typeof idx === 'number' ? idx : activeResultIndex;
  const $modal = document.getElementById('gcalModal');
  const $sub = document.getElementById('gcalModalSub');
  const $calName = document.getElementById('gcalCalendarName');
  const $startDate = document.getElementById('gcalStartDate');
  const $clientInput = document.getElementById('gcalClientIdInput');
  const $clientWrap = document.getElementById('gcalClientIdWrap');
  const $status = document.getElementById('gcalStatus');

  if (!$modal) return;

  const clientId = window.BKGoogleCalendar.getClientId();
  if ($sub) $sub.textContent = `Phương án #${result.rank} • ${result.groups.length} môn học`;
  if ($calName) $calName.value = window.BKGoogleCalendar.getSavedCalendarName();
  if ($startDate) $startDate.value = window.BKGoogleCalendar.getSavedStartDate();
  if ($clientInput) $clientInput.value = clientId;
  if ($clientWrap) $clientWrap.hidden = !!clientId;
  if ($status) {
    $status.hidden = true;
    $status.textContent = '';
    $status.className = 'gcal-status';
  }

  $modal.hidden = false;
}

function closeGoogleCalendarModal() {
  const $modal = document.getElementById('gcalModal');
  if ($modal) $modal.hidden = true;
}

(function initGoogleCalendarModal() {
  const $modal = document.getElementById('gcalModal');
  if (!$modal) return;

  const $backdrop = document.getElementById('gcalBackdrop');
  const $btnClose = document.getElementById('btnGcalClose');
  const $btnToggleClient = document.getElementById('btnGcalToggleClient');
  const $clientWrap = document.getElementById('gcalClientIdWrap');
  const $clientInput = document.getElementById('gcalClientIdInput');
  const $calName = document.getElementById('gcalCalendarName');
  const $startDate = document.getElementById('gcalStartDate');
  const $reminder = document.getElementById('gcalReminder');
  const $status = document.getElementById('gcalStatus');
  const $btnSync = document.getElementById('btnGcalSync');
  const $btnIcs = document.getElementById('btnGcalDownloadIcs');

  const setGcalStatus = (html, kind) => {
    if (!$status) return;
    $status.hidden = false;
    $status.className = 'gcal-status' + (kind ? ` gcal-status--${kind}` : '');
    $status.innerHTML = html;
  };

  if ($backdrop) $backdrop.addEventListener('click', closeGoogleCalendarModal);
  if ($btnClose) $btnClose.addEventListener('click', closeGoogleCalendarModal);
  if ($btnToggleClient && $clientWrap) {
    $btnToggleClient.addEventListener('click', () => {
      $clientWrap.hidden = !$clientWrap.hidden;
    });
  }

  if ($btnSync) {
    $btnSync.addEventListener('click', async () => {
      const results = window._solverResults;
      const result = results && results[gcalModalResultIndex];
      if (!result || !window.BKGoogleCalendar) return;

      const calendarName = $calName ? $calName.value.trim() : 'HK262';
      const startDate = $startDate ? $startDate.value : '';
      const useReminder = $reminder ? $reminder.checked : true;
      const typedClientId = $clientInput ? $clientInput.value.trim() : '';

      if (typedClientId) {
        window.BKGoogleCalendar.setClientId(typedClientId);
      }
      window.BKGoogleCalendar.saveCalendarName(calendarName);
      window.BKGoogleCalendar.saveStartDate(startDate);

      $btnSync.disabled = true;
      setGcalStatus('⏳ Đang mở cửa sổ đăng nhập Google...', 'busy');

      try {
        const res = await window.BKGoogleCalendar.syncToGoogleCalendar(
          result.groups,
          { calendarName, startDate, useReminder, clientId: typedClientId || window.BKGoogleCalendar.getClientId() },
          (done, total) => setGcalStatus(`⏳ Đang thêm ${done}/${total} buổi học vào bộ lịch ${escapeHtml(calendarName || 'HK262')}...`, 'busy')
        );
        setGcalStatus(
          `✅ Đã thêm thành công <strong>${res.created}</strong> chuỗi buổi học vào bộ lịch <strong>${escapeHtml(res.calendarName)}</strong>! ` +
          `<a href="https://calendar.google.com" target="_blank" rel="noopener">Mở Google Calendar ↗</a>`,
          'ok'
        );
        showToast(`✅ Đã thêm ${res.created} buổi học vào bộ lịch ${res.calendarName}!`);
      } catch (err) {
        if (err && err.code === 'MISSING_CLIENT_ID') {
          if ($clientWrap) $clientWrap.hidden = false;
          if ($clientInput) $clientInput.focus();
          setGcalStatus(
            '⚠️ Chưa có Google OAuth Client ID. Hãy dán Client ID ở mục <strong>🔑 Google OAuth Client ID</strong> phía trên để đăng nhập Google, hoặc dùng nút <strong>Tải file .ics</strong> bên cạnh.',
            'err'
          );
        } else {
          setGcalStatus(`❌ ${escapeHtml(err.message || String(err))}`, 'err');
        }
      } finally {
        $btnSync.disabled = false;
      }
    });
  }

  if ($btnIcs) {
    $btnIcs.addEventListener('click', () => {
      const results = window._solverResults;
      const result = results && results[gcalModalResultIndex];
      if (!result || !window.BKGoogleCalendar) return;

      const calendarName = $calName ? $calName.value.trim() : 'HK262';
      const startDate = $startDate ? $startDate.value : '';
      const useReminder = $reminder ? $reminder.checked : true;
      window.BKGoogleCalendar.saveCalendarName(calendarName);
      window.BKGoogleCalendar.saveStartDate(startDate);

      try {
        const res = window.BKGoogleCalendar.downloadIcs(result.groups, { calendarName, startDate, useReminder });
        setGcalStatus(
          `✅ Đã tải file <code>${escapeHtml(res.fileName)}</code> (${res.count} buổi học). Bạn có thể mở file hoặc nhập vào Google Calendar → Cài đặt → Nhập & xuất.`,
          'ok'
        );
        showToast(`✅ Đã tải file ${res.fileName} (${res.count} buổi học)!`);
      } catch (err) {
        setGcalStatus(`❌ ${escapeHtml(err.message || String(err))}`, 'err');
      }
    });
  }
})();

// ──────────────────────────────────────────────
// Manual Copy Guide Modal Controller
// ──────────────────────────────────────────────

function openManualGuideModal() {
  const $modal = document.getElementById('manualGuideModal');
  if ($modal) $modal.hidden = false;
}

function closeManualGuideModal() {
  const $modal = document.getElementById('manualGuideModal');
  if ($modal) $modal.hidden = true;
}

(function initManualGuideModal() {
  const $btnOpen = document.getElementById('btnManualGuide');
  const $modal = document.getElementById('manualGuideModal');
  const $backdrop = document.getElementById('manualGuideBackdrop');
  const $btnClose = document.getElementById('btnManualGuideClose');

  if ($btnOpen) $btnOpen.addEventListener('click', openManualGuideModal);
  if ($backdrop) $backdrop.addEventListener('click', closeManualGuideModal);
  if ($btnClose) $btnClose.addEventListener('click', closeManualGuideModal);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $modal && !$modal.hidden) {
      closeManualGuideModal();
    }
  });
})();

// Make functions available globally for inline onclick handlers
window.selectCourse = selectCourse;
window.removeCourse = removeCourse;
window.toggleGroup = toggleGroup;
window.toggleCapacityWatch = toggleCapacityWatch;
window.selectResult = selectResult;
window.clearAllCourses = clearAllCourses;
window.upsertCourses = upsertCourses;
window.updateMonitoredClassCounts = updateMonitoredClassCounts;
window.openOptimizeGroupPicker = openOptimizeGroupPicker;
window.closeOptimizeGroupPicker = closeOptimizeGroupPicker;
window.applyGroupSwapInResult = applyGroupSwapInResult;
window.openCurrentGroupPicker = openCurrentGroupPicker;
window.closeCurrentGroupPicker = closeCurrentGroupPicker;
window.selectCurrentScheduleGroup = selectCurrentScheduleGroup;
window.resetModifiedResult = resetModifiedResult;
window.openGoogleCalendarModal = openGoogleCalendarModal;
window.closeGoogleCalendarModal = closeGoogleCalendarModal;
window.toggleMainPracticeSessions = toggleMainPracticeSessions;
window.toggleCurrentMainPracticeSessions = toggleCurrentMainPracticeSessions;
window.selectCurrentPracticeWeek = selectCurrentPracticeWeek;
