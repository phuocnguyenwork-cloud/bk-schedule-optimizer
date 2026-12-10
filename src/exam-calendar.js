/* Parse lịch thi MyBK theo từng dòng, kể cả khi người dùng copy toàn bộ trang. */
(function (global) {
  'use strict';

  // Cùng cấu trúc với parser Python: học kỳ, môn, nhóm, ngày, loại, cơ sở,
  // phòng, thứ, giờ và tổng số phút. Không phụ thuộc hàng tiêu đề của bảng.
  const EXAM_ROW = /(\d{5})\s+([A-Z]{2}\d{4})\s*-\s*(.+?)\s+(\S+)\s+(\d{4}-\d{2}-\d{2})\s+(\S+)\s+(\S+)\s+(\S+)\s+(\d)\s+(\d{1,2})\s*[gh:]\s*(\d{2})\s+(\d+)/i;

  function cleanLine(value) {
    return String(value || '')
      .replace(/&nbsp;|&#x20;|&#32;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/\u00a0/g, ' ')
      .replace(/\*\*/g, '')
      .replace(/\\+\s*$/, '')
      .trim();
  }

  function parseDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return null;
    const date = `${match[1]}-${match[2]}-${match[3]}`;
    const parsed = new Date(`${date}T00:00:00Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
  }

  function tableToTsv(html) {
    if (!html || !global.DOMParser) return '';
    try {
      const documentNode = new global.DOMParser().parseFromString(String(html), 'text/html');
      for (const table of Array.from(documentNode.querySelectorAll('table'))) {
        const lines = Array.from(table.querySelectorAll('tr')).map((row) =>
          Array.from(row.querySelectorAll('th,td')).map((cell) => cleanLine(cell.textContent)).join('\t')
        );
        if (lines.some((line) => EXAM_ROW.test(cleanLine(line)))) return lines.join('\n');
      }
    } catch (e) {
      return '';
    }
    return '';
  }

  function parseExamRow(line) {
    const match = EXAM_ROW.exec(cleanLine(line));
    if (!match) return null;

    const [, semester, courseCode, courseNameRaw, groupCode, rawDate, examType,
      campus, room, rawWeekday, rawHour, rawMinute, rawDuration] = match;
    const examDate = parseDate(rawDate);
    const hour = Number(rawHour);
    const minute = Number(rawMinute);
    const durationMinutes = Number(rawDuration);
    const weekday = Number(rawWeekday);
    const errors = [];
    const warnings = [];

    if (!examDate) errors.push('Ngày thi không hợp lệ.');
    if (hour > 23 || minute > 59) errors.push('Giờ bắt đầu không hợp lệ.');
    if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440) {
      errors.push('Tổng số phút không hợp lệ.');
    }

    if (examDate && weekday >= 2 && weekday <= 8) {
      const [year, month, day] = examDate.split('-').map(Number);
      const jsDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
      const expectedWeekday = jsDay === 0 ? 8 : jsDay + 1;
      if (expectedWeekday !== weekday) {
        warnings.push(`Ngày ${examDate} là thứ ${expectedWeekday}, bảng ghi thứ ${weekday}. Hãy kiểm tra lại.`);
      }
    }

    return {
      semester,
      courseCode: courseCode.toUpperCase(),
      courseName: courseNameRaw.trim(),
      groupCode,
      examDate,
      examType,
      campus,
      room,
      weekday,
      startTime: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      durationMinutes,
      updatedAt: '',
      errors,
      warnings,
      valid: errors.length === 0,
      duplicateInPaste: false,
    };
  }

  function getExamIdentity(exam) {
    return [exam.semester, exam.courseCode, exam.groupCode, exam.examDate, exam.examType]
      .map((part) => String(part || '').trim().toUpperCase()).join('|');
  }

  function parse(text, html) {
    const source = tableToTsv(html) || String(text || '');
    const rows = [];
    const warnings = [];

    source.replace(/\r/g, '').split('\n').forEach((line) => {
      const clean = cleanLine(line);
      if (!clean) return;
      const exam = parseExamRow(clean);
      if (exam) {
        rows.push(exam);
      } else if (/^\d{5}\b/.test(clean) && /\d{4}-\d{2}-\d{2}/.test(clean)) {
        warnings.push(`Không đọc được dòng: ${clean}`);
      }
    });

    if (rows.length === 0) {
      const detail = warnings.length ? ` ${warnings[0]}` : '';
      throw new Error(`Không tìm thấy dòng lịch thi. Hãy dán các dòng bắt đầu bằng mã học kỳ, ví dụ 20261.${detail}`);
    }

    rows.sort((a, b) => `${a.examDate}T${a.startTime}`.localeCompare(`${b.examDate}T${b.startTime}`));
    const identities = new Set();
    rows.forEach((row) => {
      if (!row.valid) return;
      const identity = getExamIdentity(row);
      if (identities.has(identity)) row.duplicateInPaste = true;
      else identities.add(identity);
    });
    return { rows, warnings };
  }

  global.BKExamCalendar = { parse, tableToTsv };
})(typeof window !== 'undefined' ? window : globalThis);
