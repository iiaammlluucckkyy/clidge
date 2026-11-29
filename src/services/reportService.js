/**
 * CLIDGE Session Report & Location History Service
 * Writes sparse student location history points and computes comprehensive end-of-session reports.
 *
 * Firestore paths:
 *   sessions/{code}/history/{studentUid}/points/{pointId}  — location timeline
 *   sessions/{code}/participants/{studentUid}              — join/leave/status
 *   sessions/{code}/report/summary                         — computed summary (4 segments)
 */

import {
  collection,
  doc,
  setDoc,
  getDoc,
  addDoc,
  getDocs,
  updateDoc,
  serverTimestamp,
  query,
  orderBy
} from 'firebase/firestore';
import { db, isLiveFirebase } from './authService.js';
import { TRACKING } from '../config/tracking.js';
import { calculateHaversineMeters } from '../data/campusZones.js';

const LOCAL_HISTORY_KEY = 'clidge_location_history_v1';
const LOCAL_PARTICIPANTS_KEY = 'clidge_participants_v1';
const LOCAL_REPORTS_KEY = 'clidge_session_reports_v1';

// ─── Local (Demo Mode) helpers ──────────────────────────────────────────────

const readLocalSessionMap = (key, sessionCode) => {
  try {
    const all = JSON.parse(localStorage.getItem(key) || '{}');
    return all?.[sessionCode] ?? {};
  } catch { return {}; }
};

const readLocal = (key, sessionCode, studentUid, fallback = []) => {
  try {
    const all = JSON.parse(localStorage.getItem(key) || '{}');
    return all?.[sessionCode]?.[studentUid] ?? fallback;
  } catch { return fallback; }
};

const saveLocal = (key, sessionCode, studentUid, data) => {
  try {
    const all = JSON.parse(localStorage.getItem(key) || '{}');
    if (!all[sessionCode]) all[sessionCode] = {};
    all[sessionCode][studentUid] = data;
    localStorage.setItem(key, JSON.stringify(all));
  } catch {}
};

// ─── Participant Tracking ───────────────────────────────────────────────────

/**
 * Record that a student joined a session.
 */
export const recordParticipantJoin = async (sessionCode, studentUser) => {
  if (!sessionCode || !studentUser?.uid) return;
  const cleanCode = sessionCode.trim().toUpperCase();
  const nowIso = new Date().toISOString();

  const existingLocal = readLocal(LOCAL_PARTICIPANTS_KEY, cleanCode, studentUser.uid, null);
  const payload = {
    studentUid: studentUser.uid,
    name: studentUser.name,
    email: studentUser.email || '',
    rollNumber: studentUser.registrationNumber || studentUser.rollNumber || '',
    department: studentUser.department || 'General',
    year: studentUser.year || 'Student',
    collegeCode: studentUser.collegeCode,
    joinedAt: existingLocal?.joinedAt || nowIso,
    leftAt: null,
    status: 'sharing',
    statusChanges: [...(existingLocal?.statusChanges || []), { status: 'joined', at: nowIso }],
    totalOfflineMs: existingLocal?.totalOfflineMs || 0,
    disconnects: existingLocal?.disconnects || 0,
    redZoneViolations: existingLocal?.redZoneViolations || 0,
    allowedVisits: existingLocal?.allowedVisits || 0,
    leftCampusEvents: existingLocal?.leftCampusEvents || 0
  };

  if (isLiveFirebase()) {
    try {
      const ref = doc(db, 'sessions', cleanCode, 'participants', studentUser.uid);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const prev = snap.data();
        await updateDoc(ref, {
          status: 'sharing',
          statusChanges: [...(prev.statusChanges || []), { status: 'rejoined', at: nowIso }]
        });
      } else {
        await setDoc(ref, { ...payload, joinedAtServer: serverTimestamp() });
      }
    } catch (err) { console.warn('recordParticipantJoin:', err.message); }
  }

  saveLocal(LOCAL_PARTICIPANTS_KEY, cleanCode, studentUser.uid, payload);
};

/**
 * Update a participant's status (stopped, gps_off, app_backgrounded, offline, sharing).
 */
