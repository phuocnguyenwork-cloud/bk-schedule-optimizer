/*
 * mybk-client.js - dùng trong TOOL WEB của bạn để nhận dữ liệu từ bookmarklet.
 *
 *   const bridge = await MyBKBridge.connect();
 *   const registered = await bridge.registered();                    // môn đã đăng ký + nhóm đang giữ
 *   const results = await bridge.courses(['CO3135', 'CO3117'], r => console.log(r)); // mọi nhóm lớp
 *   const all = await bridge.all();                                  // 2 bước trên gộp lại
 *
 * Dữ liệu đến từ trang khác nên luôn được làm sạch (sanitize) trước khi trả cho bạn.
 * Khi hiển thị, hãy dùng textContent, KHÔNG dùng innerHTML.
 */
(function (root) {
  'use strict';
  var MYBK_ORIGIN = 'https://mybk.hcmut.edu.vn';
  var NS = 'mybk-bridge';

  function str(v) { return typeof v === 'string' ? v.slice(0, 300) : ''; }
  function int(v) { return typeof v === 'number' && isFinite(v) ? Math.trunc(v) : null; }
  function intList(v) { return Array.isArray(v) ? v.map(int).filter(function (x) { return x !== null; }).slice(0, 40) : []; }

  function sanitizeSession(s) {
    s = s || {};
    return {
      day: typeof s.day === 'number' ? int(s.day) : str(s.day),
      periods: intList(s.periods), room: str(s.room), campus: str(s.campus),
      lab_or_exercise: str(s.lab_or_exercise), weeks: intList(s.weeks)
    };
  }
  function sanitizeGroup(g) {
    g = g || {};
    return {
      group: str(g.group), enrolled: int(g.enrolled), capacity: int(g.capacity), lang: str(g.lang),
      lecture_group: str(g.lecture_group), lecturer: str(g.lecturer), exercise_group: str(g.exercise_group),
      exercise_lecturer: str(g.exercise_lecturer), lecture_capacity: int(g.lecture_capacity),
      registered: g.registered === true,
      sessions: (Array.isArray(g.sessions) ? g.sessions : []).slice(0, 20).map(sanitizeSession)
    };
  }
  function sanitizeCourse(c) {
    c = c || {};
    var out = {
      code: str(c.code), name: str(c.name), credits: str(c.credits),
      groups: (Array.isArray(c.groups) ? c.groups : []).slice(0, 200).map(sanitizeGroup)
    };
    if (c.error) out.error = str(c.error);
    return out;
  }

  function merge(reg, found) {
    if (!found || found.error) {
      return { code: reg.code, name: reg.name, credits: reg.credits, groups: reg.groups, error: found ? found.error : 'Không có dữ liệu' };
    }
    var c = found.course, have = {};
    c.groups.forEach(function (g) {
      g.registered = reg.groups.some(function (x) { return x.group === g.group; });
      have[g.group] = 1;
    });
    reg.groups.forEach(function (g) { if (!have[g.group]) c.groups.push(g); });
    return { code: reg.code, name: reg.name || c.name, credits: reg.credits || c.credits, groups: c.groups };
  }

  function connect(options) {
    options = options || {};
    return new Promise(function (resolve, reject) {
      var opener = window.opener;
      if (!opener || opener.closed) { reject(new Error('NO_OPENER')); return; }

      var pending = {}, seq = 0, poll, timer;

      function send(m) { m.ns = NS; opener.postMessage(m, MYBK_ORIGIN); }

      window.addEventListener('message', function (e) {
        var d = e.data;
        if (e.origin !== MYBK_ORIGIN || e.source !== opener || !d || d.ns !== NS) return;
        if (d.type === 'ready' && !api) { clearInterval(poll); clearTimeout(timer); api = makeApi(d); resolve(api); return; }
        if (pending[d.id]) pending[d.id](d);
      });

      function makeError(code, message) {
        var err = new Error(message);
        err.code = code;
        return err;
      }

      function rejectAllPending(err) {
        Object.keys(pending).forEach(function (k) {
          var fn = pending[k];
          delete pending[k];
          if (fn && fn.abort) fn.abort(err);
        });
      }

      function request(msg, onMessage, timeoutMs) {
        var limit = typeof timeoutMs === 'number' ? timeoutMs : 0;
        return new Promise(function (res, rej) {
          if (!opener || opener.closed) {
            rej(makeError('DISCONNECTED', 'Mất kết nối tới trang MyBK. Hãy reset trang MyBK và nhấn bookmarklet lại.'));
            return;
          }
          var id = 'r' + (++seq);
          msg.id = id;
          var reqTimer = null;

          function cleanup() {
            if (reqTimer) { clearTimeout(reqTimer); reqTimer = null; }
            delete pending[id];
          }

          function armTimer() {
            if (reqTimer) clearTimeout(reqTimer);
            reqTimer = null;
            if (limit <= 0) return;
            reqTimer = setTimeout(function () {
              cleanup();
              rej(makeError('REQUEST_TIMEOUT', 'Yêu cầu tới MyBK đã hết thời gian chờ. Hãy reset trang MyBK và nhấn bookmarklet lại.'));
            }, limit);
          }

          var handler = function (d) {
            var r;
            try { r = onMessage(d); } catch (x) { cleanup(); rej(x); return; }
            if (d.type === 'error') { cleanup(); rej(new Error(str(d.message) || 'Lỗi từ MyBK')); }
            else if (r && r.done) { cleanup(); res(r.value); }
            else { armTimer(); }
          };
          handler.abort = function (err) {
            cleanup();
            rej(err);
          };

          pending[id] = handler;
          armTimer();
          try {
            send(msg);
          } catch (x) {
            cleanup();
            rej(makeError('DISCONNECTED', 'Không gửi được yêu cầu tới MyBK. Hãy reset trang MyBK và nhấn bookmarklet lại.'));
          }
        });
      }

      function makeApi(ready) {
        var reqTimeout = typeof options.requestTimeoutMs === 'number' ? options.requestTimeoutMs : 0;
        var self = {
          hasDot: ready.hasDot === true,
          registered: function () {
            return request({ type: 'registered' }, function (d) {
              if (d.type === 'registered') return { done: true, value: (Array.isArray(d.courses) ? d.courses : []).map(sanitizeCourse) };
            }, reqTimeout);
          },
          courses: function (codes, onCourse) {
            var results = [];
            return request({ type: 'courses', codes: codes }, function (d) {
              var r = null;
              if (d.type === 'course') r = { code: str(d.code), course: sanitizeCourse(d.course) };
              else if (d.type === 'course-error') r = { code: str(d.code), error: str(d.message) };
              if (r) { results.push(r); if (onCourse) onCourse(r); }
              if (d.type === 'done') return { done: true, value: results };
            }, reqTimeout);
          },
          all: function (onCourse) {
            return self.registered().then(function (reg) {
              return self.courses(reg.map(function (c) { return c.code; }), onCourse).then(function (res) {
                return reg.map(function (rc) {
                  return merge(rc, res.filter(function (x) { return x.code.toUpperCase() === rc.code.toUpperCase(); })[0]);
                });
              });
            });
          }
        };
        var watch = setInterval(function () {
          if (opener.closed) {
            clearInterval(watch);
            rejectAllPending(makeError('DISCONNECTED', 'Tab MyBK đã đóng hoặc mất kết nối. Hãy reset MyBK và nhấn bookmarklet lại.'));
            if (options.onDisconnect) options.onDisconnect();
          }
        }, 1000);
        return self;
      }

      var api = null;
      send({ type: 'hello', id: 'hello' });
      poll = setInterval(function () { send({ type: 'hello', id: 'hello' }); }, 500);
      timer = setTimeout(function () {
        clearInterval(poll);
        reject(new Error('TIMEOUT'));
      }, options.timeoutMs || 15000);
    });
  }

  /* Nhận file JSON do nút "Tải file JSON" của bookmarklet tạo ra (phương án dự phòng). */
  function parseFile(text) {
    var d = JSON.parse(text);
    if (!d || d.ns !== NS || !Array.isArray(d.courses)) throw new Error('Không phải file của MyBK Bridge');
    return d.courses.map(sanitizeCourse);
  }

  root.MyBKBridge = { connect: connect, parseFile: parseFile };
})(window);
