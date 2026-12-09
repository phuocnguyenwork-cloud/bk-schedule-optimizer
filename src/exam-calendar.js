/* Parse lịch kiểm tra - thi được copy từ bảng MyBK. */
(function (global) {
  'use strict';

  const FIELD_HEADERS = {
    semester: ['hocky', 'hocki'],
    subject: ['monhoc'],
    groupCode: ['nhomlop'],
    examDate: ['ngaythi'],
    examType: ['loaithi'],
    campus: ['coso'],
    room: ['maphong'],
    weekday: ['thu'],
    startTime: ['giobatdau'],
    duration: ['tongsophut'],
    updatedAt: ['capnhatcuoicungvaoluc'],
  };
  const MYBK_COLUMN_ORDER = {
    semester: 0,
    subject: 1,
    groupCode: 2,
    examDate: 3,
    examType: 4,
    campus: 5,
    room: 6,
    weekday: 7,
    startTime: 8,
    duration: 9,
    updatedAt: 10,
  };

  function cleanCell(value) {
    return String(value || '')
      .replace(/&nbsp;|&#x20;|&#32;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/\*\*/g, '')
      .replace(/\u00a0/g, ' ')
      .trim();
  }

  function normalizeHeader(value) {
    return cleanCell(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function splitLine(line) {
    const clean = String(line || '').trim();
    if (clean.includes('\t')) return clean.split('\t').map(cleanCell);
    if (clean.includes('|')) return clean.replace(/^\|/, '').replace(/\|$/, '').split('|').map(cleanCell);
    return [cleanCell(clean)];
  }

  function makeColumnMap(headers) {
    const normalized = headers.map(normalizeHeader);
    const map = {};
    Object.keys(FIELD_HEADERS).forEach((field) => {
      const index = normalized.findIndex((header) => FIELD_HEADERS[field].includes(header));
      if (index >= 0) map[field] = index;
    });
    return map;
  }

  function isExamHeader(headers) {
    const map = makeColumnMap(headers);
    return Number.isInteger(map.subject) && Number.isInteger(map.examDate)
      && Number.isInteger(map.startTime) && Number.isInteger(map.duration);
  }

  function isLooseExamHeader(line) {
    const normalized = normalizeHeader(line);
    return normalized.includes('monhoc') && normalized.includes('ngaythi')
      && normalized.includes('giobatdau') && normalized.includes('tongsophut');
  }

  function parseLooseExamRow(line) {
    const clean = cleanCell(line).replace(/\\t/g, ' ').replace(/\\+\s*$/, '').replace(/^[>*\s]+/, '');
    const match = /^(\d{5,6})\s+([A-Z]{2,}\d{3,5}[A-Z]?\s*[-–—:]\s+.+?)\s+([^\s]+)\s+(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.]\d{1,2}[/.]\d{4})\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)\s+([2-8])\s+(\d{1,2}\s*(?:g|:)\s*\d{2})\s+(\d+)\s*(.*)$/i.exec(clean);
    if (!match) return null;
    return [match[1], match[2], match[3], match[4], match[5], match[6], match[7], match[8], match[9], match[10], match[11]];
  }

  function tableToTsv(html) {
    if (!html || !global.DOMParser) return '';
    try {
      const documentNode = new global.DOMParser().parseFromString(String(html), 'text/html');
      for (const table of Array.from(documentNode.querySelectorAll('table'))) {
        const rows = Array.from(table.querySelectorAll('tr')).map((row) =>
          Array.from(row.querySelectorAll('th,td')).map((cell) => cleanCell(cell.textContent))
        );
        const headerIndex = rows.findIndex(isExamHeader);
        if (headerIndex < 0) continue;
        return rows.slice(headerIndex).map((row) => row.join('\t')).join('\n');
      }
    } catch (e) {
      return '';
    }
    return '';
  }

  function parseDate(value) {
    const clean = cleanCell(value);
    let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(clean);
    if (match) {
      const date = `${match[1]}-${String(match[2]).padStart(2, '0')}-${String(match[3]).padStart(2, '0')}`;
      const parsed = new Date(`${date}T00:00:00Z`);
      if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date) return date;
      return null;
    }
    match = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(clean);
    if (match) {
      const date = `${match[3]}-${String(match[2]).padStart(2, '0')}-${String(match[1]).padStart(2, '0')}`;
      const parsed = new Date(`${date}T00:00:00Z`);
      if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date) return date;
    }
    return null;
  }

  function parseTime(value) {
    const match = /^(\d{1,2})\s*(?:g|:)\s*(\d{2})$/i.exec(cleanCell(value));
    if (!match) return null;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour > 23 || minute > 59) return null;
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }

  function parseSubject(value) {
    const subject = cleanCell(value);
    const match = /^([A-Z]{2,}\d{3,5}[A-Z]?)\s*[-–—:]\s*(.+)$/i.exec(subject);
    if (!match) return { courseCode: '', courseName: subject };
    return { courseCode: match[1].toUpperCase(), courseName: cleanCell(match[2]) };
  }

  function parseRow(source, columnMap) {
    const get = (field) => Number.isInteger(columnMap[field]) ? cleanCell(source[columnMap[field]]) : '';
    const subject = parseSubject(get('subject'));
    const examDate = parseDate(get('examDate'));
    const startTime = parseTime(get('startTime'));
    const durationMinutes = Number.parseInt(get('duration').replace(/[^0-9]/g, ''), 10);
    const errors = [];
    const warnings = [];

    if (!subject.courseName) errors.push('Thiếu tên môn học.');
    if (!examDate) errors.push('Ngày thi không hợp lệ.');
    if (!startTime) errors.push('Giờ bắt đầu không hợp lệ (ví dụ: 07g00).');
    if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 1440) {
      errors.push('Tổng số phút không hợp lệ.');
    }

    const weekday = Number.parseInt(get('weekday'), 10);
    if (examDate && weekday >= 2 && weekday <= 8) {
      const [year, month, day] = examDate.split('-').map(Number);
      const jsDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
      const expected = jsDay === 0 ? 8 : jsDay + 1;
      const expectedLabel = expected === 8 ? 'Chủ nhật' : `Thứ ${expected}`;
      if (weekday !== expected) warnings.push(`Cột Thứ ghi ${weekday}, nhưng ngày thi rơi vào ${expectedLabel}.`);
    }

    return {
      ...subject,
      semester: get('semester'),
      groupCode: get('groupCode'),
      examDate,
      examType: get('examType'),
      campus: get('campus'),
      room: get('room'),
      weekday: Number.isInteger(weekday) ? weekday : null,
      startTime,
      durationMinutes,
      updatedAt: get('updatedAt'),
      errors,
      warnings,
      valid: errors.length === 0,
      duplicateInPaste: false,
    };
  }

  function getExamIdentity(exam) {
    return [exam.semester, exam.courseCode || exam.courseName, exam.groupCode, exam.examDate, exam.examType]
      .map((part) => String(part || '').trim().toUpperCase()).join('|');
  }

  function parse(text, html) {
    const source = tableToTsv(html) || String(text || '');
    const lines = source.replace(/\r/g, '').split('\n');
    let headerIndex = -1;
    let columnMap = null;
    let looseMode = false;

    for (let i = 0; i < lines.length; i++) {
      const cells = splitLine(lines[i]);
      if (isExamHeader(cells)) {
        headerIndex = i;
        columnMap = makeColumnMap(cells);
        break;
      }
      if (isLooseExamHeader(lines[i])) {
        headerIndex = i;
        columnMap = MYBK_COLUMN_ORDER;
        looseMode = true;
        break;
      }
    }
    if (headerIndex < 0 || !columnMap) {
      throw new Error('Không tìm thấy hàng tiêu đề lịch thi. Hãy copy bảng có các cột Môn học, Ngày thi, Giờ bắt đầu và Tổng số phút.');
    }

    const rows = [];
    for (let i = headerIndex + 1; i < lines.length; i++) {
      const looseCells = looseMode ? parseLooseExamRow(lines[i]) : null;
      const cells = looseCells || splitLine(lines[i]);
      if (looseMode && isLooseExamHeader(lines[i])) break;
      if (cells.length < 2) continue;
      if (cells.every((cell) => /^:?-{3,}:?$/.test(cleanCell(cell)))) continue;
      if (isExamHeader(cells)) break;
      const subject = Number.isInteger(columnMap.subject) ? cells[columnMap.subject] : '';
      const date = Number.isInteger(columnMap.examDate) ? cells[columnMap.examDate] : '';
      if (!cleanCell(subject) && !cleanCell(date)) continue;
      rows.push(parseRow(cells, columnMap));
    }
    if (rows.length === 0) throw new Error('Không tìm thấy dòng lịch thi nào trong phần đã dán.');

    const identities = new Set();
    rows.forEach((row) => {
      if (!row.valid) return;
      const identity = getExamIdentity(row);
      if (identities.has(identity)) row.duplicateInPaste = true;
      else identities.add(identity);
    });
    return rows;
  }

  global.BKExamCalendar = { parse, tableToTsv };
})(typeof window !== 'undefined' ? window : globalThis);
