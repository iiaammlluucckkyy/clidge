/**
 * CLIDGE v2.0 Automated Verification Suite
 * Tests: Red-Zone Enter/Exit (circle + polygon), Time Windows + Grace Period + Timezones,
 * Campus Boundary (left_campus), Off-Location Statuses, Speed Filter & Smoothing,
 * Location Timeline & End-of-Session Report (demo exclusion), Multi-College Isolation,
 * Firestore Rules, and Server-Side Faculty Key Handler.
 */

import fs from 'fs';
import path from 'path';
import { TRACKING } from '../src/config/tracking.js';
import {
  isPointInPolygon,
  matchCampusZone,
  getCampusLandmark
} from '../src/data/campusZones.js';
import {
  checkPointVsZone,
  checkAllowedWindow,
  createBreachTracker,
  createCampusBoundaryTracker,
  evaluateStudentFixAgainstZones
} from '../src/services/breachDetector.js';
import {
  filterSpeedJump,
  smoothStationaryFixes
} from '../src/services/locationFilters.js';
import {
  maybeRecordHistoryPoint,
  buildStudentTimeline,
  formatTimelineText,
  generateSessionReport,
  recordParticipantJoin,
  fetchSessionParticipants,
  fetchStudentHistory
} from '../src/services/reportService.js';
import { createAlert, fetchSessionAlerts, acknowledgeAlert } from '../src/services/alertService.js';
import { createCollegeZone, fetchCollegeZones } from '../src/services/zoneService.js';
import { startLocationSession, validateSessionForStudent } from '../src/services/sessionService.js';
import { registerAccount } from '../src/services/authService.js';

// Dummy value for Node tests only. Real keys are never stored in the repository.
process.env.FACULTY_ACCESS_KEY = 'TEST-ONLY-FACULTY-KEY';

// Clean in-memory localStorage mock for Node
const store = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
  }
});

let passed = 0;
let failed = 0;
const assert = (cond, label) => {
  if (cond) {
    console.log(`  ✅ PASS: ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${label}`);
    failed++;
  }
};