export const updateParticipantStatus = async (sessionCode, studentUid, status, extra = {}) => {
  if (!sessionCode || !studentUid) return;
  const cleanCode = sessionCode.trim().toUpperCase();
  const nowIso = new Date().toISOString();
  const change = { status, at: nowIso, ...extra };

  if (isLiveFirebase()) {
    try {
      const ref = doc(db, 'sessions', cleanCode, 'participants', studentUid);
      const snap = await getDoc(ref);
      const prev = snap.exists() ? snap.data() : {};
      const changes = [...(prev.statusChanges || []), change];
      const updates = { status, statusChanges: changes };
      if (status === 'stopped' || status === 'left') updates.leftAt = nowIso;
      if (status === 'disconnected' || status === 'offline' || status === 'gps_off') {
        updates.disconnects = (prev.disconnects || 0) + 1;
      }
      if (extra.offlineMs) updates.totalOfflineMs = (prev.totalOfflineMs || 0) + extra.offlineMs;
      if (snap.exists()) {
        await updateDoc(ref, updates);
      } else {
        await setDoc(ref, { studentUid, ...updates }, { merge: true });
      }
    } catch (err) { console.warn('updateParticipantStatus:', err.message); }
  }

  const prevLocal = readLocal(LOCAL_PARTICIPANTS_KEY, cleanCode, studentUid, {});
  const nextLocal = {
    ...prevLocal,
    studentUid,
    status,
    statusChanges: [...(prevLocal.statusChanges || []), change],
    leftAt: status === 'stopped' || status === 'left' ? nowIso : prevLocal.leftAt,
    disconnects:
      status === 'disconnected' || status === 'offline' || status === 'gps_off'
        ? (prevLocal.disconnects || 0) + 1
        : (prevLocal.disconnects || 0),
    totalOfflineMs: (prevLocal.totalOfflineMs || 0) + (extra.offlineMs || 0)
  };
  saveLocal(LOCAL_PARTICIPANTS_KEY, cleanCode, studentUid, nextLocal);
};

// ─── Location History ───────────────────────────────────────────────────────

const _lastHistoryPoint = {};

/**
 * Write a history point ONLY when student moves >=10m, changes zone, or heartbeat (>=60s) elapses.
 */
export const maybeRecordHistoryPoint = async (sessionCode, studentUid, fix) => {
  if (!sessionCode || !studentUid || !fix) return false;
  const cleanCode = sessionCode.trim().toUpperCase();

  const key = `${cleanCode}_${studentUid}`;
  const last = _lastHistoryPoint[key];
  const now = Date.now();

  const { lat, lng, accuracy, placeName, zone, zoneId, isRedZone, isAllowedVisit, timestamp } = fix;
  const fixTime = timestamp ? new Date(timestamp).getTime() : now;

  let shouldWrite = false;

  if (!last) {
    shouldWrite = true;
  } else {
    const dist = calculateHaversineMeters(last.lat, last.lng, lat, lng) ?? 0;
    const heartbeat = fixTime - (last.timestamp || 0) >= TRACKING.HISTORY_HEARTBEAT_SECONDS * 1000;
    const zoneChanged = (last.zone || '') !== (zone || '');
    shouldWrite = dist >= TRACKING.HISTORY_MIN_MOVE_METERS || zoneChanged || heartbeat;
  }

  if (!shouldWrite) return false;

  _lastHistoryPoint[key] = { lat, lng, zone: zone || '', timestamp: fixTime };

  const point = {
    lat,
    lng,
    accuracy,
    placeName: placeName || null,
    zone: zone || null,
    zoneId: zoneId || null,
    isRedZone: Boolean(isRedZone),
    isAllowedVisit: Boolean(isAllowedVisit),
    recordedAt: new Date(fixTime).toISOString()
  };

  if (isLiveFirebase()) {
    try {
      await addDoc(
        collection(db, 'sessions', cleanCode, 'history', studentUid, 'points'),
        { ...point, recordedAtServer: serverTimestamp() }
      );
    } catch (err) { console.warn('History point write:', err.message); }
  }

  const local = readLocal(LOCAL_HISTORY_KEY, cleanCode, studentUid, []);
  local.push(point);
  saveLocal(LOCAL_HISTORY_KEY, cleanCode, studentUid, local.slice(-600));
  return true;
};

/**
 * Build an ordered timeline of places visited by one student from history points.
 * e.g. [{ place: 'Library', isRedZone: false, isAllowedVisit: false, entryTime, exitTime, durationMs }]
 */
