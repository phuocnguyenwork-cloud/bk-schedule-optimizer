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
    const $actions = $('mybkActions');
    const $help = $('mybkHelp');
    const $btnReg = $('btnMybkRegistered');
    const $btnExtra = $('btnMybkExtra');
    const $extra = $('mybkExtra');
    const $file = $('mybkFile');
    let bridge = null;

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
      requestTimeoutMs: 5000,
      onDisconnect: () => {
        bridge = null; $actions.hidden = true; $help.hidden = false;
        setStatus('Tab MyBK đã đóng. Hãy reset trang MyBK và bấm lại bookmarklet.', 'err');
      },
    }).then((b) => {
      bridge = b;
      $actions.hidden = false;
      setBusy(false);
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

  const api = { convertCourses, dayToNumber, weeksToRaw };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.MyBKImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
