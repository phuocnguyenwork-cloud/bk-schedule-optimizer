/**
 * Unit test cho bộ chuyển đổi dữ liệu MyBK (src/mybk-import.js)
 *
 * Dữ liệu đầu vào mô phỏng đúng định dạng mà nút bookmarklet gửi về (xem bridge/mybk-bridge.src.js).
 * Kết quả đầu ra phải khớp mô hình của parser.js để optimizer_model.js dùng được ngay.
 */
const { convertCourses, dayToNumber, weeksToRaw } = require('./src/mybk-import.js');
const { parseWeeks } = require('./src/parser.js');
const BKOptimizerModel = require('./src/optimizer_model.js');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    passed++;
    console.log(`  ✅ ${message}`);
  } else {
    failed++;
    console.error(`  ❌ ${message}`);
  }
}

function assertArrayEqual(actual, expected, message) {
  const eq = JSON.stringify(actual) === JSON.stringify(expected);
  if (!eq) {
    console.error(`     Expected: ${JSON.stringify(expected)}`);
    console.error(`     Actual:   ${JSON.stringify(actual)}`);
  }
  assert(eq, message);
}

// Dữ liệu giả lập đúng định dạng bridge (các trường snake_case)
const WEEKS_1_16 = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16];

function session(day, periods, room = 'B1-101', campus = '1', weeks = WEEKS_1_16) {
  return { day, periods, room, campus, lab_or_exercise: '', weeks };
}

function group(code, sessions, extra = {}) {
  return {
    group: code, enrolled: 30, capacity: 40, lang: 'V',
    lecture_group: code.split('_')[0], lecturer: 'GV A',
    exercise_group: code.split('_')[1] || '', exercise_lecturer: '', lecture_capacity: 80,
    registered: false, sessions, ...extra,
  };
}

console.log('\n🧪 Test dayToNumber():');
assert(dayToNumber(3) === 3, 'Thứ 3 → 3');
assert(dayToNumber('Chủ nhật') === 8, 'Chủ nhật → 8');
assert(dayToNumber('CN') === 8, 'CN → 8');
assert(dayToNumber('Chưa biết') === null, '"Chưa biết" → null (chưa xếp lịch)');
assert(dayToNumber(1) === null, 'Giá trị ngoài 2..8 → null');

console.log('\n🧪 Test weeksToRaw() khớp parseWeeks() của parser:');
assertArrayEqual(parseWeeks(weeksToRaw(WEEKS_1_16)), WEEKS_1_16, 'Khứ hồi tuần 1-7, 9-16');
assertArrayEqual(parseWeeks(weeksToRaw([6, 10, 12, 14])), [6, 10, 12, 14], 'Khứ hồi tuần rời rạc');
assert(weeksToRaw([1, 2, 3, 6, 7, 8, 9, 11, 12]) === '123--6789-12', 'Chuỗi tuần: vị trí = số tuần, ký tự = hàng đơn vị');

console.log('\n🧪 Test convertCourses() – môn hợp lệ:');
const bridgeData = [{
  code: 'CO3135', name: 'Mạng máy tính', credits: '3.0',
  groups: [
    group('A01', [session(3, [5, 4])], { registered: true }),
    group('CC01', [session(2, [2, 3]), session(5, [8, 9], 'H6-101', '2')]),
    group('TN01_TN02', [session(7, [1, 2])], { exercise_group: 'TN02', exercise_lecturer: 'GV B' }),
  ],
}];
const r1 = convertCourses(bridgeData);
assert(r1.courses.length === 1 && r1.warnings.length === 0, 'Không cảnh báo, 1 môn');
const c = r1.courses[0];
assert(c.code === 'CO3135' && c.name === 'Mạng máy tính', 'Mã và tên môn');
assert(c.credits === 3 && typeof c.credits === 'number', 'credits là số (3), không phải chuỗi "3.0"');
assert(c.classGroups.length === 3, '3 nhóm lớp');
const a01 = c.classGroups[0];
assert(a01.groupCode === 'A01' && a01.enrolled === 30 && a01.capacity === 40, 'Nhóm A01: mã và sĩ số');
assert(a01.theoryGroup === 'A01' && a01.theoryCapacity === 80, 'Nhóm A01: nhóm LT và sĩ số LT');
assert(a01.registered === true, 'Nhóm A01: giữ cờ registered');
assertArrayEqual(a01.schedules[0].periods, [4, 5], 'Tiết được sắp xếp tăng dần');
assert(a01.schedules[0].dayOfWeek === 3 && a01.schedules[0].dayLabel === 'Thứ 3', 'dayOfWeek và dayLabel');
assert(a01.schedules[0].campus === '1' && a01.schedules[0].room === 'B1-101', 'Cơ sở và phòng');
assertArrayEqual(a01.schedules[0].weeks, WEEKS_1_16, 'Tuần học');
const tn = c.classGroups[2];
assert(tn.theoryGroup === 'TN01' && tn.practiceGroup === 'TN02' && tn.practiceInstructor === 'GV B', 'Nhóm TN01_TN02: tách LT/BT và giảng viên BT');
assert(c.classGroups[1].schedules[1].campus === '2', 'Nhóm CC01: buổi 2 ở cơ sở 2');