export const buildStudentTimeline = (historyPoints = [], redZoneNamesSet = new Set()) => {
  if (!Array.isArray(historyPoints) || historyPoints.length === 0) return [];

  const sorted = [...historyPoints].sort(
    (a, b) => new Date(a.recordedAt || 0).getTime() - new Date(b.recordedAt || 0).getTime()
  );

  const timeline = [];
  for (const pt of sorted) {
    const placeLabel = pt.zone || pt.placeName || 'Transit / Off-zone';
    const isRed = Boolean(pt.isRedZone) || redZoneNamesSet.has(placeLabel);
    const ts = new Date(pt.recordedAt).getTime();
    const last = timeline[timeline.length - 1];

    if (last && last.place === placeLabel) {
      last.exitTime = pt.recordedAt;
      last.exitMs = ts;
      last.durationMs = Math.max(0, ts - last.entryMs);
      if (pt.isAllowedVisit) last.isAllowedVisit = true;
    } else {
      // Close out previous interval up to this arrival if helpful
      if (last) {
        last.exitTime = pt.recordedAt;
        last.exitMs = ts;
        last.durationMs = Math.max(0, ts - last.entryMs);
      }
      timeline.push({
        place: placeLabel,
        isRedZone: isRed,
        isAllowedVisit: Boolean(pt.isAllowedVisit),
        entryTime: pt.recordedAt,
        exitTime: pt.recordedAt,
        entryMs: ts,
        exitMs: ts,
        durationMs: 0
      });
    }
  }

  return timeline.map(({ entryMs, exitMs, ...rest }) => rest);
};

export const formatTimelineText = (timeline = []) => {
  if (!Array.isArray(timeline) || timeline.length === 0) return 'No location trail recorded';
  const fmtTime = (iso) => {
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    } catch { return '--:--'; }
  };
  return timeline
    .map(seg => {
      const mins = Math.max(1, Math.round((seg.durationMs || 0) / 60000));
      const tag = seg.isRedZone
        ? seg.isAllowedVisit
          ? ' (ALLOWED)'
          : ' RED ZONE'
        : '';
      return `${fmtTime(seg.entryTime)}–${fmtTime(seg.exitTime)} ${seg.place}${tag} (${mins} min)`;
    })
    .join(' → ');
};

// ─── End-of-Session Report ──────────────────────────────────────────────────

/**
 * Generate and save the comprehensive end-of-session report.
 * Demo students are NEVER accepted into real reports.
 */