async function run() {
  console.log('🧪 Running CLIDGE v2.0 Comprehensive Feature & Security Tests...\n');

  // ── 1. Polygon Matching & Circle Accuracy Check ───────────────────────────
  console.log('--- 1. Polygon Matching & Accuracy Ratio ---');
  const squarePoly = [
    { lat: 11.4440, lng: 78.2250 },
    { lat: 11.4450, lng: 78.2250 },
    { lat: 11.4450, lng: 78.2260 },
    { lat: 11.4440, lng: 78.2260 }
  ];
  assert(isPointInPolygon(11.4445, 78.2255, squarePoly) === true, 'Point strictly inside polygon returns true');
  assert(isPointInPolygon(11.4460, 78.2255, squarePoly) === false, 'Point outside polygon returns false');

  const circleRedZone = {
    id: 'rz-canteen',
    name: 'Restricted Canteen',
    zoneType: 'circle',
    isRedZone: true,
    latitude: 11.4450,
    longitude: 78.2260,
    radius: 40
  };
  assert(checkPointVsZone(11.4450, 78.2260, 8, circleRedZone) === 'inside', 'Sharp center fix is confirmed inside');
  assert(checkPointVsZone(11.4450, 78.2260, 75, circleRedZone) === 'possible', 'Wide accuracy circle mostly outside zone is marked "possible"');
  assert(checkPointVsZone(11.4500, 78.2300, 8, circleRedZone) === 'outside', 'Far coordinate is marked outside');

  const polyRedZone = {
    id: 'rz-lab-poly',
    name: 'Server Lab',
    zoneType: 'polygon',
    isRedZone: true,
    polygonPoints: squarePoly
  };
  const polyLandmark = getCampusLandmark(11.4445, 78.2255, [polyRedZone]);
  assert(polyLandmark.isInside && polyLandmark.landmark === 'Server Lab', 'getCampusLandmark resolves polygon zones cleanly');

  // ── 2. Red-Zone Enter / Exit + Jitter Protection ──────────────────────────
  console.log('\n--- 2. Red-Zone Enter/Exit & Anti-Jitter Logic ---');
  const tracker = createBreachTracker(circleRedZone, { consecutiveFixes: 2, minDurationMs: 20000 });
  const t0 = Date.UTC(2026, 10, 28, 4, 0, 0);

  // Fix 1 inside: should NOT immediately trigger breach
  const r1 = tracker.update({ lat: 11.4450, lng: 78.2260, accuracy: 8, timestamp: t0 });
  assert(r1 === null, 'Single fix inside does NOT falsely trigger breach');

  // Step outside before confirmation: must reset enteredAt cleanly
  const rOut = tracker.update({ lat: 11.4500, lng: 78.2300, accuracy: 8, timestamp: t0 + 5000 });
  assert(rOut === null && tracker.getEnteredAt() === null, 'Unconfirmed entry clears enteredAt upon stepping outside');

  // Re-enter with 2 consecutive fixes -> confirms 'enter'
  tracker.update({ lat: 11.4450, lng: 78.2260, accuracy: 8, timestamp: t0 + 60000 });
  const rEnter = tracker.update({ lat: 11.4450, lng: 78.2260, accuracy: 8, timestamp: t0 + 65000 });
  assert(rEnter?.type === 'enter', 'Two consecutive accepted fixes inside confirms "enter" breach');
  assert(tracker.isCurrentlyInside() === true, 'Tracker reports currently inside red zone');

  // Exit requires 2 consecutive outside fixes -> returns durationMs
  const rExit1 = tracker.update({ lat: 11.4500, lng: 78.2300, accuracy: 8, timestamp: t0 + 180000 });
  assert(rExit1 === null, 'Single GPS outlier outside does not prematurely exit breach');
  const rExit2 = tracker.update({ lat: 11.4500, lng: 78.2300, accuracy: 8, timestamp: t0 + 185000 });
  assert(rExit2?.type === 'exit' && rExit2.durationMs === 125000, `Confirmed exit emits "exit" with exact durationMs (${rExit2?.durationMs})`);

  // Duration-based breach (1 fix lingering >= 20s later still inside)
  const durationTracker = createBreachTracker(circleRedZone, { consecutiveFixes: 3, minDurationMs: 20000 });
  durationTracker.update({ lat: 11.4450, lng: 78.2260, accuracy: 8, timestamp: t0 });
  const rDurEnter = durationTracker.update({ lat: 11.4450, lng: 78.2260, accuracy: 8, timestamp: t0 + 21000 });
  assert(rDurEnter?.type === 'enter', 'Remaining inside >= 20s confirms breach even below consecutive-fix count');

  // ── 3. Time-Allowed Windows, Grace Period & Timezones ─────────────────────
  console.log('\n--- 3. Time-Allowed Windows, Grace Period & Timezones ---');
  // 2026-11-30 is Monday. IST (UTC+5:30): 07:15 UTC = 12:45 IST
  const lunchWindows = [
    { label: 'Lunch Break', startHour: 12, startMin: 30, endHour: 13, endMin: 30, days: ['Mon', 'Wed'] }
  ];
  const insideLunchUtc = new Date(Date.UTC(2026, 10, 30, 7, 15, 0)); // Mon 12:45 IST | Mon 02:15 EST
  const istCheck = checkAllowedWindow(lunchWindows, 'Asia/Kolkata', 5, insideLunchUtc);
  const nyCheck = checkAllowedWindow(lunchWindows, 'America/New_York', 5, insideLunchUtc);
  assert(istCheck.isAllowed === true && istCheck.windowLabel === 'Lunch Break', 'Allowed window matches in college timezone (IST)');
  assert(nyCheck.isAllowed === false, 'Same UTC moment is outside window in America/New_York timezone');

  // Tuesday check (day filter blocks Tue: Dec 1, 2026 is Tuesday)
  const tuesdaySameTime = new Date(Date.UTC(2026, 11, 1, 7, 15, 0));
  const tueCheck = checkAllowedWindow(lunchWindows, 'Asia/Kolkata', 5, tuesdaySameTime);
  assert(tueCheck.isAllowed === false, 'Day-of-week chip excludes unlisted days (Tue excluded)');

  // Grace period test: Student enters during allowed window (13:20 IST = 07:50 UTC),
  // stays into grace period (13:32 IST = 08:02 UTC -> NO alert),
  // stays after grace ends (13:36 IST = 08:06 UTC -> 'still_inside' alert!)
  const canteenZone = {
    ...circleRedZone,
    allowedWindows: lunchWindows,
    gracePeriodMinutes: 5
  };
  const winTracker = createBreachTracker(canteenZone, { consecutiveFixes: 2 });
  const tDuring = Date.UTC(2026, 10, 30, 7, 50, 0); // 13:20 IST
  const tGrace = Date.UTC(2026, 10, 30, 8, 2, 0);   // 13:32 IST (inside 5 min grace)
  const tExpired = Date.UTC(2026, 10, 30, 8, 6, 0); // 13:36 IST (past 5 min grace)

  const resDuring = winTracker.update({ lat: 11.4450, lng: 78.2260, accuracy: 8, timestamp: tDuring, timezone: 'Asia/Kolkata' });
  assert(resDuring?.type === 'allowed_visit', 'Entering red zone during allowed window logs allowed_visit (no alert)');

  const resGrace = winTracker.update({ lat: 11.4450, lng: 78.2260, accuracy: 8, timestamp: tGrace, timezone: 'Asia/Kolkata' });
  assert(resGrace === null, 'Inside grace period immediately after window ends suppresses false alert');

  const resExpired = winTracker.update({ lat: 11.4450, lng: 78.2260, accuracy: 8, timestamp: tExpired, timezone: 'Asia/Kolkata' });
  assert(resExpired?.type === 'still_inside', 'Still inside red zone after grace period triggers "still_inside" alert');

  // ── 4. Campus Boundary Exit Detection ─────────────────────────────────────
  console.log('\n--- 4. Campus Boundary Exit Detection ---');
  const campusBoundary = {
    id: 'campus-main',
    name: 'Campus Boundary',
    isCampusBoundary: true,
    zoneCategory: 'campus_boundary',
    zoneType: 'polygon',
    polygonPoints: squarePoly
  };
  const boundaryTracker = createCampusBoundaryTracker(campusBoundary, { consecutiveOutsideFixes: 2 });
  assert(boundaryTracker.update({ lat: 11.4445, lng: 78.2255, accuracy: 8 }) === null, 'Inside campus boundary triggers no alert');
  assert(boundaryTracker.update({ lat: 11.4490, lng: 78.2300, accuracy: 8 }) === null, 'Single outlier fix outside campus does not alert');
  const bExit = boundaryTracker.update({ lat: 11.4492, lng: 78.2305, accuracy: 8 });
  assert(bExit?.type === 'left_campus', 'Two consecutive fixes outside Campus Boundary triggers left_campus alert');

  // Verify matchCampusZone ignores campus boundary when labeling inner landmarks
  assert(matchCampusZone(11.4445, 78.2255, [campusBoundary]) === null, 'Campus boundary never masks building landmark lookup');

  // ── 5. Speed Jump Jitter Filter & Stationary Smoothing ────────────────────
  console.log('\n--- 5. GPS Speed Filter & Stationary Smoothing ---');
  const baseFix = { lat: 11.4450, lng: 78.2260, accuracy: 10, timestamp: 1000000 };
  const walkFix = { lat: 11.44508, lng: 78.2260, accuracy: 10, timestamp: 1005000 }; // ~8.9m in 5s = ~6.4 km/h
  const teleportFix = { lat: 11.4500, lng: 78.2260, accuracy: 12, timestamp: 1002000 }; // ~556m in 2s = ~1000 km/h
  assert(filterSpeedJump(baseFix, walkFix).accepted === true, 'Normal walking fix (< 50 km/h) accepted');
  assert(filterSpeedJump(baseFix, teleportFix).accepted === false, 'Impossible teleport jump (> 50 km/h) rejected');

  const stationaryBatch = [
    { lat: 11.44500, lng: 78.22600, accuracy: 10 },
    { lat: 11.44502, lng: 78.22602, accuracy: 10 },
    { lat: 11.44504, lng: 78.22604, accuracy: 5 }
  ];
  const smoothed = smoothStationaryFixes(stationaryBatch);
  assert(smoothed.smoothed === true && smoothed.lat > 11.44500 && smoothed.lat < 11.44504, 'Stationary fixes smoothed with accuracy weighting');

  // ── 6. History Write Budget, Timeline & End-of-Session Report ─────────────
  console.log('\n--- 6. History Write Throttling, Timeline & Session Report ---');
  const w1 = await maybeRecordHistoryPoint('SESS01', 'std-1', {
    lat: 11.4450, lng: 78.2260, accuracy: 8, placeName: 'Library', zone: 'Library', timestamp: '2026-11-28T09:02:00Z'
  });
  const w2 = await maybeRecordHistoryPoint('SESS01', 'std-1', {
    lat: 11.44501, lng: 78.22601, accuracy: 8, placeName: 'Library', zone: 'Library', timestamp: '2026-11-28T09:02:10Z' // <10m, same zone, <60s
  });
  const w3 = await maybeRecordHistoryPoint('SESS01', 'std-1', {
    lat: 11.4450, lng: 78.2260, accuracy: 8, placeName: 'Library', zone: 'Library', timestamp: '2026-11-28T09:03:05Z' // >60s heartbeat
  });
  const w4 = await maybeRecordHistoryPoint('SESS01', 'std-1', {
    lat: 11.4460, lng: 78.2270, accuracy: 8, placeName: 'Canteen', zone: 'Canteen', isRedZone: true, timestamp: '2026-11-28T09:05:00Z'
  });
  assert(w1 === true && w2 === false && w3 === true && w4 === true, 'History throttling writes only on initial, >10m/zone change, or 60s heartbeat');

  const histPts = [
    { zone: 'Library', placeName: 'Library', isRedZone: false, recordedAt: '2026-11-28T09:02:00.000Z' },
    { zone: 'Library', placeName: 'Library', isRedZone: false, recordedAt: '2026-11-28T09:40:00.000Z' },
    { zone: 'Canteen', placeName: 'Canteen', isRedZone: true, isAllowedVisit: false, recordedAt: '2026-11-28T09:41:00.000Z' },
    { zone: 'Canteen', placeName: 'Canteen', isRedZone: true, isAllowedVisit: false, recordedAt: '2026-11-28T09:55:00.000Z' }
  ];
  const timeline = buildStudentTimeline(histPts, new Set(['Canteen']));
  const timelineText = formatTimelineText(timeline);
  assert(timeline.length === 2, 'Timeline groups visits into 2 ordered segments');
  assert(timelineText.includes('Library') && timelineText.includes('Canteen RED ZONE'), `Timeline formatted cleanly: ${timelineText}`);

  const report = await generateSessionReport(
    {
      sessionCode: 'SESS01',
      title: 'Lab Check',
      facultyName: 'Prof. Test',
      collegeCode: 'COL01',
      createdAt: '2026-11-28T09:00:00.000Z',
      endedAt: '2026-11-28T10:00:00.000Z'
    },
    [
      { studentUid: 'std-1', name: 'Mugeshwaran S', rollNumber: '26CS100', department: 'CSE', year: 'III Year', joinedAt: '2026-11-28T09:02:00.000Z' },
      { studentUid: 'demo-preview-1', name: 'Demo Student 1', isDemo: true }
    ],
    [
      { id: 'a1', studentUid: 'std-1', type: 'enter', zoneName: 'Canteen' },
      { id: 'a2', studentUid: 'demo-preview-1', type: 'enter', isDemo: true }
    ],
    { 'std-1': histPts },
    [circleRedZone]
  );
  assert(report.totalStudents === 1, 'Demo students strictly excluded from report student count');
  assert(report.studentSummaries[0].redZoneViolations === 1, 'Report tallies red-zone violations per student');
  assert(report.totalAlerts === 1, 'Demo student alerts strictly excluded from report');

  // ── 7. Faculty-Side Combined Breach Evaluator & Multi-College Isolation ───
  console.log('\n--- 7. Multi-College Isolation & Firestore Security Rules ---');
  const fac1 = await registerAccount({
    name: 'Prof. One',
    email: 'fac1_v2@clidge.edu',
    password: 'Password@123',
    role: 'teacher',
    collegeName: 'Alpha College',
    facultyAccessKey: 'TEST-ONLY-FACULTY-KEY',
    timezone: 'Asia/Kolkata'
  });
  const fac2 = await registerAccount({
    name: 'Prof. Two',
    email: 'fac2_v2@clidge.edu',
    password: 'Password@123',
    role: 'teacher',
    collegeName: 'Beta College',
    facultyAccessKey: 'TEST-ONLY-FACULTY-KEY',
    timezone: 'Europe/London'
  });

  assert(fac1.collegeTimezone === 'Asia/Kolkata' && fac2.collegeTimezone === 'Europe/London', 'Colleges retain distinct configured timezones');

  const rz1 = await createCollegeZone({
    name: 'Alpha Server Room',
    latitude: 11.445,
    longitude: 78.226,
    radius: 40,
    isRedZone: true,
    zoneCategory: 'red_zone'
  }, fac1);
  assert((await fetchCollegeZones(fac2.collegeCode)).length === 0, 'College B sees 0 red zones from College A');

  const sess1 = await startLocationSession({ facultyUser: fac1, title: 'Morning Check', maxAccuracyMeters: 50 });
  const std2 = await registerAccount({
    name: 'Beta Student',
    email: 'std_beta_v2@clidge.edu',
    password: 'Password@123',
    role: 'student',
    collegeCode: fac2.collegeCode
  });
  try {
    await validateSessionForStudent(sess1.sessionCode, std2);
    assert(false, 'Cross-college student should fail');
  } catch (err) {
    assert(err.message.includes('another college'), 'Cross-college student blocked from Alpha session');
  }

  // Test evaluator pipeline
  const tMap = new Map();
  const bMap = new Map();
  const eval1 = evaluateStudentFixAgainstZones({
    student: { studentUid: 'std-a', latitude: 11.445, longitude: 78.226, accuracy: 8, updatedAt: new Date(t0).toISOString() },
    zones: [rz1],
    trackersMap: tMap,
    boundaryTrackersMap: bMap,
    timezone: fac1.collegeTimezone,
    sessionMaxAccuracy: 50
  });
  const eval2 = evaluateStudentFixAgainstZones({
    student: { studentUid: 'std-a', latitude: 11.445, longitude: 78.226, accuracy: 8, updatedAt: new Date(t0 + 5000).toISOString() },
    zones: [rz1],
    trackersMap: tMap,
    boundaryTrackersMap: bMap,
    timezone: fac1.collegeTimezone,
    sessionMaxAccuracy: 50
  });
  assert(eval1.events.length === 0 && eval2.events.length === 0, 'Faculty-side evaluator waits: no alert on the 2nd fix inside red zone');
  const eval3 = evaluateStudentFixAgainstZones({
    student: { studentUid: 'std-a', latitude: 11.445, longitude: 78.226, accuracy: 8, updatedAt: new Date(t0 + 10000).toISOString() },
    zones: [rz1],
    trackersMap: tMap,
    boundaryTrackersMap: bMap,
    timezone: fac1.collegeTimezone,
    sessionMaxAccuracy: 50
  });
  assert(eval3.events.some(e => e.type === 'enter'), 'Faculty-side evaluator triggers enter on 3rd fix inside red zone');

  // Verify alert CRUD & acknowledge
  const createdAl = await createAlert(sess1.sessionCode, {
    studentUid: 'std-a',
    studentName: 'Alpha Student',
    rollNumber: '26CS01',
    department: 'CSE',
    year: 'II Year',
    collegeCode: fac1.collegeCode,
    zoneId: rz1.id,
    zoneName: rz1.name,
    type: 'enter',
    lat: 11.445,
    lng: 78.226,
    accuracy: 8
  });
  await acknowledgeAlert(sess1.sessionCode, createdAl.id);
  const fetchedAlerts = await fetchSessionAlerts(sess1.sessionCode);
  assert(fetchedAlerts.length === 1 && fetchedAlerts[0].acknowledged === true, 'Alert created and acknowledged cleanly');

  // Firestore Rules structure assertions
  const rulesText = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  assert(rulesText.includes('match /alerts/{alertId}'), 'firestore.rules protects sessions/{code}/alerts');
  assert(rulesText.includes('match /history/{studentUid}'), 'firestore.rules protects sessions/{code}/history');
  assert(rulesText.includes('match /participants/{studentUid}'), 'firestore.rules protects sessions/{code}/participants');
  assert(rulesText.includes('match /report/{docId}'), 'firestore.rules protects sessions/{code}/report/{docId}');
  assert(rulesText.includes("userProfile().role == 'teacher'"), 'firestore.rules aligns role check with "teacher"');

  // ── 8. Faculty accounts are server-only ───────────────────────────────────
  console.log('\n--- 8. Faculty Signup Lockdown ---');
  assert(rulesText.includes("request.resource.data.role == 'student'"), 'firestore.rules lets clients create student profiles only');
  assert(fs.existsSync(path.resolve('api/register-faculty.js')), 'Server-side faculty registration endpoint exists');

  console.log(`\n========================================`);
  console.log(`🏁 V2.0 FEATURE SUITE: ${passed} Passed, ${failed} Failed`);
  console.log(`========================================\n`);
  if (failed > 0) process.exit(1);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
