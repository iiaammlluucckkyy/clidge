import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { MapContainer, Marker, Circle, Polygon, Polyline, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import QRCode from 'qrcode';
import {
  Compass,
  QrCode,
  Play,
  Square,
  Copy,
  Check,
  ExternalLink,
  Clock,
  Radio,
  MapPin,
  Users,
  Crosshair,
  AlertCircle,
  Search,
  ShieldAlert,
  Route,
  SlidersHorizontal,
  Info,
  X
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLocation } from '../../context/LocationContext';
import { TRACKING } from '../../config/tracking';
import {
  startLocationSession,
  endLocationSession,
  updateSessionSettings,
  subscribeCollegeSessions,
  subscribeSessionStudentLocations
} from '../../services/sessionService';
import {
  createAlert,
  acknowledgeAlert,
  subscribeSessionAlerts,
  fetchSessionAlerts,
  ALERT_TYPE_LABELS
} from '../../services/alertService';
import { evaluateStudentFixAgainstZones } from '../../services/breachDetector';
import {
  fetchSessionParticipants,
  fetchStudentHistory,
  generateSessionReport,
  updateParticipantStatus
} from '../../services/reportService';
import { WorldTileLayers, MapStyleSwitcher } from '../map/WorldMapLayerSwitcher';
import ClusteredStudentMarkers from './ClusteredStudentMarkers';
import AlertsPanel from './AlertsPanel';
import StudentDetailModal from './StudentDetailModal';
import SessionReportModal from './SessionReportModal';
import Button from '../common/Button';
import { escapeHtml, safeColor } from '../../utils/sanitize.js';

const WORLD_CENTER = [20, 0];

const MapController = ({ target }) => {
  const map = useMap();
  const lastRef = useRef('');
  useEffect(() => {
    if (!target) return;
    const key = `${target.lat.toFixed(5)},${target.lng.toFixed(5)},${target.zoom}`;
    if (lastRef.current !== key) {
      lastRef.current = key;
      map.flyTo([target.lat, target.lng], target.zoom, { duration: 0.9 });
    }
  }, [target, map]);
  return null;
};

const createZoneIcon = (zone) => {
  const isRed = Boolean(zone.isRedZone);
  const isBoundary = Boolean(zone.isCampusBoundary || zone.zoneCategory === 'campus_boundary');
  const col = isRed ? '#e11d48' : isBoundary ? '#8b5cf6' : safeColor(zone.color, '#38bdf8');
  const icon = isRed ? '⛔' : isBoundary ? '🛡️' : '📍';
  return L.divIcon({
    className: 'custom-zone-label',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="background:${isRed ? '#881337' : '#0f172a'};color:#fff;border:1.5px solid ${col};padding:2px 7px;border-radius:8px;font-size:9px;font-weight:800;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.45);">
          ${icon} ${escapeHtml(zone.name)}
        </div>
        <div style="width:7px;height:7px;background:${col};border:1.5px solid white;border-radius:50%;margin-top:1px;"></div>
      </div>
    `,
    iconSize: [0, 0]
  });
};

const formatRelativeTime = (isoString) => {
  if (!isoString) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 1000));
  if (diffSec < 5) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  return new Date(isoString).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

/**
 * Transient Demo preview students (memory-only, NEVER saved to Firestore or reports).
 */
const buildTransientDemoStudents = (anchorLat, anchorLng) => {
  const baseLat = anchorLat ?? 11.4450;
  const baseLng = anchorLng ?? 78.2264;
  const nowIso = new Date().toISOString();

  return [
    {
      id: 'demo-preview-1',
      studentUid: 'demo-preview-1',
      name: 'Demo Student 1 (Aarav)',
      regNumber: 'DEMO-01',
      department: 'CSE',
      year: 'III Year',
      latitude: baseLat + 0.00045,
      longitude: baseLng + 0.00035,
      accuracy: 8,
      placeName: 'Preview Near Main Block (DEMO)',
      isSharing: true,
      updatedAt: nowIso,
      isDemo: true
    },
    {
      id: 'demo-preview-2',
      studentUid: 'demo-preview-2',
      name: 'Demo Student 2 (Priya)',
      regNumber: 'DEMO-02',
      department: 'ECE',
      year: 'II Year',
      latitude: baseLat - 0.00038,
      longitude: baseLng + 0.00055,
      accuracy: 12,
      placeName: 'Preview Near Canteen Area (DEMO)',
      isSharing: true,
      updatedAt: nowIso,
      isDemo: true
    },
    {
      id: 'demo-preview-3',
      studentUid: 'demo-preview-3',
      name: 'Demo Student 3 (Karthik)',
      regNumber: 'DEMO-03',
      department: 'IT',
      year: 'IV Year',
      latitude: baseLat + 0.00062,
      longitude: baseLng - 0.00042,
      accuracy: 15,
      placeName: 'Preview Near Hostel Road (DEMO)',
      isSharing: true,
      updatedAt: nowIso,
      isDemo: true
    },
    {
      id: 'demo-preview-4',
      studentUid: 'demo-preview-4',
      name: 'Demo Student 4 (Divya)',
      regNumber: 'DEMO-04',
      department: 'CSE',
      year: 'III Year',
      latitude: baseLat - 0.00072,
      longitude: baseLng - 0.00050,
      accuracy: 28,
      placeName: 'Preview Campus Gate (DEMO)',
      isSharing: true,
      updatedAt: new Date(Date.now() - 45 * 1000).toISOString(),
      isDemo: true
    }
  ];
};

const CHIP_STYLES = {
  'IN RED ZONE': 'bg-rose-600 text-white animate-pulse',
  'OUTSIDE CAMPUS': 'bg-violet-600 text-white',
  LIVE: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  STALE: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  OFFLINE: 'bg-slate-200 text-slate-700 dark:bg-navy-800 dark:text-slate-300',
  STOPPED: 'bg-slate-200 text-slate-700 dark:bg-navy-800 dark:text-slate-300',
  'GPS OFF': 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300',
  DEMO: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300'
};

export const TeacherLiveMap = () => {
  const { currentUser, collegeTimezone } = useAuth();
  const { collegeZones, previewCoordinates, centerOnMyGps } = useLocation();

  const [sessionTitle, setSessionTitle] = useState('Campus Location Check');
  const [maxAccuracyMeters, setMaxAccuracyMeters] = useState(TRACKING.DEFAULT_SESSION_ACCURACY);
  const [activeSessions, setActiveSessions] = useState([]);
  const [currentSession, setCurrentSession] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState('');

  const [realStudents, setRealStudents] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [toastAlert, setToastAlert] = useState(null);
  const [showDemoStudents, setShowDemoStudents] = useState(false);
  const [gpsNote, setGpsNote] = useState('');

  // Filters & Selection
  const [selectedStudentId, setSelectedStudentId] = useState(null);
  const [focusRequest, setFocusRequest] = useState(null);
  const [detailModalStudent, setDetailModalStudent] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [mapStyle, setMapStyle] = useState('satellite-labels');
  const [flyTarget, setFlyTarget] = useState(null);

  // Student Path Overlay on Live Map
  const [pathOverlay, setPathOverlay] = useState(null); // { studentName, points: [[lat,lng], ...] }

  // End-of-session full report modal
  const [endedReport, setEndedReport] = useState(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isEnding, setIsEnding] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [tick, setTick] = useState(0);

  // Faculty-side breach & offline detection state refs
  const breachTrackersRef = useRef(new Map());
  const boundaryTrackersRef = useRef(new Map());
  const lastSeenUpdateRef = useRef(new Map());
  const offlineAlertSentRef = useRef(new Map());
  const recentAlertSentRef = useRef(new Map());
  const studentZoneStateRef = useRef(new Map()); // uid -> { inRedZone, outsideCampus }

  const showToast = useCallback((text, tone = 'rose') => {
    setToastAlert({ id: Date.now(), text, tone });
    setTimeout(() => {
      setToastAlert(prev => (prev && Date.now() - prev.id >= 5500 ? null : prev));
    }, 6000);
  }, []);

  // Re-evaluate timestamps & offline students every 10 seconds
  useEffect(() => {
    const t = setInterval(() => setTick(n => n + 1), 10000);
    return () => clearInterval(t);
  }, []);

  // Subscribe to active sessions
  useEffect(() => {
    if (!currentUser?.collegeCode) return;
    const unsub = subscribeCollegeSessions(currentUser.collegeCode, (list) => {
      setActiveSessions(list);
      setCurrentSession((prev) => {
        if (prev && list.some(s => s.sessionCode === prev.sessionCode)) {
          return list.find(s => s.sessionCode === prev.sessionCode);
        }
        return list[0] || null;
      });
    });
    return () => unsub && unsub();
  }, [currentUser?.collegeCode]);

  // Reset detection maps when switching sessions
  useEffect(() => {
    breachTrackersRef.current.clear();
    boundaryTrackersRef.current.clear();
    lastSeenUpdateRef.current.clear();
    offlineAlertSentRef.current.clear();
    recentAlertSentRef.current.clear();
    studentZoneStateRef.current.clear();
    setPathOverlay(null);
  }, [currentSession?.sessionCode]);

  // Generate QR code URL
  const sessionJoinUrl = useMemo(() => {
    if (!currentSession?.sessionCode) return '';
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://clidge.vercel.app';
    return `${origin}/student-dashboard?session=${encodeURIComponent(currentSession.sessionCode)}`;
  }, [currentSession?.sessionCode]);

  useEffect(() => {
    if (!sessionJoinUrl) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(sessionJoinUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#061727', light: '#ffffff' }
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [sessionJoinUrl]);

  // Subscribe to student locations & session alerts
  useEffect(() => {
    if (!currentSession?.sessionCode) {
      setRealStudents([]);
      setAlerts([]);
      return;
    }
    const unsubLoc = subscribeSessionStudentLocations(currentSession.sessionCode, setRealStudents);
    const unsubAlerts = subscribeSessionAlerts(currentSession.sessionCode, setAlerts);
    return () => {
      unsubLoc && unsubLoc();
      unsubAlerts && unsubAlerts();
    };
  }, [currentSession?.sessionCode]);

  // Authoritative Faculty-Side Breach & Boundary Detection whenever student locations update
  useEffect(() => {
    if (!currentSession?.sessionCode || realStudents.length === 0) return;

    const sessAccuracyCap = currentSession.maxAccuracyMeters ?? TRACKING.DEFAULT_SESSION_ACCURACY;

    for (const s of realStudents) {
      if (s.latitude == null || s.longitude == null) continue;
      const uid = s.studentUid || s.id;
      const prevSeen = lastSeenUpdateRef.current.get(uid);
      const currUpdate = s.updatedAt || '';

      // Evaluate only new fixes while student is sharing
      if (prevSeen === currUpdate || s.isSharing === false || s.status === 'stopped' || s.status === 'gps_off') {
        continue;
      }
      lastSeenUpdateRef.current.set(uid, currUpdate);
      offlineAlertSentRef.current.delete(uid);

      const evalRes = evaluateStudentFixAgainstZones({
        student: s,
        zones: collegeZones,
        trackersMap: breachTrackersRef.current,
        boundaryTrackersMap: boundaryTrackersRef.current,
        timezone: collegeTimezone,
        sessionMaxAccuracy: sessAccuracyCap
      });

      studentZoneStateRef.current.set(uid, {
        inRedZone: evalRes.inRedZone,
        activeRedZoneName: evalRes.activeRedZoneName,
        outsideCampus: evalRes.outsideCampus
      });

      for (const ev of evalRes.events) {
        const dedupKey = `${uid}_${ev.zoneId || 'campus'}_${ev.type}`;
        const lastSentAt = recentAlertSentRef.current.get(dedupKey) || 0;

        // Avoid duplicate alert if student redundancy or repeated tick fired within 15s
        const alreadyRecentInFeed = alerts.some(
          a =>
            a.studentUid === uid &&
            a.type === ev.type &&
            (a.zoneId || null) === (ev.zoneId || null) &&
            Date.now() - new Date(a.timestamp || a.createdAt || 0).getTime() < 20000
        );

        if (Date.now() - lastSentAt > 15000 && !alreadyRecentInFeed) {
          recentAlertSentRef.current.set(dedupKey, Date.now());
          createAlert(currentSession.sessionCode, {
            studentUid: uid,
            studentName: s.name,
            rollNumber: s.regNumber || '',
            department: s.department || '',
            year: s.year || '',
            collegeCode: currentSession.collegeCode,
            zoneId: ev.zoneId,
            zoneName: ev.zoneName,
            type: ev.type,
            lat: Number(s.latitude),
            lng: Number(s.longitude),
            accuracy: Number(s.accuracy || 0),
            durationMs: ev.durationMs ?? null,
            windowLabel: ev.windowLabel ?? null,
            source: 'faculty'
          });
          const label = ALERT_TYPE_LABELS[ev.type]?.label || ev.type;
          showToast(`${label}: ${s.name}${ev.zoneName ? ` — ${ev.zoneName}` : ''}`, ev.type === 'exit' ? 'emerald' : 'rose');
        }
      }
    }
  }, [realStudents, currentSession?.sessionCode, currentSession?.maxAccuracyMeters, collegeZones, collegeTimezone, alerts, showToast]);

  // Faculty-side Signal Lost / Offline Detection (> 60s since updatedAt)
  useEffect(() => {
    if (!currentSession?.sessionCode || realStudents.length === 0) return;

    for (const s of realStudents) {
      const uid = s.studentUid || s.id;
      if (s.isSharing === false || s.status === 'stopped' || s.status === 'gps_off') continue;
      if (!s.updatedAt) continue;

      const ageMs = Date.now() - new Date(s.updatedAt).getTime();
      if (ageMs > TRACKING.SIGNAL_LOST_SECONDS * 1000 && !offlineAlertSentRef.current.get(uid)) {
        offlineAlertSentRef.current.set(uid, true);

        const alreadyRecent = alerts.some(
          a =>
            a.studentUid === uid &&
            a.type === 'offline' &&
            Date.now() - new Date(a.timestamp || a.createdAt || 0).getTime() < TRACKING.SIGNAL_LOST_SECONDS * 1000
        );

        if (!alreadyRecent) {
          updateParticipantStatus(currentSession.sessionCode, uid, 'offline');
          createAlert(currentSession.sessionCode, {
            studentUid: uid,
            studentName: s.name,
            rollNumber: s.regNumber || '',
            department: s.department || '',
            year: s.year || '',
            collegeCode: currentSession.collegeCode,
            type: 'offline',
            lat: s.latitude != null ? Number(s.latitude) : null,
            lng: s.longitude != null ? Number(s.longitude) : null,
            message: `No GPS update for > ${TRACKING.SIGNAL_LOST_SECONDS}s (Signal lost).`
          });
          showToast(`📡 Signal Lost: ${s.name} (offline > ${TRACKING.SIGNAL_LOST_SECONDS}s)`, 'amber');
        }
      }
    }
  }, [tick, realStudents, currentSession?.sessionCode, currentSession?.collegeCode, alerts, showToast]);

  const handleStartSession = async (e) => {
    e?.preventDefault();
    setErrorMsg('');
    setIsCreating(true);
    try {
      const created = await startLocationSession({
        facultyUser: currentUser,
        title: sessionTitle,
        maxAccuracyMeters
      });
      setCurrentSession(created);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsCreating(false);
    }
  };

  const handleChangeSessionAccuracy = async (newThreshold) => {
    setMaxAccuracyMeters(newThreshold);
    if (!currentSession?.sessionCode) return;
    try {
      const updated = await updateSessionSettings(
        currentSession.sessionCode,
        { maxAccuracyMeters: newThreshold },
        currentUser
      );
      setCurrentSession(prev => prev ? { ...prev, ...updated, maxAccuracyMeters: newThreshold } : prev);
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleEndSession = async () => {
    if (!currentSession?.sessionCode) return;
    setErrorMsg('');
    setIsEnding(true);
    const endingSession = { ...currentSession, endedAt: new Date().toISOString() };
    try {
      await endLocationSession({
        sessionCode: currentSession.sessionCode,
        facultyUser: currentUser
      });

      const [participants, sessAlerts] = await Promise.all([
        fetchSessionParticipants(endingSession.sessionCode),
        fetchSessionAlerts(endingSession.sessionCode)
      ]);

      // Merge any realStudents missing from participants collection (without touching demo students!)
      const partMap = new Map(participants.map(p => [p.studentUid || p.id, p]));
      for (const rs of realStudents) {
        if (!rs.isDemo && !partMap.has(rs.studentUid || rs.id)) {
          partMap.set(rs.studentUid || rs.id, {
            studentUid: rs.studentUid || rs.id,
            name: rs.name,
            rollNumber: rs.regNumber || '',
            department: rs.department || '',
            year: rs.year || '',
            email: rs.email || '',
            joinedAt: rs.joinedAt || endingSession.createdAt,
            leftAt: rs.stoppedAt || endingSession.endedAt
          });
        }
      }
      const allRealParticipants = Array.from(partMap.values());

      const historyByStudent = {};
      await Promise.all(
        allRealParticipants.map(async (p) => {
          const uid = p.studentUid || p.id;
          historyByStudent[uid] = await fetchStudentHistory(endingSession.sessionCode, uid);
        })
      );

      const generated = await generateSessionReport(
        endingSession,
        allRealParticipants,
        sessAlerts,
        historyByStudent,
        collegeZones
      );

      setEndedReport(generated);
      setReportModalOpen(true);
      setRealStudents([]);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsEnding(false);
    }
  };

  const demoAnchor = useMemo(() => {
    if (previewCoordinates) return previewCoordinates;
    if (collegeZones.length > 0) {
      return { lat: Number(collegeZones[0].latitude), lng: Number(collegeZones[0].longitude) };
    }
    const firstReal = realStudents.find(s => s.latitude != null && s.longitude != null);
    if (firstReal) return { lat: Number(firstReal.latitude), lng: Number(firstReal.longitude) };
    return { lat: 11.4450, lng: 78.2264 };
  }, [previewCoordinates, collegeZones, realStudents]);

  // Compute full status for every real student
  const processedReal = useMemo(() => {
    return realStudents
      .filter(s => s.latitude !== undefined && s.longitude !== undefined)
      .map(s => {
        const uid = s.studentUid || s.id;
        const ageMs = s.updatedAt ? Date.now() - new Date(s.updatedAt).getTime() : Infinity;
        const zoneState = studentZoneStateRef.current.get(uid) || {};

        let computedStatus = 'LIVE';
        if (s.status === 'stopped' || s.isSharing === false) {
          computedStatus = 'STOPPED';
        } else if (s.status === 'gps_off') {
          computedStatus = 'GPS OFF';
        } else if (ageMs > TRACKING.OFFLINE_WINDOW_MS) {
          computedStatus = 'OFFLINE';
        } else if (zoneState.inRedZone) {
          computedStatus = 'IN RED ZONE';
        } else if (zoneState.outsideCampus) {
          computedStatus = 'OUTSIDE CAMPUS';
        } else if (ageMs <= TRACKING.LIVE_WINDOW_MS) {
          computedStatus = 'LIVE';
        } else {
          computedStatus = 'STALE';
        }

        return {
          ...s,
          id: uid,
          computedStatus,
          inRedZone: Boolean(zoneState.inRedZone),
          outsideCampus: Boolean(zoneState.outsideCampus)
        };
      });
  }, [realStudents, tick]);

  // Summary Counters (Real Students Only)
  const counters = useMemo(() => {
    const total = processedReal.length;
    const live = processedReal.filter(s => s.computedStatus === 'LIVE' || s.computedStatus === 'IN RED ZONE' || s.computedStatus === 'OUTSIDE CAMPUS').length;
    const stale = processedReal.filter(s => s.computedStatus === 'STALE').length;
    const offline = processedReal.filter(s => ['OFFLINE', 'STOPPED', 'GPS OFF'].includes(s.computedStatus)).length;
    const inRedZone = processedReal.filter(s => s.computedStatus === 'IN RED ZONE').length;
    return { total, live, stale, offline, inRedZone };
  }, [processedReal]);

  const demoList = useMemo(() => {
    if (!showDemoStudents) return [];
    return buildTransientDemoStudents(demoAnchor.lat, demoAnchor.lng).map(s => ({
      ...s,
      computedStatus: Date.now() - new Date(s.updatedAt).getTime() <= TRACKING.LIVE_WINDOW_MS ? 'LIVE' : 'STALE'
    }));
  }, [showDemoStudents, demoAnchor, tick]);

  const allUnfiltered = useMemo(() => [...processedReal, ...demoList], [processedReal, demoList]);

  const departments = useMemo(() => {
    const set = new Set(allUnfiltered.map(s => s.department).filter(Boolean));
    return Array.from(set);
  }, [allUnfiltered]);

  const years = useMemo(() => {
    const set = new Set(allUnfiltered.map(s => s.year).filter(Boolean));
    return Array.from(set);
  }, [allUnfiltered]);

  const combinedStudents = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return allUnfiltered.filter(s => {
      if (statusFilter === 'RED_ZONE_ONLY' && s.computedStatus !== 'IN RED ZONE') return false;
      if (statusFilter !== 'ALL' && statusFilter !== 'RED_ZONE_ONLY' && s.computedStatus !== statusFilter) return false;
      if (deptFilter !== 'ALL' && (s.department || '') !== deptFilter) return false;
      if (yearFilter !== 'ALL' && (s.year || '') !== yearFilter) return false;
      if (!term) return true;
      return (
        (s.name && s.name.toLowerCase().includes(term)) ||
        (s.placeName && s.placeName.toLowerCase().includes(term)) ||
        (s.regNumber && s.regNumber.toLowerCase().includes(term)) ||
        (s.rollNumber && s.rollNumber.toLowerCase().includes(term)) ||
        (s.department && s.department.toLowerCase().includes(term))
      );
    });
  }, [allUnfiltered, searchTerm, statusFilter, deptFilter, yearFilter]);

  useEffect(() => {
    if (showDemoStudents && demoAnchor) {
      setFlyTarget({ lat: demoAnchor.lat, lng: demoAnchor.lng, zoom: 17 });
    }
  }, [showDemoStudents]);

  useEffect(() => {
    if (processedReal.length > 0 && !flyTarget) {
      setFlyTarget({
        lat: Number(processedReal[0].latitude),
        lng: Number(processedReal[0].longitude),
        zoom: 17
      });
    }
  }, [processedReal, flyTarget]);

  const handleSelectAndFocusStudent = useCallback((std) => {
    const id = std.id || std.studentUid;
    setSelectedStudentId(id);
    setFlyTarget({ lat: Number(std.latitude), lng: Number(std.longitude), zoom: 19 });
    setFocusRequest({ id, ts: Date.now() });
  }, []);

  const handleLocateFromAlert = useCallback((studentUid) => {
    const found = allUnfiltered.find(s => (s.studentUid || s.id) === studentUid);
    if (found) handleSelectAndFocusStudent(found);
  }, [allUnfiltered, handleSelectAndFocusStudent]);

  const handleShowPath = useCallback(async (std) => {
    if (!currentSession?.sessionCode || std.isDemo) return;
    const uid = std.studentUid || std.id;
    const pts = await fetchStudentHistory(currentSession.sessionCode, uid);
    const coords = pts.filter(p => p.lat != null && p.lng != null).map(p => [Number(p.lat), Number(p.lng)]);
    if (coords.length > 0) {
      setPathOverlay({ studentName: std.name, points: coords });
      setFlyTarget({ lat: coords[coords.length - 1][0], lng: coords[coords.length - 1][1], zoom: 18 });
    } else {
      showToast(`No movement trail points recorded yet for ${std.name}.`, 'amber');
    }
  }, [currentSession?.sessionCode, showToast]);

  const handleAcknowledgeAll = async () => {
    if (!currentSession?.sessionCode) return;
    const unread = alerts.filter(a => !a.acknowledged);
    await Promise.all(unread.map(a => acknowledgeAlert(currentSession.sessionCode, a.id)));
  };

  // A laptop has no GPS chip, so its browser location is often kilometres off. Only trust it for
  // centring the map when it is accurate; otherwise open on the campus zones or the students.
  const trustedPreview =
    previewCoordinates && (previewCoordinates.accuracy ?? 0) <= TRACKING.APPROX_LOCATION_METERS
      ? previewCoordinates
      : null;
  const defaultCenter = processedReal.length > 0
    ? [Number(processedReal[0].latitude), Number(processedReal[0].longitude)]
    : collegeZones.length > 0
    ? [Number(collegeZones[0].latitude), Number(collegeZones[0].longitude)]
    : trustedPreview
    ? [trustedPreview.lat, trustedPreview.lng]
    : WORLD_CENTER;

  const defaultZoom =
    trustedPreview || collegeZones.length > 0 || processedReal.length > 0 ? 17 : 2;

  const handleCopyCode = () => {
    if (!currentSession?.sessionCode) return;
    navigator.clipboard?.writeText(currentSession.sessionCode)?.catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyLink = () => {
    if (!sessionJoinUrl) return;
    navigator.clipboard?.writeText(sessionJoinUrl)?.catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="space-y-5">
      {/* Live Floating In-App Alert Toast */}
      {toastAlert && (
        <div
          className={`p-3.5 rounded-2xl border shadow-lg flex items-center justify-between gap-3 text-xs font-bold ${
            toastAlert.tone === 'emerald'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : toastAlert.tone === 'amber'
              ? 'bg-amber-600 text-white border-amber-500'
              : 'bg-rose-600 text-white border-rose-500'
          }`}
        >
          <span className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            {toastAlert.text}
          </span>
          <button type="button" onClick={() => setToastAlert(null)} className="p-1 hover:opacity-80">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. Location Session Generator / Active QR Card */}
      <div className="bg-white dark:bg-navy-900 rounded-3xl p-5 sm:p-6 border border-slate-200/80 dark:border-navy-800 shadow-card">
        {!currentSession ? (
          <form onSubmit={handleStartSession} className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-extrabold text-navy-950 dark:text-white flex items-center gap-2">
                <Compass className="w-5 h-5 text-cyan-600" /> Start a Live Location Session
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Creates a 6-character code and QR link for students of <strong>{currentUser?.collegeName}</strong>.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <input
                type="text"
                placeholder="Session name (e.g. Lab Attendance)"
                value={sessionTitle}
                onChange={(e) => setSessionTitle(e.target.value)}
                className="min-w-[190px] bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-navy-700 rounded-xl px-3.5 py-2.5 text-xs text-navy-950 dark:text-white"
              />
              <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-navy-700 rounded-xl px-3 py-2 text-xs shrink-0 whitespace-nowrap">
                <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-600 shrink-0" />
                <span className="text-[11px] text-slate-500 whitespace-nowrap">Zone Accuracy:</span>
                <select
                  value={maxAccuracyMeters}
                  onChange={(e) => setMaxAccuracyMeters(Number(e.target.value))}
                  className="bg-transparent font-bold text-navy-950 dark:text-white focus:outline-none whitespace-nowrap"
                >
                  {TRACKING.ACCURACY_OPTIONS.map(m => (
                    <option key={m} value={m} className="text-navy-950">±{m}m{m === TRACKING.DEFAULT_SESSION_ACCURACY ? ' (Default)' : ''}</option>
                  ))}
                </select>
              </div>
              <Button type="submit" variant="cyan" size="md" icon={Play} disabled={isCreating} className="whitespace-nowrap shrink-0">
                {isCreating ? 'Starting...' : 'Start location session'}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              {qrDataUrl && (
                <div className="bg-white p-2 rounded-2xl border-2 border-cyan-500/40 shadow-sm w-32 h-32 shrink-0 mx-auto sm:mx-0">
                  <img src={qrDataUrl} alt="Session QR Code" className="w-full h-full object-contain" />
                </div>
              )}

              <div className="space-y-2 text-center sm:text-left">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                    Session Active
                  </span>
                  <span className="text-xs font-bold text-navy-950 dark:text-white">{currentSession.title}</span>
                </div>

                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <span className="text-xs text-slate-500 dark:text-slate-400">Session Code:</span>
                  <span className="font-mono text-lg font-extrabold tracking-widest text-cyan-700 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-950 px-3 py-1 rounded-xl border border-cyan-200 dark:border-cyan-800">
                    {currentSession.sessionCode}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="p-2 rounded-xl bg-slate-100 dark:bg-navy-800 hover:bg-slate-200 text-xs font-bold text-navy-900 dark:text-white flex items-center gap-1"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="p-2 rounded-xl bg-slate-100 dark:bg-navy-800 hover:bg-slate-200 text-xs font-bold text-navy-900 dark:text-white flex items-center gap-1"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <QrCode className="w-3.5 h-3.5" />}
                    <span>{copiedLink ? 'Link Copied' : 'Copy QR Link'}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    Students enter code <strong>{currentSession.sessionCode}</strong> &amp; tap Start Sharing.
                  </span>
                  <label className="inline-flex items-center gap-1 text-navy-900 dark:text-slate-200 font-semibold">
                    <span>Zone Accuracy Limit:</span>
                    <select
                      value={currentSession.maxAccuracyMeters ?? maxAccuracyMeters}
                      onChange={(e) => handleChangeSessionAccuracy(Number(e.target.value))}
                      className="bg-slate-100 dark:bg-navy-800 rounded-lg px-2 py-0.5 text-[11px] font-bold"
                    >
                      {TRACKING.ACCURACY_OPTIONS.map(m => (
                        <option key={m} value={m}>±{m}m</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
              <Button variant="danger" size="md" icon={Square} onClick={handleEndSession} disabled={isEnding}>
                {isEnding ? 'Generating Report...' : 'End session & Report'}
              </Button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="mt-3 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* 2. Summary Counters Bar (Feature 4) */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
        <div className="bg-white dark:bg-navy-900 p-3.5 rounded-2xl border border-slate-200/80 dark:border-navy-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase text-slate-400">Total Joined</span>
          <p className="text-xl font-extrabold text-navy-950 dark:text-white mt-0.5">{counters.total}</p>
        </div>
        <div className="bg-white dark:bg-navy-900 p-3.5 rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 shadow-sm">
          <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">Live (&lt;30s)</span>
          <p className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5">{counters.live}</p>
        </div>
        <div className="bg-white dark:bg-navy-900 p-3.5 rounded-2xl border border-amber-200/80 dark:border-amber-900/60 shadow-sm">
          <span className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">Stale (30–60s)</span>
          <p className="text-xl font-extrabold text-amber-700 dark:text-amber-300 mt-0.5">{counters.stale}</p>
        </div>
        <div className="bg-white dark:bg-navy-900 p-3.5 rounded-2xl border border-slate-200/80 dark:border-navy-800 shadow-sm">
          <span className="text-[10px] font-bold uppercase text-slate-500">Offline / Stopped</span>
          <p className="text-xl font-extrabold text-slate-700 dark:text-slate-300 mt-0.5">{counters.offline}</p>
        </div>
        <button
          type="button"
          onClick={() => setStatusFilter(f => f === 'RED_ZONE_ONLY' ? 'ALL' : 'RED_ZONE_ONLY')}
          className={`text-left p-3.5 rounded-2xl border shadow-sm transition-all ${
            counters.inRedZone > 0
              ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700'
              : 'bg-white dark:bg-navy-900 border-slate-200/80 dark:border-navy-800'
          }`}
        >
          <span className="text-[10px] font-bold uppercase text-rose-600 dark:text-rose-400 flex items-center gap-1">
            <ShieldAlert className="w-3 h-3" /> In Red Zones
          </span>
          <p className="text-xl font-extrabold text-rose-700 dark:text-rose-300 mt-0.5">{counters.inRedZone}</p>
        </button>
      </div>

      {/* 3. Live Map & Controls */}
      <div className="bg-white dark:bg-navy-900 rounded-3xl border border-slate-200/80 dark:border-navy-800 shadow-card overflow-hidden">
        <div className="p-3.5 sm:p-4 border-b border-slate-100 dark:border-navy-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-violet-50 dark:bg-violet-950/50 border border-violet-200 dark:border-violet-800 text-xs font-bold text-violet-900 dark:text-violet-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showDemoStudents}
                onChange={(e) => setShowDemoStudents(e.target.checked)}
                className="w-4 h-4 accent-violet-600 rounded"
              />
              <span>Show demo students (4 preview)</span>
            </label>

            <button
              type="button"
              onClick={() =>
                centerOnMyGps()
                  .then(c => {
                    setGpsNote(
                      c.accuracy > TRACKING.APPROX_LOCATION_METERS
                        ? `This device only gives an approximate location (about ${c.accuracy} m off). Laptops have no GPS, so the map may point to the wrong place. Use a phone for accurate GPS.`
                        : ''
                    );
                    setFlyTarget({ lat: c.lat, lng: c.lng, zoom: 17 });
                  })
                  .catch(() => {})
              }
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-navy-800 hover:bg-cyan-50 text-xs font-bold text-navy-900 dark:text-white flex items-center gap-1"
            >
              <Crosshair className="w-3.5 h-3.5 text-cyan-600" /> Center GPS
            </button>
            {gpsNote && (
              <span className="basis-full text-[11px] font-semibold text-amber-700 dark:text-amber-300">{gpsNote}</span>
            )}

            {pathOverlay && (
              <button
                type="button"
                onClick={() => setPathOverlay(null)}
                className="px-2.5 py-1.5 rounded-xl bg-cyan-600 text-white text-xs font-bold flex items-center gap-1"
              >
                <Route className="w-3.5 h-3.5" /> Path: {pathOverlay.studentName} ×
              </button>
            )}
          </div>

          <MapStyleSwitcher mapStyle={mapStyle} setMapStyle={setMapStyle} />
        </div>

        {/* Main Split View: Clustered Map + Live Filterable Student List */}
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-8 h-[440px] sm:h-[540px] relative">
            <MapContainer
              center={defaultCenter}
              zoom={defaultZoom}
              maxZoom={TRACKING.MAP_MAX_ZOOM}
              scrollWheelZoom={true}
              className="h-full w-full z-0"
            >
              <MapController target={flyTarget} />
              <WorldTileLayers mapStyle={mapStyle} />

              {/* College Custom Zones (Normal, Red Zones, Campus Boundary Polygon) */}
              {collegeZones.map((zone) => {
                const isRed = Boolean(zone.isRedZone);
                const isBoundary = Boolean(zone.isCampusBoundary || zone.zoneCategory === 'campus_boundary');
                const strokeColor = isRed ? '#e11d48' : isBoundary ? '#8b5cf6' : (zone.color || '#06b6d4');

                return (
                  <React.Fragment key={zone.id}>
                    {zone.zoneType === 'polygon' && Array.isArray(zone.polygonPoints) && zone.polygonPoints.length >= 3 ? (
                      <Polygon
                        positions={zone.polygonPoints.map(p => [p.lat, p.lng])}
                        pathOptions={{
                          color: strokeColor,
                          fillColor: strokeColor,
                          fillOpacity: isRed ? 0.25 : isBoundary ? 0.05 : 0.14,
                          weight: isBoundary ? 2.5 : 2,
                          dashArray: isBoundary ? '8, 6' : isRed ? null : '4, 4'
                        }}
                      />
                    ) : (
                      <Circle
                        center={[Number(zone.latitude), Number(zone.longitude)]}
                        radius={Number(zone.radius) || 60}
                        pathOptions={{
                          color: strokeColor,
                          fillColor: strokeColor,
                          fillOpacity: isRed ? 0.25 : 0.12,
                          weight: isRed ? 2.5 : 2,
                          dashArray: isRed ? null : '4, 4'
                        }}
                      />
                    )}
                    <Marker
                      position={[Number(zone.latitude), Number(zone.longitude)]}
                      icon={createZoneIcon(zone)}
                    />
                  </React.Fragment>
                );
              })}

              {/* Student Path Polyline Overlay */}
              {pathOverlay && pathOverlay.points.length > 0 && (
                <Polyline
                  positions={pathOverlay.points}
                  pathOptions={{ color: '#06b6d4', weight: 4, dashArray: '6, 4', opacity: 0.9 }}
                />
              )}

              {/* Clustered 100+ Student Markers updating in place */}
              <ClusteredStudentMarkers
                students={combinedStudents}
                alerts={alerts}
                selectedStudentId={selectedStudentId}
                focusRequest={focusRequest}
                onSelectStudent={(std) => setSelectedStudentId(std.id || std.studentUid)}
                onOpenDetails={(std) => setDetailModalStudent(std)}
                onShowPath={handleShowPath}
              />
            </MapContainer>
          </div>

          {/* Right Panel: Search, Filters, Student List */}
          <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-slate-100 dark:border-navy-800 p-4 flex flex-col max-h-[540px]">
            <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-navy-800 mb-2.5">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-950 dark:text-white flex items-center gap-1.5">
                <Users className="w-4 h-4 text-cyan-600" />
                Students ({combinedStudents.length})
              </h3>
              {showDemoStudents && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300">
                  +4 DEMO
                </span>
              )}
            </div>

            {/* Search + Status/Dept/Year Filters */}
            <div className="space-y-2 mb-3 text-[11px]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search name, roll no, or place..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-navy-700 rounded-xl pl-8 pr-3 py-1.5 text-xs text-navy-950 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-navy-700 rounded-lg px-2 py-1 font-semibold"
                >
                  <option value="ALL">All Status</option>
                  <option value="RED_ZONE_ONLY">In Red Zone</option>
                  <option value="LIVE">LIVE</option>
                  <option value="STALE">STALE</option>
                  <option value="OFFLINE">OFFLINE</option>
                  <option value="STOPPED">STOPPED</option>
                  <option value="GPS OFF">GPS OFF</option>
                  <option value="OUTSIDE CAMPUS">Outside Campus</option>
                </select>

                <select
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  className="bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-navy-700 rounded-lg px-2 py-1 font-semibold"
                >
                  <option value="ALL">All Depts</option>
                  {departments.map(d => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>

                <select
                  value={yearFilter}
                  onChange={(e) => setYearFilter(e.target.value)}
                  className="bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-navy-700 rounded-lg px-2 py-1 font-semibold"
                >
                  <option value="ALL">All Years</option>
                  {years.map(y => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
              {combinedStudents.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1">
                  <Users className="w-8 h-8 mx-auto text-slate-400 mb-1" />
                  <p className="font-bold text-navy-900 dark:text-slate-200">No matching students</p>
                  <p className="text-[11px]">
                    {currentSession
                      ? 'Share the QR code or session code above with students.'
                      : 'Click "Start location session" or toggle "Show demo students" to preview.'}
                  </p>
                </div>
              ) : (
                combinedStudents.map((std) => {
                  const statusBadge = std.isDemo ? 'DEMO' : std.computedStatus;
                  const chipClass = CHIP_STYLES[statusBadge] || CHIP_STYLES.LIVE;
                  const uid = std.studentUid || std.id;
                  const violations = alerts.filter(
                    a => a.studentUid === uid && (a.type === 'enter' || a.type === 'still_inside')
                  ).length;

                  return (
                    <div
                      key={std.id}
                      onClick={() => handleSelectAndFocusStudent(std)}
                      className={`p-3 rounded-2xl border cursor-pointer transition-all text-xs space-y-1.5 ${
                        selectedStudentId === std.id
                          ? 'border-cyan-500 bg-cyan-50/50 dark:bg-cyan-950/30'
                          : std.computedStatus === 'IN RED ZONE'
                          ? 'border-rose-400 bg-rose-50/50 dark:bg-rose-950/30'
                          : 'border-slate-200 dark:border-navy-800 bg-slate-50/60 dark:bg-navy-950/60 hover:border-cyan-400'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-navy-950 dark:text-white truncate">{std.name}</p>
                          <p className="font-mono text-[10px] text-slate-500 truncate">
                            {[std.regNumber || std.rollNumber, std.department, std.year].filter(Boolean).join(' • ') || 'Student'}
                          </p>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold shrink-0 ${chipClass}`}>
                          {statusBadge}
                        </span>
                      </div>

                      <p className="text-[11px] font-semibold text-cyan-700 dark:text-cyan-300 flex items-start gap-1">
                        <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span className="truncate">{std.placeName || 'Locating...'}</span>
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/60 dark:border-navy-800">
                        <span className="flex items-center gap-1">
                          <Radio className="w-3 h-3 text-cyan-500" /> ±{std.accuracy}m
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {formatRelativeTime(std.updatedAt)}
                        </span>
                        {violations > 0 && (
                          <span className="font-bold text-rose-600">{violations} breach</span>
                        )}
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailModalStudent(std);
                            }}
                            className="px-2 py-0.5 rounded-md bg-navy-950 dark:bg-cyan-700 text-white font-bold inline-flex items-center gap-0.5"
                          >
                            <Info className="w-2.5 h-2.5" /> Details
                          </button>
                          <a
                            href={`https://www.google.com/maps?q=${Number(std.latitude)},${Number(std.longitude)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="font-bold text-cyan-600 dark:text-cyan-400 hover:underline inline-flex items-center gap-0.5"
                          >
                            Maps <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 4. Live Alerts Panel */}
      {currentSession && (
        <AlertsPanel
          alerts={alerts}
          onAcknowledge={(alertId) => acknowledgeAlert(currentSession.sessionCode, alertId)}
          onAcknowledgeAll={handleAcknowledgeAll}
          onSelectStudent={handleLocateFromAlert}
        />
      )}

      {/* Full Student Details Modal */}
      <StudentDetailModal
        isOpen={Boolean(detailModalStudent)}
        onClose={() => setDetailModalStudent(null)}
        student={detailModalStudent}
        alerts={alerts}
        onShowPath={handleShowPath}
        onFlyTo={handleSelectAndFocusStudent}
      />

      {/* End-of-Session Report Modal */}
      <SessionReportModal
        isOpen={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        report={endedReport}
        zones={collegeZones}
      />
    </div>
  );
};

export default TeacherLiveMap;