export const generateSessionReport = async (
  session,
  participants = [],
  alerts = [],
  historyByStudent = {},
  zones = []
) => {
  if (!session?.sessionCode) return null;
  const cleanCode = session.sessionCode.trim().toUpperCase();
  const endTimeIso = session.endedAt || new Date().toISOString();
  const redZoneNames = new Set(zones.filter(z => z.isRedZone).map(z => z.name));

  // Strictly filter out any Demo preview records
  const realParticipants = participants.filter(p => !p.isDemo && !String(p.studentUid || '').startsWith('demo-'));
  const realAlerts = alerts.filter(a => !a.isDemo && !String(a.studentUid || '').startsWith('demo-'));

  const studentSummaries = realParticipants.map(p => {
    const uid = p.studentUid || p.id;
    const stdAlerts = realAlerts.filter(a => a.studentUid === uid);
    const stdHistory = historyByStudent[uid] || [];
    const timeline = buildStudentTimeline(stdHistory, redZoneNames);

    const redZoneViolations = stdAlerts.filter(a => a.type === 'enter' || a.type === 'still_inside').length;
    const leftCampusEvents = stdAlerts.filter(a => a.type === 'left_campus').length;
    const disconnects = Math.max(
      p.disconnects || 0,
      stdAlerts.filter(a => a.type === 'offline' || a.type === 'gps_off').length
    );

    const allowedVisits = stdHistory.filter(h => h.isAllowedVisit).length > 0
      ? timeline.filter(t => t.isRedZone && t.isAllowedVisit).length
      : (p.allowedVisits || 0);

    const joinMs = p.joinedAt ? new Date(p.joinedAt).getTime() : new Date(session.createdAt || endTimeIso).getTime();
    const leaveMs = p.leftAt ? new Date(p.leftAt).getTime() : new Date(endTimeIso).getTime();
    const totalOfflineMs = p.totalOfflineMs || disconnects * TRACKING.SIGNAL_LOST_SECONDS * 1000;
    const totalSharedMs = Math.max(0, leaveMs - joinMs - totalOfflineMs);

    return {
      studentUid: uid,
      name: p.name || 'Student',
      rollNumber: p.rollNumber || p.regNumber || '',
      department: p.department || 'General',
      year: p.year || 'Student',
      email: p.email || '',
      joinedAt: p.joinedAt || session.createdAt,
      leftAt: p.leftAt || endTimeIso,
      totalSharedMs,
      disconnects,
      totalOfflineMs,
      redZoneViolations,
      allowedVisits,
      leftCampusEvents,
      timeline,
      timelineText: formatTimelineText(timeline)
    };
  });

  const startMs = new Date(session.createdAt || endTimeIso).getTime();
  const endMs = new Date(endTimeIso).getTime();

  const report = {
    sessionCode: cleanCode,
    title: session.title || 'Campus Location Session',
    facultyName: session.facultyName || 'Faculty',
    collegeCode: session.collegeCode || '',
    collegeName: session.collegeName || '',
    startTime: session.createdAt || endTimeIso,
    endTime: endTimeIso,
    totalDurationMs: Math.max(0, endMs - startMs),
    totalStudents: studentSummaries.length,
    studentSummaries,
    alertsLog: realAlerts.slice(0, 300),
    totalAlerts: realAlerts.length,
    redZoneAlerts: realAlerts.filter(a => a.type === 'enter' || a.type === 'still_inside').length,
    offlineAlerts: realAlerts.filter(a => a.type === 'offline').length,
    leftCampusAlerts: realAlerts.filter(a => a.type === 'left_campus').length,
    generatedAt: new Date().toISOString()
  };

  if (isLiveFirebase()) {
    try {
      await setDoc(
        doc(db, 'sessions', cleanCode, 'report', 'summary'),
        { ...report, generatedAtServer: serverTimestamp() }
      );
    } catch (err) { console.warn('Report save:', err.message); }
  }

  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_REPORTS_KEY) || '{}');
    all[cleanCode] = report;
    localStorage.setItem(LOCAL_REPORTS_KEY, JSON.stringify(all));
  } catch {}

  return report;
};

/**
 * Fetch a saved summary report for a session.
 */
export const fetchSessionReport = async (sessionCode) => {
  if (!sessionCode) return null;
  const cleanCode = sessionCode.trim().toUpperCase();

  if (isLiveFirebase()) {
    try {
      const snap = await getDoc(doc(db, 'sessions', cleanCode, 'report', 'summary'));
      if (snap.exists()) return { id: snap.id, ...snap.data() };
    } catch (err) { console.warn('Fetch report:', err.message); }
  }

  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_REPORTS_KEY) || '{}');
    if (all[cleanCode]) return all[cleanCode];
  } catch {}
  return null;
};

/**
 * Fetch all participants for a session.
 */
export const fetchSessionParticipants = async (sessionCode) => {
  if (!sessionCode) return [];
  const cleanCode = sessionCode.trim().toUpperCase();

  if (isLiveFirebase()) {
    try {
      const snap = await getDocs(collection(db, 'sessions', cleanCode, 'participants'));
      return snap.docs.map(d => {
        const data = d.data();
        return {
          id: d.id,
          ...data,
          joinedAt: data.joinedAtServer?.toDate
            ? data.joinedAtServer.toDate().toISOString()
            : data.joinedAt
        };
      });
    } catch (err) { console.warn('Fetch participants:', err.message); }
  }

  return Object.values(readLocalSessionMap(LOCAL_PARTICIPANTS_KEY, cleanCode));
};

/**
 * Fetch location history for one student in a session.
 */
export const fetchStudentHistory = async (sessionCode, studentUid) => {
  if (!sessionCode || !studentUid) return [];
  const cleanCode = sessionCode.trim().toUpperCase();

  if (isLiveFirebase()) {
    try {
      const q = query(
        collection(db, 'sessions', cleanCode, 'history', studentUid, 'points'),
        orderBy('recordedAt', 'asc')
      );
      const snap = await getDocs(q);
      return snap.docs.map(d => ({
        id: d.id,
        ...d.data(),
        recordedAt: d.data().recordedAt?.toDate ? d.data().recordedAt.toDate().toISOString() : d.data().recordedAt
      }));
    } catch (err) { console.warn('Fetch history:', err.message); }
  }

  return readLocal(LOCAL_HISTORY_KEY, cleanCode, studentUid, []);
};
