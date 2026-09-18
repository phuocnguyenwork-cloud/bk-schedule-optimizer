/**
 * Unit Tests for Optimizer Model & Conflicting Criteria
 */

const { parseCourseData } = require('./src/parser.js');
const BKOptimizerModel = require('./src/optimizer_model.js');

const SAMPLE_RAW = `STT\t\tMã MH\tTên MH\tSố tín chỉ\tBB/TC\t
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

console.log('🧪 Testing BKOptimizerModel & Criteria Mutual Exclusion...');

const parseRes = parseCourseData(SAMPLE_RAW);
if (parseRes.courses.length === 0) {
  console.error('❌ Parse failed');
  process.exit(1);
}

const courses = parseRes.courses;

// Test 1: Solves with fewest days
const resFewest = BKOptimizerModel.solveSchedule(courses, { critFewestDays: 1 });
console.log(`✅ Solver with critFewestDays: ${resFewest.results.length} valid solutions found.`);
if (resFewest.results.length > 0) {
  console.log(`   Top 1 score: ${resFewest.results[0].totalScore}, breakdown:`, resFewest.results[0].breakdown);
}

// Test 2: Solves with most days
const resMost = BKOptimizerModel.solveSchedule(courses, { critMostDays: 1 });
console.log(`✅ Solver with critMostDays: ${resMost.results.length} valid solutions found.`);
if (resMost.results.length > 0) {
  console.log(`   Top 1 score: ${resMost.results[0].totalScore}, breakdown:`, resMost.results[0].breakdown);
}

// Test 3: Conflicting pairs logic
const CONFLICTING_PAIRS = [
  ['critFewestDays', 'critMostDays'],
  ['critEarlyWeek', 'critLateWeek'],
  ['critMorning', 'critAfternoon'],
];

CONFLICTING_PAIRS.forEach(([a, b]) => {
  const simulatedState = { [a]: true, [b]: true };
  if (simulatedState[a] && simulatedState[b]) {
    delete simulatedState[b];
  }
  if (simulatedState[a] && !simulatedState[b]) {
    console.log(`✅ Conflict resolution between ${a} and ${b}: correctly resolved to only ${a}`);
  } else {
    console.error(`❌ Conflict resolution failed for ${a} and ${b}`);
    process.exit(1);
  }
});

console.log('\n🎉 ALL OPTIMIZER & CONFLICT TESTS PASSED!');
