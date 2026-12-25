/**
 * CLIDGE Alert Service
 * Manages red-zone breach, off-location, and boundary alerts for a session.
 * Stored in Firestore: sessions/{sessionCode}/alerts/{alertId}
 * Strictly college-scoped; only faculty of that college can read/acknowledge.
 */

import { resilientSnapshot } from './resilientSnapshot.js';
import {
  collection,
  doc,
  addDoc,
  updateDoc,
  getDocs,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from 'firebase/firestore';
import { db, isLiveFirebase } from './authService.js';

const LOCAL_ALERTS_KEY = 'clidge_session_alerts_v1';
const BROADCAST_NAME = 'clidge_realtime_sync';

const postBroadcast = (type, payload) => {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(BROADCAST_NAME);
      ch.postMessage({ type, payload, at: Date.now() });
      ch.close();
    }
  } catch {}
};

// ─── Local (Demo Mode) helpers ───────────────────────────────────────────────

const readLocalAlerts = (sessionCode) => {
  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_ALERTS_KEY) || '{}');
    return all[sessionCode] || [];
  } catch { return []; }
};

const saveLocalAlerts = (sessionCode, alerts) => {
  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_ALERTS_KEY) || '{}');
    all[sessionCode] = alerts;
    localStorage.setItem(LOCAL_ALERTS_KEY, JSON.stringify(all));
  } catch {}
};

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Save a breach/off-location alert to Firestore (or local store in Demo Mode).
 */
export const createAlert = async (sessionCode, alert) => {
  if (!sessionCode || !alert) return null;
  const cleanCode = sessionCode.trim().toUpperCase();
  const nowIso = alert.timestamp || new Date().toISOString();

  const record = {
    studentUid: alert.studentUid || '',
    studentName: alert.studentName || 'Student',
    rollNumber: alert.rollNumber || '',
    department: alert.department || '',
    year: alert.year || '',
    collegeCode: alert.collegeCode || '',
    zoneId: alert.zoneId || null,
    zoneName: alert.zoneName || null,
    type: alert.type || 'enter',
    timestamp: nowIso,
    lat: alert.lat ?? null,
    lng: alert.lng ?? null,
    accuracy: alert.accuracy ?? null,
    durationMs: alert.durationMs ?? null,
    windowLabel: alert.windowLabel || null,
    message: alert.message || null,
    acknowledged: false,
    createdAt: nowIso,
    id: `alert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  };

  if (isLiveFirebase()) {
    try {
      const ref = await addDoc(
        collection(db, 'sessions', cleanCode, 'alerts'),
        { ...record, createdAt: serverTimestamp() }
      );
      record.id = ref.id;
    } catch (err) {
      console.warn('Alert write failed:', err.message);
    }
  }

  const local = readLocalAlerts(cleanCode);
  local.unshift(record);
  saveLocalAlerts(cleanCode, local.slice(0, 300));
  postBroadcast('ALERTS_UPDATED', { sessionCode: cleanCode });
  return record;
};

/**
 * Mark an alert as acknowledged by faculty.
 */
export const acknowledgeAlert = async (sessionCode, alertId) => {
  if (!sessionCode || !alertId) return;
  const cleanCode = sessionCode.trim().toUpperCase();

  if (isLiveFirebase()) {
    try {
      await updateDoc(
        doc(db, 'sessions', cleanCode, 'alerts', alertId),
        { acknowledged: true, acknowledgedAt: serverTimestamp() }
      );
    } catch (err) {
      console.warn('Acknowledge failed:', err.message);
    }
  }

  const local = readLocalAlerts(cleanCode);
  const idx = local.findIndex(a => a.id === alertId);
  if (idx >= 0) {
    local[idx].acknowledged = true;
    local[idx].acknowledgedAt = new Date().toISOString();
    saveLocalAlerts(cleanCode, local);
    postBroadcast('ALERTS_UPDATED', { sessionCode: cleanCode });
  }
};

/**
 * Fetch all alerts once for a session (used by reports / history view).
 */
export const fetchSessionAlerts = async (sessionCode) => {
  if (!sessionCode) return [];
  const cleanCode = sessionCode.trim().toUpperCase();

  if (isLiveFirebase()) {
    try {
      const q = query(
        collection(db, 'sessions', cleanCode, 'alerts'),
        orderBy('createdAt', 'desc')
      );
      const snap = await getDocs(q);
      return snap.docs.map(d => ({
        id: d.id,
        ...d.data(),
        createdAt: d.data().createdAt?.toDate ? d.data().createdAt.toDate().toISOString() : d.data().createdAt
      }));
    } catch (err) {
      console.warn('fetchSessionAlerts:', err.message);
    }
  }

  return readLocalAlerts(cleanCode);
};

/**
 * Real-time subscription to alerts for a session.
 */
export const subscribeSessionAlerts = (sessionCode, callback) => {
  if (!sessionCode) { callback([]); return () => {}; }
  const cleanCode = sessionCode.trim().toUpperCase();

  if (isLiveFirebase()) {
    const q = query(
      collection(db, 'sessions', cleanCode, 'alerts'),
      orderBy('createdAt', 'desc')
    );
    return resilientSnapshot(
      q,
      snap => callback(snap.docs.map(d => ({
        id: d.id,
        ...d.data(),
        createdAt: d.data().createdAt?.toDate ? d.data().createdAt.toDate().toISOString() : d.data().createdAt
      }))),
      () => callback(readLocalAlerts(cleanCode)),
      { label: 'Alerts listener' }
    );
  }

  const emitLocal = () => callback(readLocalAlerts(cleanCode));
  emitLocal();

  let ch = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(BROADCAST_NAME);
      ch.onmessage = (e) => {
        if (e.data?.type === 'ALERTS_UPDATED' && e.data?.payload?.sessionCode === cleanCode) {
          emitLocal();
        }
      };
    }
  } catch {}

  const onStorage = (e) => {
    if (e.key === LOCAL_ALERTS_KEY) emitLocal();
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);

  return () => {
    if (ch) ch.close();
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
};

/** Alert type metadata for UI chips and reports */
export const ALERT_TYPE_LABELS = {
  enter:           { label: '🚨 Entered Red Zone',    color: 'rose' },
  exit:            { label: '✅ Exited Red Zone',     color: 'emerald' },
  possible_breach: { label: '⚠️ Possible Red Zone',   color: 'amber' },
  offline:         { label: '📡 Signal Lost / Offline', color: 'slate' },
  gps_off:         { label: '📵 GPS Turned Off',      color: 'orange' },
  stopped:         { label: '⏹ Stopped Sharing',      color: 'slate' },
  left_campus:     { label: '🏃 Left Campus',         color: 'violet' },
  still_inside:    { label: '⏰ Still In Red Zone',   color: 'amber' },
  app_backgrounded:{ label: '📱 App Backgrounded',    color: 'amber' }
};
