(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const $input = $('examInput');
  const $parseButton = $('btnParseExam');
  const $clearButton = $('btnClearExam');
  const $inputStatus = $('examInputStatus');
  const $preview = $('examPreview');
  const $previewSummary = $('examPreviewSummary');
  const $rows = $('examRows');
  const $addButton = $('btnAddExamEvents');
  const $downloadButton = $('btnDownloadExamIcs');
  const $syncStatus = $('examSyncStatus');
  let parsedRows = [];
  let parserWarnings = [];
  let syncing = false;

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function setStatus(node, message, kind) {
    node.textContent = message || '';
    node.hidden = !message;
    node.className = `exam-status${kind ? ` exam-status--${kind}` : ''}`;
  }

  function formatDate(date) {
    if (!date) return '—';
    const [year, month, day] = date.split('-');
    return `${day}/${month}/${year}`;
  }

  function getSelectedRows() {
    return Array.from($rows.querySelectorAll('input[data-exam-row]:checked'))
      .map((checkbox) => parsedRows[Number(checkbox.dataset.examRow)])
      .filter(Boolean);
  }

  function updateAddButton() {
    const count = getSelectedRows().length;
    $addButton.disabled = syncing || count === 0;
    $downloadButton.disabled = syncing || count === 0;
    $addButton.textContent = syncing
      ? 'Đang thêm lịch...'
      : count > 0 ? `Đăng nhập Google và thêm ${count} buổi vào lịch` : 'Chọn buổi thi để thêm';
    $downloadButton.textContent = count > 0 ? `Tải file .ics (${count} buổi)` : 'Tải file .ics';
  }

  function renderPreview() {
    const readyCount = parsedRows.filter((row) => row.valid && !row.duplicateInPaste).length;
    const invalidCount = parsedRows.filter((row) => !row.valid).length;
    const duplicateCount = parsedRows.filter((row) => row.valid && row.duplicateInPaste).length;
    const rowWarningCount = parsedRows.reduce((count, row) => count + row.warnings.length, 0);
    const warningCount = parserWarnings.length + rowWarningCount;
    const summary = [`${parsedRows.length} dòng`, `${readyCount} buổi có thể thêm`];
    if (invalidCount) summary.push(`${invalidCount} dòng cần sửa`);
    if (duplicateCount) summary.push(`${duplicateCount} dòng trùng trong nội dung đã dán`);
    if (warningCount) summary.push(`${warningCount} cảnh báo cần kiểm tra`);
    $previewSummary.textContent = summary.join(' · ');

    $rows.innerHTML = parsedRows.map((row, index) => {
      const duplicate = row.valid && row.duplicateInPaste;
      const statusText = !row.valid ? 'Không hợp lệ' : duplicate ? 'Trùng nội dung' : 'Sẵn sàng';
      const notes = [
        ...row.errors,
        ...row.warnings,
        ...(duplicate ? ['Dòng thi này đã xuất hiện ở trên.'] : []),
      ].join(' ');
      const location = [row.campus, row.room].filter(Boolean).join(' · ') || '—';
      const templateUrl = row.valid && !duplicate ? window.BKGoogleCalendar.examTemplateUrl(row) : '';
      const templateLink = templateUrl
        ? `<div class="exam-row__details"><a href="${escapeHtml(templateUrl)}" target="_blank" rel="noopener noreferrer">Mở trong Google Calendar</a></div>`
        : '';
      return `
        <tr class="${!row.valid ? 'exam-row--invalid' : duplicate ? 'exam-row--duplicate' : ''}">
          <td>
            <input type="checkbox" data-exam-row="${index}"
                   aria-label="Chọn lịch thi ${escapeHtml(row.courseCode || row.courseName)}"
                   ${row.valid && !duplicate ? 'checked' : 'disabled'}>
          </td>
          <td class="exam-row__course">
            ${row.courseCode ? `<strong>${escapeHtml(row.courseCode)}</strong>` : ''}${escapeHtml(row.courseName || 'Chưa rõ tên môn')}
            ${row.semester ? `<div class="exam-row__details">Học kỳ ${escapeHtml(row.semester)}</div>` : ''}
          </td>
          <td>${escapeHtml(formatDate(row.examDate))}</td>
          <td>${escapeHtml(row.startTime || '—')}<div class="exam-row__details">${Number.isInteger(row.durationMinutes) ? `${row.durationMinutes} phút` : '—'}</div></td>
          <td>${escapeHtml(row.examType || '—')}</td>
          <td>${escapeHtml(row.groupCode || '—')}</td>
          <td>${escapeHtml(location)}</td>
          <td>
            ${escapeHtml(statusText)}
            ${notes ? `<div class="exam-row__notes">${escapeHtml(notes)}</div>` : ''}
            ${templateLink}
          </td>
        </tr>
      `;
    }).join('');

    $preview.hidden = false;
    setStatus($syncStatus, '', '');
    updateAddButton();
  }

  function resetPreview() {
    parsedRows = [];
    parserWarnings = [];
    $preview.hidden = true;
    $rows.innerHTML = '';
    setStatus($inputStatus, '', '');
    setStatus($syncStatus, '', '');
    updateAddButton();
  }

  $input.addEventListener('input', () => {
    $parseButton.disabled = !$input.value.trim();
    resetPreview();
  });

  $input.addEventListener('paste', (event) => {
    const html = event.clipboardData && event.clipboardData.getData('text/html');
    const tableText = window.BKExamCalendar.tableToTsv(html);
    if (!tableText) return;

    event.preventDefault();
    const start = $input.selectionStart;
    const end = $input.selectionEnd;
    $input.setRangeText(tableText, start, end, 'end');
    $parseButton.disabled = !$input.value.trim();
    resetPreview();
  });

  $parseButton.addEventListener('click', () => {
    try {
      const parsed = window.BKExamCalendar.parse($input.value);
      parsedRows = parsed.rows;
      parserWarnings = parsed.warnings;
      renderPreview();
      const valid = parsedRows.filter((row) => row.valid && !row.duplicateInPaste).length;
      const hasWarnings = parserWarnings.length > 0 || parsedRows.some((row) => row.warnings.length > 0);
      const hasInvalidRows = parsedRows.some((row) => !row.valid);
      const messages = [`Đã đọc ${parsedRows.length} dòng lịch thi; ${valid} buổi sẵn sàng để thêm.`];
      if (parserWarnings.length) messages.push(...parserWarnings.slice(0, 3));
      const statusKind = !valid ? 'error' : (hasWarnings || hasInvalidRows ? 'warning' : 'success');
      setStatus($inputStatus, messages.join('\n'), statusKind);
    } catch (error) {
      parsedRows = [];
      parserWarnings = [];
      $preview.hidden = true;
      updateAddButton();
      setStatus($inputStatus, error.message || 'Không đọc được nội dung đã dán.', 'error');
    }
  });

  $clearButton.addEventListener('click', () => {
    $input.value = '';
    $parseButton.disabled = true;
    resetPreview();
    $input.focus();
  });

  $rows.addEventListener('change', (event) => {
    if (event.target.matches('input[data-exam-row]')) updateAddButton();
  });

  $addButton.addEventListener('click', async () => {
    const selected = getSelectedRows();
    if (selected.length === 0 || syncing) return;
    syncing = true;
    updateAddButton();
    setStatus($syncStatus, 'Đang mở cửa sổ đăng nhập Google...', 'busy');

    try {
      const result = await window.BKGoogleCalendar.syncExamEvents(
        selected,
        { calendarName: '' },
        (done, total, summary) => setStatus($syncStatus, `Đang thêm ${done}/${total}: ${summary}`, 'busy')
      );
      const messages = [
        `Đã thêm ${result.created} buổi vào ${result.calendarName}.`,
        result.restored ? `Trong đó ${result.restored} buổi từng bị xóa nên đã được khôi phục.` : '',
        result.duplicates ? `Bỏ qua ${result.duplicates} buổi đã có để tránh tạo trùng.` : '',
        result.failures.length ? `${result.failures.length} buổi chưa thêm được:\n${result.failures.slice(0, 5).join('\n')}` : '',
      ].filter(Boolean);
      setStatus($syncStatus, messages.join('\n'), result.failures.length ? 'error' : 'success');
    } catch (error) {
      const blockedPopup = error.code === 'GOOGLE_POPUP_BLOCKED';
      const message = error.message || 'Không thể thêm lịch thi vào Google Calendar.';
      const fallback = 'Bạn vẫn có thể dùng link “Mở trong Google Calendar” ở từng dòng hoặc nút “Tải file .ics”.';
      setStatus($syncStatus, `${message}\n${fallback}`, blockedPopup ? 'warning' : 'error');
    } finally {
      syncing = false;
      updateAddButton();
    }
  });

  $downloadButton.addEventListener('click', () => {
    const selected = getSelectedRows();
    if (selected.length === 0) return;
    try {
      const result = window.BKGoogleCalendar.downloadExamIcs(selected);
      setStatus($syncStatus, `Đã tải ${result.fileName} gồm ${result.count} buổi thi. Trong Google Calendar, mở Cài đặt → Nhập và xuất → Nhập để thêm file này.`, 'success');
    } catch (error) {
      setStatus($syncStatus, error.message || 'Không thể tạo file .ics.', 'error');
    }
  });

  $parseButton.disabled = !$input.value.trim();
  updateAddButton();
})();
