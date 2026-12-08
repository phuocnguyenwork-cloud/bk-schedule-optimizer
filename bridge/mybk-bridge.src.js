/*
 * MyBK Bridge - chạy TRÊN trang mybk.hcmut.edu.vn bằng phiên đăng nhập sẵn có của người dùng.
 * - Chỉ gọi 4 endpoint ĐỌC (xem ALLOWED). Không bao giờ gọi endpoint đăng ký / huỷ môn.
 * - Chỉ nhận lệnh từ đúng origin của tool (TOOL_ORIGIN), chỉ gửi dữ liệu về đúng origin đó.
 * - Không gửi gì lên máy chủ nào khác.
 * Không dùng chú thích kiểu hai-gạch-chéo trong file này: build.py gộp mọi dòng thành một dòng.
 */
(function () {
  var TOOL_URL = '__TOOL_URL__';
  var TOOL_ORIGIN = TOOL_URL ? new URL(TOOL_URL).origin : '';
  var NS = 'mybk-bridge';
  var KEY = '__mybkBridge';
  var ALLOWED = { getKetQuaDangKy: 1, getDanhSachMonHocDangKy: 1, searchMonHocDangKy: 1, getThongTinNhomLopMonHoc: 1 };
  var MAX_CODES = 60;
  var GAP_MS = 400;

  if (location.hostname !== 'mybk.hcmut.edu.vn') {
    alert('Hãy bấm nút này khi đang ở trang MyBK (mybk.hcmut.edu.vn).');
    return;
  }
  if (window[KEY]) { window[KEY].open(); return; }

  /* ---------- đọc HTML ---------- */
  function txt(e) { return (e.textContent || '').replace(/\s+/g, ' ').trim(); }
  function tds(tr) { return Array.prototype.filter.call(tr.children, function (c) { return c.tagName === 'TD'; }); }
  function dom(html) { return new DOMParser().parseFromString(html, 'text/html'); }
  function each(list, fn) { Array.prototype.forEach.call(list, fn); }

  function parsePeriods(cell) {
    return txt(cell).split(' ').filter(function (t) { return /^\d+$/.test(t); }).map(Number);
  }
  function parseWeeks(s) {
    var w = [];
    for (var i = 0; i < s.length; i++) { if (s.charAt(i) !== '-') w.push(i + 1); }
    return w;
  }
  function parseDay(s) { var m = /(\d+)/.exec(s); return m ? Number(m[1]) : s; }

  function parseSessions(table) {
    var out = [];
    each(table.querySelectorAll('tr'), function (tr) {
      if (tr.closest('table') !== table) return;
      var d = tds(tr);
      if (d.length < 6) return;
      out.push({
        day: parseDay(txt(d[0])), periods: parsePeriods(d[1]), room: txt(d[2]),
        campus: txt(d[3]), lab_or_exercise: txt(d[4]), weeks: parseWeeks(txt(d[5]))
      });
    });
    return out;
  }

  function parseGroups(table) {
    var groups = [], cur = null;
    each(table.querySelectorAll('tr'), function (tr) {
      if (tr.closest('table') !== table) return;
      var d = tds(tr), nested = tr.querySelector('table');
      if (nested && cur) {
        cur.sessions = cur.sessions.concat(parseSessions(nested));
      } else if (d.length === 9 && txt(d[0])) {
        var p = txt(d[1]).split('/');
        cur = {
          group: txt(d[0]),
          enrolled: /^\d+$/.test(p[0]) ? Number(p[0]) : null,
          capacity: /^\d+$/.test(p[1] || '') ? Number(p[1]) : null,
          lang: txt(d[2]), lecture_group: txt(d[3]), lecturer: txt(d[4]), exercise_group: txt(d[5]),
          exercise_lecturer: txt(d[6]), lecture_capacity: /^\d+$/.test(txt(d[7])) ? Number(txt(d[7])) : null,
          registered: !!d[8].querySelector('i.fa-check'),
          sessions: []
        };
        groups.push(cur);
      }
    });
    return groups;
  }

  function parseRegistered(doc) {
    var out = [];
    each(doc.querySelectorAll('div.panel.panel-default'), function (p) {
      var h = p.querySelector('h4.panel-title'), t = p.querySelector('div.panel-body table');
      if (!h || !t) return;
      var n = h.querySelector('div.col-md-8');
      var m = n && /^(\S+)\s*-\s*(.+)$/.exec(txt(n));
      if (!m) return;
      var cols = h.querySelectorAll('div.col-md-1');
      var gs = parseGroups(t);
      gs.forEach(function (g) { g.registered = true; });
      out.push({ code: m[1], name: m[2], credits: cols[1] ? txt(cols[1]) : '', groups: gs });
    });
    return out;
  }

  /* ---------- gọi MyBK ---------- */
  function msg(x) { return x && x.message ? x.message : String(x); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function post(action, data) {
    if (!ALLOWED[action]) return Promise.reject(new Error('Endpoint không được phép: ' + action));
    return fetch('/dkmh/' + action + '.action', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest'
      },
      body: new URLSearchParams(data || {}).toString()
    }).then(function (r) {
      if (!r.ok) {
        var httpError = new Error('MyBK trả lỗi HTTP ' + r.status);
        httpError.status = r.status;
        throw httpError;
      }
      if (r.url.indexOf('/dkmh/') < 0) throw new Error('Phiên đăng nhập có thể đã hết hạn, hãy tải lại MyBK');
      return r.text();
    }, function () {
      throw new Error('Không gọi được MyBK (lỗi mạng hoặc phiên đăng nhập đã hết hạn)');
    });
  }

  function dotId() { var el = document.getElementById('hdDotDKId'); return el && el.value ? el.value : ''; }
  function warm() { var id = dotId(); return id ? post('getDanhSachMonHocDangKy', { dotDKId: id }) : Promise.resolve(); }

  function registeredList() {
    return post('getKetQuaDangKy', {}).then(function (h) { return parseRegistered(dom(h)); });
  }

  function fetchCourse(code) {
    var retryCount = 0;

    function fetchWithRetry() {
      return fetchCourseOnce(code).catch(function (err) {
        if (err.status !== 503 && msg(err).indexOf('MyBK trả lỗi HTTP 503') < 0) throw err;

        retryCount++;
        var retryDelay = Math.min(1000 * Math.pow(2, Math.min(retryCount - 1, 4)), 10000);
        say('MyBK trả lỗi HTTP 503 khi lấy ' + code + '. Đang thử lại lần ' + retryCount + ' sau ' + Math.ceil(retryDelay / 1000) + ' giây.');
        return sleep(retryDelay).then(fetchWithRetry);
      });
    }

    return fetchWithRetry();
  }

  function fetchCourseOnce(code) {
    var info = null;
    return post('searchMonHocDangKy', { msmh: code }).then(function (h) {
      each(dom(h).querySelectorAll('tr[onclick^="getThongTinNhomLopMonHoc"]'), function (tr) {
        var d = tr.querySelectorAll('td');
        var m = /getThongTinNhomLopMonHoc\(this,\s*(\d+)\)/.exec(tr.getAttribute('onclick') || '');
        if (m && d[2] && txt(d[2]).toUpperCase() === String(code).toUpperCase()) {
          info = { id: m[1], name: d[3] ? txt(d[3]) : '', credits: d[4] ? txt(d[4]) : '' };
        }
      });
      if (!info) throw new Error('Không tìm thấy môn ' + code + ' trong đợt đang mở (mở trang Hiệu chỉnh môn học rồi thử lại)');
      return post('getThongTinNhomLopMonHoc', { monHocId: info.id });
    }).then(function (h) {
      var t = dom(h).querySelector('table[id^="tkbLT"]');
      return { code: code, name: info.name, credits: info.credits, groups: t ? parseGroups(t) : [] };
    });
  }

  function mergeWithRegistered(rc, c) {
    var have = {};
    c.groups.forEach(function (g) {
      g.registered = rc.groups.some(function (x) { return x.group === g.group; });
      have[g.group] = 1;
    });
    rc.groups.forEach(function (g) { if (!have[g.group]) c.groups.push(g); });
    return { code: rc.code, name: rc.name, credits: rc.credits, groups: c.groups };
  }

  function collectAll(progress) {
    var out = [];
    return registeredList().then(function (reg) {
      var p = warm();
      reg.forEach(function (rc, i) {
        p = p.then(function () { progress('Đang lấy ' + rc.code + ' (' + (i + 1) + '/' + reg.length + ')'); return fetchCourse(rc.code); })
          .then(function (c) { out.push(mergeWithRegistered(rc, c)); },
                function (e) { out.push({ code: rc.code, name: rc.name, credits: rc.credits, groups: rc.groups, error: msg(e) }); })
          .then(function () { return sleep(GAP_MS); });
      });
      return p.then(function () { return out; });
    });
  }

  var queue = Promise.resolve();
  function enqueue(fn) { queue = queue.then(fn).catch(function () {}); return queue; }

  function cleanCodes(list) {
    if (!Array.isArray(list)) return [];
    var seen = {}, out = [];
    list.forEach(function (c) {
      c = String(c).trim().toUpperCase();
      if (/^[A-Z0-9]{3,10}$/.test(c) && !seen[c]) { seen[c] = 1; out.push(c); }
    });
    return out.slice(0, MAX_CODES);
  }

  /* ---------- hộp trạng thái ---------- */
  var box = document.createElement('div');
  box.style.cssText = 'position:fixed;top:12px;right:12px;z-index:2147483647;width:270px;padding:10px 12px;background:#fff;color:#111;border:2px solid #1a73e8;border-radius:8px;font:13px/1.4 Arial,sans-serif;box-shadow:0 2px 12px rgba(0,0,0,.35)';
  var title = document.createElement('b');
  title.textContent = 'MyBK \u2192 Tool xếp lịch';
  var status = document.createElement('div');
  status.style.margin = '6px 0';
  function say(t) { status.textContent = t; }
  function button(label, fn) {
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    b.style.cssText = 'margin:2px 4px 0 0;padding:3px 8px;cursor:pointer';
    b.onclick = fn;
    return b;
  }

  function openTool() {
    if (!TOOL_URL) return;
    var w = window.open(TOOL_URL, 'mybk_tool');
    if (!w) say('Trình duyệt đã chặn cửa sổ mới. Hãy cho phép popup rồi bấm "Mở tool".');
  }

  function downloadJson() {
    say('Đang lấy dữ liệu...');
    enqueue(function () {
      return collectAll(say).then(function (courses) {
        var data = { ns: NS, version: 1, capturedAt: new Date().toISOString(), courses: courses };
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
        a.download = 'mybk-lich-hoc.json';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
        say('Xong ' + courses.length + ' môn. File JSON đã được tải về.');
      }).catch(function (e) { say('Lỗi: ' + msg(e)); });
    });
  }

  function close() {
    window.removeEventListener('message', onMessage);
    box.remove();
    delete window[KEY];
  }

  /* ---------- nhận lệnh từ tool ---------- */
  function onMessage(e) {
    var d = e.data;
    if (e.origin !== TOOL_ORIGIN || !d || typeof d !== 'object' || d.ns !== NS || !e.source) return;
    function send(m) { m.ns = NS; m.id = d.id; try { e.source.postMessage(m, TOOL_ORIGIN); } catch (x) {} }

    if (d.type === 'hello') {
      send({ type: 'ready', version: 1, hasDot: !!dotId() });
    } else if (d.type === 'registered') {
      enqueue(function () {
        say('Tool đang lấy danh sách môn đã đăng ký...');
        return registeredList().then(function (c) { send({ type: 'registered', courses: c }); say('Đã gửi ' + c.length + ' môn đã đăng ký cho tool.'); })
          .catch(function (x) { send({ type: 'error', message: msg(x) }); say('Lỗi: ' + msg(x)); });
      });
    } else if (d.type === 'courses') {
      var codes = cleanCodes(d.codes);
      if (!codes.length) { send({ type: 'error', message: 'Danh sách mã môn rỗng hoặc không hợp lệ' }); return; }
      enqueue(function () {
        var p = warm();
        codes.forEach(function (code, i) {
          p = p.then(function () { say('Tool đang lấy ' + code + ' (' + (i + 1) + '/' + codes.length + ')'); return fetchCourse(code); })
            .then(function (c) { send({ type: 'course', code: code, course: c }); },
                  function (x) { send({ type: 'course-error', code: code, message: msg(x) }); })
            .then(function () { return sleep(GAP_MS); });
        });
        return p.then(function () { send({ type: 'done' }); say('Đã gửi xong ' + codes.length + ' môn cho tool.'); },
                      function (x) { send({ type: 'error', message: msg(x) }); });
      });
    }
  }

  box.appendChild(title);
  box.appendChild(status);
  if (TOOL_URL) box.appendChild(button('Mở tool', openTool));
  box.appendChild(button('Tải file JSON', downloadJson));
  box.appendChild(button('Đóng', close));
  document.body.appendChild(box);
  if (TOOL_ORIGIN) window.addEventListener('message', onMessage);
  window[KEY] = { open: openTool };

  say(!dotId()
    ? 'Chưa thấy đợt đăng ký. Hãy vào Đăng ký môn học \u2192 Hiệu chỉnh môn học rồi bấm lại.'
    : TOOL_URL
      ? 'Sẵn sàng. Giữ tab MyBK này mở trong lúc dùng tool.'
      : 'Sẵn sàng. Bấm "Tải file JSON" để lưu lịch học, rồi nạp file đó vào tool.');
  openTool();
})();
