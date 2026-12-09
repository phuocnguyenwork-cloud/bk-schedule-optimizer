/**
 * Nhập lịch học trực tiếp từ MyBK (qua bookmarklet "MyBK Bridge").
 *
 * File gồm 2 phần:
 *   1. convertCourses(): đổi dữ liệu của bridge sang đúng mô hình Course/ClassGroup/Schedule
 *      mà parser.js tạo ra (nên optimizer_model.js và app.js dùng được ngay, không cần sửa).
 *   2. initMyBKPanel(): nối các nút trên giao diện với MyBKBridge (mybk-client.js).
 *
 * Dữ liệu đến từ trang khác nên mã môn / mã nhóm được kiểm tra lại bằng đúng regex của parser
 * (mã nhóm được app.js đưa vào thuộc tính onclick, nên không được chứa ký tự lạ).
 */
(function (global) {
  'use strict';

  const RE_COURSE_CODE = /^[A-Z]{2}\d{3,5}[A-Z]?$/;
  const RE_GROUP_CODE = /^[A-Za-z]+\d+(?:_[A-Za-z]*\d+)?$/;
  const CAPACITY_WATCH_KEY = 'BK_MyBK_CAPACITY_WATCHES';
  const CAPACITY_POLL_INTERVAL_MS = 60 * 1000;

  let watchedGroups = loadCapacityWatches();
  let bridge = null;
  let monitorTimer = null;
  let monitorBusy = false;
  let monitorStatusNode = null;

  function loadCapacityWatches() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(CAPACITY_WATCH_KEY);
      const saved = JSON.parse(raw || '[]');
      if (!Array.isArray(saved)) return [];
      return saved.filter((watch) => watch && RE_COURSE_CODE.test(String(watch.courseCode || '').toUpperCase())
        && RE_GROUP_CODE.test(String(watch.groupCode || '')))
        .map((watch) => ({
          courseCode: String(watch.courseCode).toUpperCase(),
          groupCode: String(watch.groupCode),
          courseName: String(watch.courseName || watch.courseCode).slice(0, 120),
          enrolled: Number.isFinite(Number(watch.enrolled)) ? Number(watch.enrolled) : null,
          capacity: Number.isFinite(Number(watch.capacity)) ? Number(watch.capacity) : null,
        }));
    } catch (e) {
      return [];
    }
  }

  function saveCapacityWatches() {
    try {
      if (global.localStorage) global.localStorage.setItem(CAPACITY_WATCH_KEY, JSON.stringify(watchedGroups));
    } catch (e) {
      console.warn('[MyBKImport] Không thể lưu danh sách theo dõi:', e.message);
    }
  }

  function isCapacityWatched(courseCode, groupCode) {
    const code = String(courseCode || '').toUpperCase();
    return watchedGroups.some((watch) => watch.courseCode === code && watch.groupCode === String(groupCode || ''));
  }

  function getCapacityWatches() {
    return watchedGroups.map((watch) => ({ ...watch }));
  }

  function updateCapacityMonitorStatus(message) {
    if (!monitorStatusNode) return;
    if (watchedGroups.length === 0) {
      monitorStatusNode.hidden = true;
      monitorStatusNode.textContent = '';
      return;
    }

    monitorStatusNode.hidden = false;
    if (message) {
      monitorStatusNode.textContent = message;
    } else if (!bridge) {
      monitorStatusNode.textContent = `${watchedGroups.length} lớp đã lưu. Mở BK Schedule bằng bookmarklet trên MyBK để bắt đầu theo dõi.`;
    } else {
      monitorStatusNode.textContent = `Đang theo dõi ${watchedGroups.length} lớp; kiểm tra MyBK mỗi phút.`;
    }
  }

  function notifyCapacityAvailable(watch, group) {
    const title = `Có chỗ trống: ${watch.courseCode} · ${watch.groupCode}`;
    const body = `${watch.courseName} — sĩ số ${group.enrolled}/${group.capacity}.`;
    let sent = false;

    if (global.Notification && global.Notification.permission === 'granted') {
      try {
        const notification = new global.Notification(title, {
          body,
          tag: `bk-slot-${watch.courseCode}-${watch.groupCode}`,
        });
        notification.onclick = function () {
          try { global.focus(); } catch (e) {}
          notification.close();
        };
        sent = true;
      } catch (e) {
        console.warn('[MyBKImport] Không thể hiện notification:', e.message);
      }
    }

    if (!sent && typeof global.showToast === 'function') {
      global.showToast(`${title}. ${body}`, false);
    }
  }

  async function checkCapacityWatches() {
    if (!bridge || monitorBusy || watchedGroups.length === 0) return;
    const currentBridge = bridge;
    const watches = watchedGroups.map((watch) => ({ ...watch }));
    const courseCodes = [...new Set(watches.map((watch) => watch.courseCode))];

    monitorBusy = true;
    updateCapacityMonitorStatus(`Đang kiểm tra ${watches.length} lớp được chọn...`);
    try {
      const results = await currentBridge.courses(courseCodes);
      const resultByCode = new Map(results.map((result) => [String(result.code).toUpperCase(), result]));
      const updates = [];
      const opened = [];
      const errors = [];

      watches.forEach((watch) => {
        if (!isCapacityWatched(watch.courseCode, watch.groupCode)) return;
        const result = resultByCode.get(watch.courseCode);
        if (!result || result.error || !result.course) {
          errors.push(`${watch.courseCode}: ${(result && result.error) || 'không nhận được dữ liệu'}`);
          return;
        }

        const group = (result.course.groups || []).find((item) => item.group === watch.groupCode);
        if (!group || typeof group.enrolled !== 'number' || typeof group.capacity !== 'number') {
          errors.push(`${watch.courseCode} ${watch.groupCode}: chưa đọc được sĩ số`);
          return;
        }

        const update = {
          courseCode: watch.courseCode,
          groupCode: watch.groupCode,
          enrolled: group.enrolled,
          capacity: group.capacity,
        };
        updates.push(update);
        if (group.capacity > 0 && group.enrolled < group.capacity) opened.push({ watch, group, update });
      });

      if (opened.length) {
        const openedKeys = new Set(opened.map(({ watch }) => `${watch.courseCode}:${watch.groupCode}`));
        watchedGroups = watchedGroups.filter((watch) => !openedKeys.has(`${watch.courseCode}:${watch.groupCode}`));
        saveCapacityWatches();
        opened.forEach(({ watch, group }) => notifyCapacityAvailable(watch, group));
      }

      if (updates.length && typeof global.updateMonitoredClassCounts === 'function') {
        global.updateMonitoredClassCounts(updates);
      }

      if (opened.length) {
        updateCapacityMonitorStatus(`Đã có chỗ ở ${opened.length} lớp; các lớp đó đã được gỡ khỏi danh sách theo dõi.`);
        if (watchedGroups.length === 0) stopCapacityMonitor();
      } else if (errors.length) {
        updateCapacityMonitorStatus(`Chưa kiểm tra được một số lớp: ${errors.slice(0, 2).join(' · ')}. Sẽ thử lại ở lượt sau.`);
      } else {
        updateCapacityMonitorStatus();
      }
    } catch (e) {
      updateCapacityMonitorStatus(`Chưa kiểm tra được sĩ số: ${e.message}. Sẽ thử lại ở lượt sau.`);
    } finally {
      monitorBusy = false;
    }
  }

  function stopCapacityMonitor() {
    if (monitorTimer) {
      global.clearInterval(monitorTimer);
      monitorTimer = null;
    }
  }

  function updateCapacityMonitorLoop() {
    if (!bridge || watchedGroups.length === 0) {
      stopCapacityMonitor();
      updateCapacityMonitorStatus();
      return;
    }
    if (!monitorTimer) {
      checkCapacityWatches();
      monitorTimer = global.setInterval(checkCapacityWatches, CAPACITY_POLL_INTERVAL_MS);
    }
    updateCapacityMonitorStatus();
  }

  function toggleCapacityWatch(watch) {
    const courseCode = String(watch.courseCode || '').toUpperCase();
    const groupCode = String(watch.groupCode || '');
    const existingIndex = watchedGroups.findIndex((item) => item.courseCode === courseCode && item.groupCode === groupCode);
    if (existingIndex >= 0) {
      watchedGroups.splice(existingIndex, 1);
      saveCapacityWatches();
      updateCapacityMonitorLoop();
      return false;
    }

    const enrolled = Number(watch.enrolled);
    const capacity = Number(watch.capacity);
    if (!RE_COURSE_CODE.test(courseCode) || !RE_GROUP_CODE.test(groupCode)
      || !Number.isFinite(enrolled) || !Number.isFinite(capacity) || capacity <= 0 || enrolled < capacity) return false;

    watchedGroups.push({
      courseCode,
      groupCode,
      courseName: String(watch.courseName || courseCode).slice(0, 120),
      enrolled,
      capacity,
    });
    saveCapacityWatches();
    updateCapacityMonitorLoop();
    return true;
  }

  // ──────────────────────────────────────────────
  // 1. Chuyển đổi dữ liệu
  // ──────────────────────────────────────────────

  /** 'Thứ 3' đã được bridge đổi thành 3; 'Chưa biết' (chưa xếp lịch) → null. */
  function dayToNumber(day) {
    if (typeof day === 'number' && day >= 2 && day <= 8) return day;
    if (typeof day === 'string' && /chủ\s*nhật|^cn$/i.test(day.trim())) return 8;
    return null;
  }

  /** [1,2,3,6] → '123--6' (vị trí = số tuần, ký tự = hàng đơn vị), giống chuỗi tuần của MyBK. */
  function weeksToRaw(weeks) {
    const max = Math.max(0, ...weeks);
    let raw = '';
    for (let w = 1; w <= max; w++) raw += weeks.includes(w) ? String(w % 10) : '-';
    return raw;
  }

  function convertSchedule(s) {
    const dayOfWeek = dayToNumber(s.day);
    if (dayOfWeek === null || s.periods.length === 0 || s.weeks.length === 0) return null;
    return {
      dayOfWeek,
      dayLabel: `Thứ ${dayOfWeek}`,
      periods: [...s.periods].sort((a, b) => a - b),
      room: s.room,
      campus: s.campus,
      practiceFlag: s.lab_or_exercise,
      weeks: [...s.weeks].sort((a, b) => a - b),
      rawWeeks: weeksToRaw(s.weeks),
    };
  }

  function convertGroup(courseCode, g, warnings) {
    if (!RE_GROUP_CODE.test(g.group)) {
      warnings.push(`${courseCode}: bỏ qua nhóm có mã lạ "${g.group.slice(0, 30)}".`);
      return null;
    }
    const schedules = g.sessions.map(convertSchedule).filter(Boolean);
    if (schedules.length === 0) {
      warnings.push(`${courseCode} nhóm ${g.group}: chưa có lịch học trên MyBK (thứ/tiết chưa được xếp) nên không đưa vào xếp lịch.`);
      return null;
    }
    const parts = g.group.split('_');
    return {
      groupCode: g.group,
      enrolled: g.enrolled ?? 0,
      capacity: g.capacity ?? 0,
      language: g.lang,
      theoryGroup: g.lecture_group || parts[0] || '',
      theoryInstructor: g.lecturer,
      practiceGroup: g.exercise_group || parts[1] || '',
      practiceInstructor: g.exercise_lecturer || '',
      theoryCapacity: g.lecture_capacity ?? 0,
      registered: g.registered === true, // thông tin thêm: nhóm đang đăng ký trên MyBK
      schedules,
    };
  }

  /**
   * @param {Array} bridgeCourses  kết quả của bridge.all() / bridge.courses()
   * @returns {{courses: object[], warnings: string[]}}
   */
  function convertCourses(bridgeCourses) {
    const warnings = [];
    const courses = [];
    (bridgeCourses || []).forEach((bc) => {
      const code = String(bc.code || '').toUpperCase();
      if (!RE_COURSE_CODE.test(code)) {
        warnings.push(`Bỏ qua môn có mã lạ "${String(bc.code).slice(0, 20)}".`);
        return;
      }
      if (bc.error) warnings.push(`${code}: ${bc.error}`);
      const groups = bc.groups.map((g) => convertGroup(code, g, warnings)).filter(Boolean);
      if (groups.length === 0) {
        warnings.push(`${code}: không có nhóm lớp nào dùng được nên chưa thêm môn này.`);
        return;
      }
      courses.push({
        stt: courses.length + 1,
        code,
        name: bc.name || code,
        credits: parseFloat(bc.credits) || 0, // bridge trả chuỗi "3.0"; app.js cộng tín chỉ nên phải là số
        type: '',
        classGroups: groups,
      });
    });
    return { courses, warnings };
  }

  // ──────────────────────────────────────────────
  // 2. Panel kết nối trên giao diện
  // ──────────────────────────────────────────────

  function initMyBKPanel() {
    const $ = (id) => document.getElementById(id);
    const panel = $('mybkPanel');
    if (!panel || !global.MyBKBridge) return;

    const $status = $('mybkStatus');
    monitorStatusNode = $('mybkMonitorStatus');
    const $actions = $('mybkActions');
    const $help = $('mybkHelp');
    const $btnReg = $('btnMybkRegistered');
    const $btnExtra = $('btnMybkExtra');
    const $extra = $('mybkExtra');
    const $file = $('mybkFile');
    updateCapacityMonitorStatus();

    const toast = (m, isErr) => (typeof showToast === 'function' ? showToast(m, isErr) : console.log(m));

    function setStatus(text, kind) {
      $status.textContent = text;
      $status.className = 'mybk-status' + (kind ? ' mybk-status--' + kind : '');
    }
    function setBusy(busy) {
      [$btnReg, $btnExtra].forEach((b) => { b.disabled = busy || !bridge; });
    }
    function showWarnings(list) {
      const box = $('warnings'), ul = $('warningsList');
      if (!box || !ul) return;
      ul.textContent = '';
      list.forEach((w) => { const li = document.createElement('li'); li.textContent = w; ul.appendChild(li); });
      box.style.display = list.length ? 'block' : 'none';
    }

    function finishImport(rawCourses) {
      const { courses, warnings } = convertCourses(rawCourses);
      showWarnings(warnings);
      if (courses.length === 0) { toast('Không có môn nào để thêm. Xem cảnh báo bên dưới.', true); return; }
      const r = global.upsertCourses(courses);
      const groups = courses.reduce((s, c) => s + c.classGroups.length, 0);
      toast(`✅ MyBK: thêm ${r.added}, cập nhật ${r.updated} môn (${groups} nhóm lớp)`);
    }

    async function run(task) {
      setBusy(true);
      try {
        await task();
        setStatus('Đã kết nối với MyBK', 'ok');
      } catch (e) {
        if (e && (e.code === 'REQUEST_TIMEOUT' || e.code === 'DISCONNECTED')) {
          setStatus(e.message, 'err');
          $help.hidden = false;
          toast(e.message, true);
        } else {
          setStatus('Lỗi: ' + e.message, 'err');
          toast('Lỗi MyBK: ' + e.message, true);
        }
      } finally {
        setBusy(false);
      }
    }

    $btnReg.addEventListener('click', () => run(async () => {
      setStatus('Đang lấy các môn đã đăng ký...', 'busy');
      finishImport(await bridge.all((r) => setStatus('Đã nhận ' + r.code + '...', 'busy')));
    }));

    $btnExtra.addEventListener('click', () => {
      const codes = $extra.value.split(/[\s,;]+/).filter(Boolean);
      if (codes.length === 0) { toast('Hãy nhập ít nhất 1 mã môn.', true); return; }
      run(async () => {
        setStatus('Đang lấy ' + codes.length + ' môn...', 'busy');
        const res = await bridge.courses(codes, (r) => setStatus('Đã nhận ' + r.code + '...', 'busy'));
        finishImport(res.map((r) => r.course || { code: r.code, name: '', credits: '', groups: [], error: r.error }));
        $extra.value = '';
      });
    });

    // Phương án dự phòng: file JSON do nút "Tải file JSON" của bookmarklet tạo ra
    $file.addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try { finishImport(global.MyBKBridge.parseFile(await f.text())); }
      catch (err) { toast('File không hợp lệ: ' + err.message, true); }
      e.target.value = '';
    });

    // Kết nối: chỉ có khi tool được mở từ bookmarklet (window.opener = tab MyBK)
    if (!window.opener) {
      setStatus('Chưa kết nối', '');
      $help.hidden = false;
      return;
    }
    setStatus('Đang kết nối với tab MyBK...', 'busy');
    global.MyBKBridge.connect({
      requestTimeoutMs: 0,
      onDisconnect: () => {
        bridge = null;
        stopCapacityMonitor();
        updateCapacityMonitorStatus();
        $actions.hidden = true; $help.hidden = false;
        setStatus('Tab MyBK đã đóng. Hãy reset trang MyBK và bấm lại bookmarklet.', 'err');
      },
    }).then((b) => {
      bridge = b;
      $actions.hidden = false;
      setBusy(false);
      updateCapacityMonitorLoop();
      setStatus(b.hasDot ? 'Đã kết nối với MyBK' : 'Đã kết nối, nhưng tab MyBK chưa mở trang Hiệu chỉnh môn học (môn đã đăng ký vẫn lấy được, tìm môn khác có thể thất bại)', b.hasDot ? 'ok' : 'warn');
    }).catch((e) => {
      setStatus('Không kết nối được tab MyBK (' + e.message + '). Hãy bấm lại nút trên trang MyBK.', 'err');
      $help.hidden = false;
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initMyBKPanel);
    else initMyBKPanel();
  }

  const api = {
    convertCourses,
    dayToNumber,
    weeksToRaw,
    getCapacityWatches,
    isCapacityWatched,
    toggleCapacityWatch,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.MyBKImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