console.log('\n🧪 Test convertCourses() – dữ liệu thiếu / không hợp lệ:');
const r2 = convertCourses([
  { code: 'CO3107', name: 'TN Mạng', credits: '1.0', groups: [group('TN01', [session('Chưa biết', [])])] },
  { code: 'CO3000', name: 'Có nhóm chưa xếp', credits: '2.0', groups: [group('A01', [session('Chưa biết', [])]), group('A02', [session(4, [1, 2])])] },
  { code: '../etc', name: 'Mã lạ', credits: '1', groups: [group('A01', [session(2, [1])])] },
  { code: 'CO3001', name: 'Nhóm độc hại', credits: '1', groups: [group("CC01');alert(1);('", [session(2, [1])]), group('A01', [session(2, [1])])] },
  { code: 'CO3002', name: 'Lỗi mạng', credits: '', groups: [], error: 'Không tìm thấy môn CO3002' },
  { code: 'CO3003', name: 'Chủ nhật', credits: '2', groups: [group('A01', [session('Chủ nhật', [1, 2])])] },
]);
const codes = r2.courses.map((x) => x.code);
assert(!codes.includes('CO3107'), 'Môn chỉ có nhóm chưa xếp lịch → không thêm');
assert(r2.warnings.some((w) => w.includes('CO3107') && w.includes('chưa có lịch')), 'Có cảnh báo cho CO3107');
const co3000 = r2.courses.find((x) => x.code === 'CO3000');
assertArrayEqual(co3000.classGroups.map((g) => g.groupCode), ['A02'], 'Môn có 2 nhóm, chỉ giữ nhóm có lịch (A02)');
assert(!codes.includes('../etc') && r2.warnings.some((w) => w.includes('mã lạ')), 'Mã môn lạ bị loại, có cảnh báo');
const co3001 = r2.courses.find((x) => x.code === 'CO3001');
assertArrayEqual(co3001.classGroups.map((g) => g.groupCode), ['A01'], 'Nhóm có mã độc hại bị loại (mã nhóm đi vào onclick)');
assert(!codes.includes('CO3002') && r2.warnings.some((w) => w.includes('Không tìm thấy môn CO3002')), 'Môn lỗi: không thêm, báo lỗi gốc');
assert(r2.courses.find((x) => x.code === 'CO3003').classGroups[0].schedules[0].dayOfWeek === 8, 'Lịch Chủ nhật → dayOfWeek = 8');
assert(convertCourses(null).courses.length === 0, 'Đầu vào null không gây lỗi');

console.log('\n🧪 Test kết hợp với solver của optimizer_model.js:');
const solvable = convertCourses([
  { code: 'CO1001', name: 'Môn 1', credits: '3.0', groups: [group('A01', [session(2, [1, 2, 3])]), group('A02', [session(3, [1, 2, 3])])] },
  { code: 'CO1002', name: 'Môn 2', credits: '3.0', groups: [group('A01', [session(2, [1, 2, 3])]), group('A02', [session(4, [1, 2, 3])])] },
]).courses;
const solved = BKOptimizerModel.solveSchedule(solvable, { critFewestDays: 1 });
assert(solved.results.length > 0, `Solver tìm được lịch hợp lệ (${solved.results.length} phương án)`);

const conflicting = convertCourses([
  { code: 'CO2001', name: 'Môn 1', credits: '3.0', groups: [group('A01', [session(2, [1, 2, 3])])] },
  { code: 'CO2002', name: 'Môn 2', credits: '3.0', groups: [group('A01', [session(2, [3, 4, 5])])] },
]).courses;
const none = BKOptimizerModel.solveSchedule(conflicting, { critFewestDays: 1 });
assert(none.results.length === 0, 'Hai môn trùng tiết 3 cùng thứ/tuần → solver báo không có lịch hợp lệ');

console.log('\n═══════════════════════════════════════════');
console.log(`📊 TỔNG KẾT (mybk-import): ${passed} passed, ${failed} failed, ${passed + failed} total`);
console.log('═══════════════════════════════════════════');

process.exit(failed > 0 ? 1 : 0);
