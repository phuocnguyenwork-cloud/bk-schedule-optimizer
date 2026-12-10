/**
 * Google Calendar Integration & ICS Export for BK Schedule Optimizer
 * Uses Google Identity Services (OAuth2 token client) + Google Calendar API v3,
 * plus a local .ics file export fallback.
 */
(function (global) {
  'use strict';

  const CLIENT_ID_KEY = 'BK_GCAL_CLIENT_ID';
  const START_DATE_KEY = 'BK_GCAL_START_DATE_HK262';
  const CALENDAR_NAME_KEY = 'BK_GCAL_NAME_HK262';
  const DEFAULT_START_DATE = '2027-01-11';
  const DEFAULT_CALENDAR_NAME = 'HK262';
  const DEFAULT_GOOGLE_CLIENT_ID = '137986997878-4oaqojac081m2ut87eel579mu4bboak0.apps.googleusercontent.com';
  const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar';
  const TIMEZONE = 'Asia/Ho_Chi_Minh';

  // Khung giờ chuẩn theo tiết học tại HCMUT (Tiết 1 bắt đầu 06:00)
  const PERIOD_TIMES = {
    1: ['06:00', '06:50'],
    2: ['07:00', '07:50'],
    3: ['08:00', '08:50'],
    4: ['09:00', '09:50'],
    5: ['10:00', '10:50'],
    6: ['11:00', '11:50'],
    7: ['12:00', '12:50'],
    8: ['13:00', '13:50'],
    9: ['14:00', '14:50'],
    10: ['15:00', '15:50'],
    11: ['16:00', '16:50'],
    12: ['17:00', '17:50'],
    13: ['18:00', '18:50'],
    14: ['18:50', '19:40'],
    15: ['19:40', '20:30'],
    16: ['20:30', '21:20'],
    17: ['21:20', '22:10'],
  };

  function getClientId() {
    try {
      return (localStorage.getItem(CLIENT_ID_KEY) || DEFAULT_GOOGLE_CLIENT_ID || '').trim();
    } catch (e) {
      return DEFAULT_GOOGLE_CLIENT_ID;
    }
  }

  function setClientId(id) {
    try {
      const clean = (id || '').trim();
      if (clean) localStorage.setItem(CLIENT_ID_KEY, clean);
      else localStorage.removeItem(CLIENT_ID_KEY);
    } catch (e) {
      // ignore storage errors
    }
  }

  function getSavedStartDate() {
    try {
      return localStorage.getItem(START_DATE_KEY) || DEFAULT_START_DATE;
    } catch (e) {
      return DEFAULT_START_DATE;
    }
  }

  function saveStartDate(dateStr) {
    try {
      if (dateStr) localStorage.setItem(START_DATE_KEY, dateStr);
    } catch (e) {
      // ignore
    }
  }

  function getSavedCalendarName() {
    try {
      return (localStorage.getItem(CALENDAR_NAME_KEY) || DEFAULT_CALENDAR_NAME).trim() || DEFAULT_CALENDAR_NAME;
    } catch (e) {
      return DEFAULT_CALENDAR_NAME;
    }
  }

  function saveCalendarName(name) {
    try {
      const clean = (name || '').trim();
      if (clean) localStorage.setItem(CALENDAR_NAME_KEY, clean);
      else localStorage.removeItem(CALENDAR_NAME_KEY);
    } catch (e) {
      // ignore
    }
  }

  /** Trả về Thứ 2 mặc định cho học kỳ (11/1/2027) ở dạng YYYY-MM-DD */
  function getDefaultMondayStr() {
    return DEFAULT_START_DATE;
  }

  function parseYMD(ymd) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function formatDateYMD(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatDateCompact(d) {
    return formatDateYMD(d).replace(/-/g, '');
  }

  function addDays(baseDate, days) {
    return new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + days);
  }

  /** Gom danh sách tiết thành các block liên tiếp: [2,3,4, 7,8] → [{start:2,end:4},{start:7,end:8}] */
  function splitPeriodBlocks(periods) {
    const sorted = [...new Set((periods || []).map(Number))].filter((p) => PERIOD_TIMES[p]).sort((a, b) => a - b);
    if (sorted.length === 0) return [];
    const blocks = [];
    let start = sorted[0];
    let end = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] === end + 1) {
        end = sorted[i];
      } else {
        blocks.push({ start, end });
        start = sorted[i];
        end = sorted[i];
      }
    }
    blocks.push({ start, end });
    return blocks;
  }

  /**
   * Tạo danh sách sự kiện chuẩn hóa từ các nhóm lớp đã chọn.
   * @param {object[]} groups
   * @param {{ startDate: string, useReminder?: boolean }} options
   */
  function buildEvents(groups, options) {
    const week1Monday = parseYMD(options && options.startDate);
    if (!week1Monday) {
      throw new Error('Ngày bắt đầu Tuần 1 không hợp lệ.');
    }
    const useReminder = options && options.useReminder !== false;
    const events = [];

    for (const g of groups || []) {
      for (const s of g.schedules || []) {
        if (!s.dayOfWeek || s.dayOfWeek < 2 || s.dayOfWeek > 8) continue;
        const blocks = splitPeriodBlocks(s.periods);
        if (blocks.length === 0) continue;

        const weeks = [...new Set((s.weeks || []).map(Number))].filter((w) => w >= 1).sort((a, b) => a - b);
        const effectiveWeeks = weeks.length > 0 ? weeks : [1];
        const minWeek = effectiveWeeks[0];
        const maxWeek = effectiveWeeks[effectiveWeeks.length - 1];
        const dayOffset = s.dayOfWeek - 2; // T2=0 .. CN=6

        const firstDate = addDays(week1Monday, (minWeek - 1) * 7 + dayOffset);
        const lastDate = addDays(week1Monday, (maxWeek - 1) * 7 + dayOffset);
        const firstYMD = formatDateYMD(firstDate);

        // Nếu nhiều tuần, tạo RRULE hàng tuần + EXDATE cho các tuần nghỉ ở giữa
        const weekSet = new Set(effectiveWeeks);
        const exdates = [];
        if (maxWeek > minWeek) {
          for (let w = minWeek; w <= maxWeek; w++) {
            if (!weekSet.has(w)) {
              exdates.push(addDays(week1Monday, (w - 1) * 7 + dayOffset));
            }
          }
        }

        for (const blk of blocks) {
          const startHHMM = PERIOD_TIMES[blk.start][0];
          const endHHMM = PERIOD_TIMES[blk.end][1];
          const startCompactTime = startHHMM.replace(':', '') + '00';
          const endCompactTime = endHHMM.replace(':', '') + '00';

          const recurrence = [];
          if (maxWeek > minWeek) {
            // 23:59:59+07:00 = 16:59:59Z cùng ngày
            recurrence.push(`RRULE:FREQ=WEEKLY;UNTIL=${formatDateCompact(lastDate)}T165959Z`);
            if (exdates.length > 0) {
              const exVals = exdates.map((d) => `${formatDateCompact(d)}T${startCompactTime}`).join(',');
              recurrence.push(`EXDATE;TZID=${TIMEZONE}:${exVals}`);
            }
          }

          const location = `${s.room ? s.room + ' - ' : ''}${s.campus ? 'CS' + s.campus : ''}`.trim();
          const summary = `${g.courseCode} (${g.groupCode}) — ${g.courseName}`;
          const description = [
            `Môn học: ${g.courseCode} — ${g.courseName}`,
            `Nhóm lớp: ${g.groupCode}`,
            `Phòng: ${s.room || '—'} (CS${s.campus || '—'})`,
            `Tiết: ${blk.start}–${blk.end} (${startHHMM}–${endHHMM})`,
            `Tuần học: ${effectiveWeeks.join(', ')}`,
            '',
            'Được tạo từ BK Schedule Optimizer',
          ].join('\n');

          events.push({
            summary,
            location,
            description,
            firstYMD,
            firstCompact: formatDateCompact(firstDate),
            startHHMM,
            endHHMM,
            startCompactTime,
            endCompactTime,
            recurrence,
            useReminder,
          });
        }
      }
    }

    return events;
  }

  /** Origin hiện tại, dùng để hướng dẫn cấu hình "Authorized JavaScript origins". */
  function currentOrigin() {
    return (global.location && global.location.origin) || '(không xác định)';
  }

  function makeError(message, code, extra) {
    const error = new Error(message);
    if (code) error.code = code;
    if (extra) Object.assign(error, extra);
    return error;
  }

  /** Xin OAuth access token bằng popup Google Sign-In */
  function requestAccessToken(clientId, scope) {
    const wantedScope = scope || CALENDAR_SCOPE;
    return new Promise((resolve, reject) => {
      if (global.location && global.location.protocol === 'file:') {
        reject(makeError('Không thể đăng nhập Google khi mở trang trực tiếp từ file (file://). Hãy mở trang qua địa chỉ https:// (bản đã deploy) hoặc http://localhost.', 'GOOGLE_BAD_ORIGIN'));
        return;
      }
      if (!global.google || !global.google.accounts || !global.google.accounts.oauth2) {
        reject(makeError('Chưa tải được thư viện Google Identity Services. Kiểm tra kết nối mạng hoặc trình chặn quảng cáo.', 'GOOGLE_LIB_MISSING'));
        return;
      }

      let settled = false;
      const tokenClient = global.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: wantedScope,
        callback: (resp) => {
          if (settled) return;
          settled = true;
          if (resp && resp.access_token) {
            // Người dùng có thể bỏ tick ô quyền Calendar ở màn hình cấp quyền chi tiết.
            const hasGrant = global.google.accounts.oauth2.hasGrantedAllScopes;
            if (typeof hasGrant === 'function' && !hasGrant(resp, wantedScope)) {
              reject(makeError('Bạn chưa cấp quyền truy cập Google Calendar. Hãy đăng nhập lại và tích chọn ô cho phép xem và chỉnh sửa lịch.', 'GOOGLE_SCOPE_DENIED'));
              return;
            }
            resolve(resp.access_token);
            return;
          }
          const reason = resp && resp.error;
          if (reason === 'access_denied') {
            reject(makeError('Google từ chối đăng nhập (access_denied). Nếu ứng dụng đang ở chế độ Testing, tài khoản này phải nằm trong danh sách Test users của màn hình đồng ý OAuth.', 'GOOGLE_ACCESS_DENIED'));
          } else {
            reject(makeError((resp && (resp.error_description || resp.error)) || 'Đăng nhập Google không thành công.', 'GOOGLE_AUTH_FAILED'));
          }
        },
        error_callback: (err) => {
          if (settled) return;
          settled = true;
          const type = err && err.type;
          if (type === 'popup_failed_to_open') {
            reject(makeError('Google không mở được cửa sổ đăng nhập. Trình duyệt có thể chỉ báo popup bị chặn bằng biểu tượng trên thanh địa chỉ, thay vì hiện hộp thoại. Hãy mở biểu tượng đó để cho phép popup rồi thử lại.', 'GOOGLE_POPUP_BLOCKED'));
          } else if (type === 'popup_closed') {
            reject(makeError(`Cửa sổ đăng nhập Google đã đóng trước khi hoàn tất. Nếu cửa sổ đó hiện lỗi origin_mismatch, hãy thêm ${currentOrigin()} vào Authorized JavaScript origins. Nếu màn hình đồng ý OAuth đang ở chế độ Testing, tài khoản của bạn cũng cần có trong Test users.`, 'GOOGLE_POPUP_CLOSED'));
          } else {
            reject(makeError((err && err.message) || 'Không thể mở cửa sổ đăng nhập Google. Hãy thử lại.', 'GOOGLE_AUTH_POPUP_ERROR'));
          }
        },
      });

      tokenClient.requestAccessToken({ prompt: 'select_account' });
    });
  }

  /** Tìm bộ lịch theo tên (ví dụ HK262) hoặc tạo mới nếu chưa có */
  async function ensureCalendar(accessToken, calendarName) {
    const targetName = (calendarName || '').trim();
    if (!targetName) return 'primary';

    const listRes = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=writer', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (listRes.ok) {
      const listJson = await listRes.json();
      const existing = (listJson.items || []).find(
        (c) => (c.summary || '').trim().toLowerCase() === targetName.toLowerCase()
      );
      if (existing && existing.id) {
        return existing.id;
      }
    }

    const createRes = await fetch('https://www.googleapis.com/calendar/v3/calendars', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: targetName,
        timeZone: TIMEZONE,
        description: `Thời khóa biểu ${targetName} tạo bởi BK Schedule Optimizer`,
      }),
    });

    if (!createRes.ok) {
      let detail = `HTTP ${createRes.status}`;
      try {
        const errJson = await createRes.json();
        if (errJson && errJson.error && errJson.error.message) detail = errJson.error.message;
      } catch (_) {}
      throw new Error(`Không tạo được bộ lịch "${targetName}" (${detail})`);
    }

    const createdCal = await createRes.json();
    return createdCal.id || 'primary';
  }

  /** Đăng nhập Google và thêm toàn bộ lịch học vào bộ lịch Google Calendar (mặc định HK262) */
  async function syncToGoogleCalendar(groups, options, onProgress) {
    const clientId = (options && options.clientId) || getClientId();
    if (!clientId) {
      const err = new Error('Chưa cấu hình Google OAuth Client ID.');
      err.code = 'MISSING_CLIENT_ID';
      throw err;
    }

    const calendarName = (options && options.calendarName !== undefined)
      ? String(options.calendarName).trim()
      : getSavedCalendarName();

    const events = buildEvents(groups, options);
    if (events.length === 0) {
      throw new Error('Không có buổi học nào để thêm vào lịch.');
    }

    const accessToken = await requestAccessToken(clientId);
    const calendarId = await ensureCalendar(accessToken, calendarName);
    const eventsUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;

    let created = 0;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (onProgress) onProgress(i + 1, events.length, ev.summary);

      const body = {
        summary: ev.summary,
        location: ev.location || undefined,
        description: ev.description,
        start: {
          dateTime: `${ev.firstYMD}T${ev.startHHMM}:00+07:00`,
          timeZone: TIMEZONE,
        },
        end: {
          dateTime: `${ev.firstYMD}T${ev.endHHMM}:00+07:00`,
          timeZone: TIMEZONE,
        },
        reminders: ev.useReminder
          ? { useDefault: false, overrides: [{ method: 'popup', minutes: 15 }] }
          : { useDefault: true },
      };

      if (ev.recurrence.length > 0) {
        body.recurrence = ev.recurrence;
      }

      const res = await fetch(eventsUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        let detail = `HTTP ${res.status}`;
        try {
          const errJson = await res.json();
          if (errJson && errJson.error && errJson.error.message) {
            detail = errJson.error.message;
          }
        } catch (_) {}
        throw new Error(`Lỗi Google Calendar API (${detail})`);
      }

      created++;
    }

    return { created, total: events.length, calendarName: calendarName || 'primary' };
  }

  function formatExamLocalDateTime(dateYMD, timeHHMM, extraMinutes) {
    const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateYMD || ''));
    const timeParts = /^(\d{2}):(\d{2})$/.exec(String(timeHHMM || ''));
    if (!dateParts || !timeParts) throw new Error('Ngày hoặc giờ thi không hợp lệ.');

    const base = Date.UTC(
      Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3]),
      Number(timeParts[1]), Number(timeParts[2])
    );
    const localTime = new Date(base + Number(extraMinutes || 0) * 60 * 1000);
    const yyyy = localTime.getUTCFullYear();
    const mm = String(localTime.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(localTime.getUTCDate()).padStart(2, '0');
    const hh = String(localTime.getUTCHours()).padStart(2, '0');
    const min = String(localTime.getUTCMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T${hh}:${min}:00`;
  }

  async function makeExamEventId(exam) {
    const identity = [
      exam.semester,
      exam.courseCode,
      exam.groupCode,
      exam.examDate,
      exam.examType,
    ].map((value) => String(value || '').trim().toUpperCase()).join('|');
    if (!global.crypto || !global.crypto.subtle || !global.TextEncoder) {
      throw new Error('Trình duyệt không hỗ trợ tạo mã sự kiện chống trùng.');
    }
    const digest = await global.crypto.subtle.digest('SHA-256', new global.TextEncoder().encode(identity));
    const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `bks${hex}`;
  }

  const RATE_LIMIT_REASONS = ['rateLimitExceeded', 'userRateLimitExceeded', 'quotaExceeded'];

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** Đọc lỗi Google Calendar API và đổi thành thông báo tiếng Việt cho biết phải làm gì. */
  async function readApiError(response) {
    let json = null;
    try { json = await response.json(); } catch (_) {}
    const apiError = (json && json.error) || {};
    const reasons = []
      .concat((apiError.errors || []).map((e) => e && e.reason))
      .concat((apiError.details || []).map((d) => d && d.reason))
      .filter(Boolean);
    const has = (reason) => reasons.includes(reason);
    const status = response.status;
    let message = apiError.message || `HTTP ${status}`;
    let code = 'GOOGLE_API_ERROR';
    let fatal = false;

    if (status === 401) {
      message = 'Phiên đăng nhập Google không hợp lệ hoặc đã hết hạn. Hãy bấm thêm lịch lần nữa để đăng nhập lại.';
      code = 'GOOGLE_TOKEN_INVALID';
      fatal = true;
    } else if (has('accessNotConfigured') || has('SERVICE_DISABLED')) {
      message = 'Google Calendar API chưa được bật cho Google Cloud project của Client ID này. Vào Google Cloud Console → APIs & Services → Library → bật “Google Calendar API”, đợi vài phút rồi thử lại.';
      code = 'GOOGLE_API_DISABLED';
      fatal = true;
    } else if (has('insufficientPermissions') || has('ACCESS_TOKEN_SCOPE_INSUFFICIENT')) {
      message = 'Token Google không có quyền ghi vào Google Calendar. Hãy đăng nhập lại và cấp đủ quyền cho lịch.';
      code = 'GOOGLE_SCOPE_DENIED';
      fatal = true;
    }
    return makeError(message, code, { status, reasons, fatal });
  }

  /** fetch có thử lại (backoff) khi Google báo vượt hạn mức tạm thời. */
  async function fetchWithRetry(url, init) {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, init);
      if (attempt >= 3 || (res.status !== 429 && res.status !== 403)) return res;
      if (res.status === 403) {
        let reasons = [];
        try {
          const json = await res.clone().json();
          reasons = ((json.error && json.error.errors) || []).map((e) => e && e.reason);
        } catch (_) {}
        if (!reasons.some((reason) => RATE_LIMIT_REASONS.includes(reason))) return res;
      }
      await sleep(1000 * Math.pow(2, attempt));
    }
  }

  function buildExamSummary(exam) {
    return `Thi ${exam.examType || 'thi'} · ${exam.courseCode || exam.courseName}`
      + (exam.courseName ? ` — ${exam.courseName}` : '');
  }

  function buildExamDescription(exam) {
    return [
      `Học kỳ: ${exam.semester || '—'}`,
      `Môn học: ${exam.courseCode || '—'} — ${exam.courseName || '—'}`,
      `Nhóm lớp: ${exam.groupCode || '—'}`,
      `Loại thi: ${exam.examType || '—'}`,
      `Cơ sở: ${exam.campus || '—'}`,
      `Phòng: ${exam.room || '—'}`,
      `Thời lượng: ${exam.durationMinutes} phút`,
      exam.updatedAt ? `Cập nhật MyBK: ${exam.updatedAt}` : '',
      '',
      'Được tạo từ BK Schedule',
    ].filter((line) => line !== '').join('\n');
  }

  /**
   * Thêm một buổi thi với id cố định (chống trùng).
   * @returns {Promise<'created'|'restored'|'duplicate'>}
   */
  async function insertExamEvent(eventsUrl, accessToken, body) {
    const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
    const res = await fetchWithRetry(eventsUrl, { method: 'POST', headers, body: JSON.stringify(body) });
    if (res.ok) return 'created';
    if (res.status !== 409) throw await readApiError(res);

    // 409 = id đã tồn tại. Nếu người dùng từng xoá sự kiện này, Google vẫn giữ id ở trạng thái
    // "cancelled" và không cho insert lại; khi đó phải khôi phục bằng update thay vì báo "đã có".
    const eventUrl = `${eventsUrl}/${encodeURIComponent(body.id)}`;
    const getRes = await fetchWithRetry(eventUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (getRes.ok) {
      let existing = null;
      try { existing = await getRes.json(); } catch (_) {}
      if (!existing) throw makeError('Google trả mã sự kiện trùng nhưng không đọc được sự kiện hiện có.', 'GOOGLE_EVENT_LOOKUP_FAILED');
      if (existing.status !== 'cancelled') return 'duplicate';
    } else if (getRes.status === 404 || getRes.status === 410) {
      throw makeError('Google báo mã sự kiện đã tồn tại nhưng không tìm thấy buổi thi để khôi phục. Hãy thử lại sau.', 'GOOGLE_EVENT_RESTORE_NOT_FOUND');
    } else {
      throw await readApiError(getRes);
    }
    const putRes = await fetchWithRetry(eventUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify(Object.assign({}, body, { status: 'confirmed' })),
    });
    if (!putRes.ok) throw await readApiError(putRes);
    return 'restored';
  }

  /** Đăng nhập Google và thêm các buổi thi vào lịch chính, bỏ qua mã sự kiện đã tồn tại. */
  async function syncExamEvents(exams, options, onProgress) {
    const clientId = (options && options.clientId) || getClientId();
    if (!clientId) {
      throw makeError('Chưa cấu hình Google OAuth Client ID.', 'MISSING_CLIENT_ID');
    }

    const entries = Array.isArray(exams) ? exams : [];
    if (entries.length === 0) throw new Error('Chưa chọn buổi thi nào để thêm vào lịch.');

    // Phải gọi ngay trong sự kiện click (chưa có await nào trước) để popup không bị chặn.
    const accessToken = await requestAccessToken(clientId);
    const calendarName = options && options.calendarName !== undefined
      ? String(options.calendarName).trim()
      : '';
    const calendarId = await ensureCalendar(accessToken, calendarName);
    const eventsUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
    let created = 0;
    let restored = 0;
    let duplicates = 0;
    const failures = [];

    for (let i = 0; i < entries.length; i++) {
      const exam = entries[i];
      const summary = buildExamSummary(exam);
      if (onProgress) onProgress(i + 1, entries.length, summary);

      try {
        const location = [exam.campus, exam.room].filter(Boolean).join(' · ');
        const body = {
          id: await makeExamEventId(exam),
          summary,
          location: location || undefined,
          description: buildExamDescription(exam),
          start: { dateTime: formatExamLocalDateTime(exam.examDate, exam.startTime, 0), timeZone: TIMEZONE },
          end: { dateTime: formatExamLocalDateTime(exam.examDate, exam.startTime, exam.durationMinutes), timeZone: TIMEZONE },
          reminders: { useDefault: true },
        };
        const outcome = await insertExamEvent(eventsUrl, accessToken, body);
        if (outcome === 'duplicate') {
          duplicates++;
        } else {
          created++;
          if (outcome === 'restored') restored++;
        }
      } catch (error) {
        // Lỗi cấu hình/quyền sẽ lặp lại ở mọi buổi thi nên dừng ngay và báo rõ nguyên nhân.
        if (error && error.fatal) throw error;
        failures.push(`${summary}: ${error.message || 'lỗi không xác định'}`);
      }
    }

    return {
      created,
      restored,
      duplicates,
      failures,
      total: entries.length,
      calendarName: calendarName || 'lịch chính',
    };
  }

  /**
   * Link mở sẵn form tạo sự kiện trong Google Calendar. Không cần OAuth hay Cloud project,
   * dùng làm đường dự phòng luôn hoạt động.
   */
  function examTemplateUrl(exam) {
    try {
      const compact = (value) => value.replace(/[-:]/g, '');
      const start = formatExamLocalDateTime(exam.examDate, exam.startTime, 0);
      const end = formatExamLocalDateTime(exam.examDate, exam.startTime, exam.durationMinutes);
      const params = new URLSearchParams({
        action: 'TEMPLATE',
        text: buildExamSummary(exam),
        dates: `${compact(start)}/${compact(end)}`,
        ctz: TIMEZONE,
        details: buildExamDescription(exam),
        location: [exam.campus, exam.room].filter(Boolean).join(' · '),
      });
      return `https://calendar.google.com/calendar/render?${params.toString()}`;
    } catch (_) {
      return '';
    }
  }

  function escapeIcsText(s) {
    return String(s || '')
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  }

  function foldIcsLines(lines) {
    const encoder = new TextEncoder();
    const folded = [];
    lines.forEach((line) => {
      let part = '';
      let byteLength = 0;
      for (const character of String(line)) {
        const characterBytes = encoder.encode(character).length;
        if (byteLength + characterBytes > 75) {
          folded.push(part);
          part = ` ${character}`;
          byteLength = 1 + characterBytes;
        } else {
          part += character;
          byteLength += characterBytes;
        }
      }
      folded.push(part);
    });
    return folded;
  }

  /** Xuất các buổi thi đã chọn để người dùng nhập vào Google Calendar khi popup OAuth bị chặn. */
  function downloadExamIcs(exams) {
    const entries = Array.isArray(exams) ? exams : [];
    if (entries.length === 0) throw new Error('Chưa chọn buổi thi nào để xuất file .ics.');

    const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//BK Schedule Optimizer//HCMUT Exam Calendar//VI',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeIcsText('Lịch thi BK Schedule')}`,
      `X-WR-TIMEZONE:${TIMEZONE}`,
    ];

    entries.forEach((exam) => {
      const start = formatExamLocalDateTime(exam.examDate, exam.startTime, 0);
      const end = formatExamLocalDateTime(exam.examDate, exam.startTime, exam.durationMinutes);
      const compact = (dateTime) => dateTime.replace(/[-:]/g, '');
      const course = exam.courseCode || exam.courseName || 'Môn thi';
      const summary = `Thi ${exam.examType || 'thi'} · ${course}`
        + (exam.courseName ? ` — ${exam.courseName}` : '');
      const location = [exam.campus, exam.room].filter(Boolean).join(' · ');
      const uidParts = [exam.semester, exam.courseCode, exam.groupCode, exam.examDate, exam.examType]
        .map((value) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-'));
      const description = [
        `Học kỳ: ${exam.semester || '—'}`,
        `Môn học: ${exam.courseCode || '—'} — ${exam.courseName || '—'}`,
        `Nhóm lớp: ${exam.groupCode || '—'}`,
        `Loại thi: ${exam.examType || '—'}`,
        `Cơ sở: ${exam.campus || '—'}`,
        `Phòng: ${exam.room || '—'}`,
        `Thời lượng: ${exam.durationMinutes} phút`,
        exam.updatedAt ? `Cập nhật MyBK: ${exam.updatedAt}` : '',
        '',
        'Được tạo từ BK Schedule',
      ].filter((line) => line !== '').join('\n');

      lines.push(
        'BEGIN:VEVENT',
        `UID:bk-exam-${uidParts.join('-')}@bkschedule`,
        `DTSTAMP:${nowStamp}`,
        `DTSTART;TZID=${TIMEZONE}:${compact(start)}`,
        `DTEND;TZID=${TIMEZONE}:${compact(end)}`,
        `SUMMARY:${escapeIcsText(summary)}`,
      );
      if (location) lines.push(`LOCATION:${escapeIcsText(location)}`);
      lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
      ['-P1D', '-PT2H'].forEach((trigger) => {
        lines.push(
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          `DESCRIPTION:${escapeIcsText(`Sắp đến lịch thi ${course}`)}`,
          `TRIGGER:${trigger}`,
          'END:VALARM'
        );
      });
      lines.push('END:VEVENT');
    });

    lines.push('END:VCALENDAR');
    const fileName = 'bk-schedule-lich-thi.ics';
    const blob = new Blob([foldIcsLines(lines).join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return { count: entries.length, fileName };
  }

  /** Xuất file .ics (tương thích Google Calendar, Apple Calendar, Outlook) */
  function downloadIcs(groups, options) {
    const events = buildEvents(groups, options);
    if (events.length === 0) {
      throw new Error('Không có buổi học nào để xuất file .ics.');
    }

    const calendarName = (options && options.calendarName !== undefined)
      ? String(options.calendarName).trim() || DEFAULT_CALENDAR_NAME
      : getSavedCalendarName();

    const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//BK Schedule Optimizer//HCMUT//VI',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
      `X-WR-TIMEZONE:${TIMEZONE}`,
    ];

    events.forEach((ev, idx) => {
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:bk-opt-${nowStamp}-${idx}@bkschedule`);
      lines.push(`DTSTAMP:${nowStamp}`);
      lines.push(`DTSTART;TZID=${TIMEZONE}:${ev.firstCompact}T${ev.startCompactTime}`);
      lines.push(`DTEND;TZID=${TIMEZONE}:${ev.firstCompact}T${ev.endCompactTime}`);
      ev.recurrence.forEach((r) => lines.push(r));
      lines.push(`SUMMARY:${escapeIcsText(ev.summary)}`);
      if (ev.location) lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
      lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
      if (ev.useReminder) {
        lines.push('BEGIN:VALARM');
        lines.push('ACTION:DISPLAY');
        lines.push('DESCRIPTION:Sắp đến giờ học');
        lines.push('TRIGGER:-PT15M');
        lines.push('END:VALARM');
      }
      lines.push('END:VEVENT');
    });

    lines.push('END:VCALENDAR');

    const safeCalSlug = calendarName.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-|-$/g, '') || 'bk';
    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeCalSlug}-lich-hoc.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return { count: events.length, fileName: `${safeCalSlug}-lich-hoc.ics` };
  }

  global.BKGoogleCalendar = {
    getClientId,
    setClientId,
    getSavedStartDate,
    saveStartDate,
    getSavedCalendarName,
    saveCalendarName,
    buildEvents,
    syncToGoogleCalendar,
    syncExamEvents,
    examTemplateUrl,
    downloadIcs,
    downloadExamIcs,
  };
})(typeof window !== 'undefined' ? window : globalThis);
