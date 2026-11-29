/**
 * College Campus Zones Service
 * Scoped strictly per collegeCode.
 * A new college always starts completely empty (0 zones, 0 red zones).
 * Supports: Normal Zones, Red Zones (Restricted), Campus Boundary polygons,
 * circle or polygon geometry, and allowed time windows.
 */

import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
  getDocs,
  serverTimestamp
} from 'firebase/firestore';
import { db, isLiveFirebase } from './authService.js';
import { getPolygonBounds } from '../data/campusZones.js';
import { TRACKING } from '../config/tracking.js';

const LOCAL_ZONES_KEY = 'clidge_college_zones_v1';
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

export const getLocalZones = (collegeCode) => {
  try {
    const raw = localStorage.getItem(LOCAL_ZONES_KEY);
    const all = raw ? JSON.parse(raw) : [];
    if (!collegeCode) return all;
    return all.filter(z => z.collegeCode === collegeCode);
  } catch {
    return [];
  }
};

const saveAllLocalZones = (zones) => {
  try {
    localStorage.setItem(LOCAL_ZONES_KEY, JSON.stringify(zones));
  } catch {}
};

/**
 * Normalize zone category & geometry fields consistently.
 */
const normalizeZonePayload = ({
  name,
  latitude,
  longitude,
  radius = 60,
  color = '#06b6d4',
  category = 'Campus Building',
  isRedZone = false,
  isCampusBoundary = false,
  zoneCategory = null,
  zoneType = 'circle',
  polygonPoints = [],
  allowedWindows = [],
  gracePeriodMinutes = TRACKING.GRACE_PERIOD_MINUTES
}) => {
  const resolvedCategory = zoneCategory || (isCampusBoundary ? 'campus_boundary' : isRedZone ? 'red_zone' : 'normal');
  const resolvedRedZone = resolvedCategory === 'red_zone' || (Boolean(isRedZone) && resolvedCategory !== 'campus_boundary');
  const resolvedBoundary = resolvedCategory === 'campus_boundary' || Boolean(isCampusBoundary);

  const cleanPolygon = Array.isArray(polygonPoints)
    ? polygonPoints
        .map(p => ({ lat: Number(p.lat), lng: Number(p.lng) }))
        .filter(p => !Number.isNaN(p.lat) && !Number.isNaN(p.lng))
    : [];

  const resolvedType = (zoneType === 'polygon' || resolvedBoundary) && cleanPolygon.length >= 3 ? 'polygon' : 'circle';

  let lat = Number(latitude);
  let lng = Number(longitude);
  let rad = Math.max(15, Math.min(2000, Number(radius) || 60));

  if (resolvedType === 'polygon') {
    const bounds = getPolygonBounds(cleanPolygon);
    lat = bounds.lat;
    lng = bounds.lng;
    rad = Math.max(15, bounds.radius || 60);
  } else if (Number.isNaN(lat) || Number.isNaN(lng)) {
    throw new Error('Tap the map or use your GPS to set the zone location first.');
  }

  const resolvedColor = resolvedRedZone
    ? '#e11d48'
    : resolvedBoundary
    ? '#8b5cf6'
    : (color || '#06b6d4');

  const cleanWindows = Array.isArray(allowedWindows)
    ? allowedWindows.map((w, idx) => ({
        id: w.id || `win-${Date.now()}-${idx}`,
        label: (w.label || 'Allowed Time').trim(),
        startHour: Number(w.startHour ?? 8),
        startMin: Number(w.startMin ?? 0),
        endHour: Number(w.endHour ?? 9),
        endMin: Number(w.endMin ?? 0),
        days: Array.isArray(w.days) ? w.days : []
      }))
    : [];

  return {
    name: name.trim(),
    category: resolvedBoundary ? 'Campus Boundary' : resolvedRedZone ? 'Red Zone (Restricted)' : category,
    zoneCategory: resolvedCategory,
    isRedZone: resolvedRedZone,
    isCampusBoundary: resolvedBoundary,
    zoneType: resolvedType,
    polygonPoints: resolvedType === 'polygon' ? cleanPolygon : [],
    latitude: lat,
    longitude: lng,
    radius: rad,
    color: resolvedColor,
    allowedWindows: resolvedRedZone ? cleanWindows : [],
    gracePeriodMinutes: Math.max(0, Math.min(60, Number(gracePeriodMinutes ?? TRACKING.GRACE_PERIOD_MINUTES)))
  };
};

/**
 * Create a campus zone (Normal, Red Zone, or Campus Boundary) for a faculty member's college.
 */
export const createCollegeZone = async (zoneInput, currentUser) => {
  if (!currentUser || currentUser.role !== 'teacher') {
    throw new Error('Only faculty accounts can create campus zones.');
  }
  if (!zoneInput?.name?.trim()) {
    throw new Error('Zone name is required (e.g. Hostel, Canteen, Library).');
  }
  if ((zoneInput.zoneType === 'polygon' || zoneInput.isCampusBoundary) && (!Array.isArray(zoneInput.polygonPoints) || zoneInput.polygonPoints.length < 3)) {
    throw new Error('Tap at least 3 corner points on the map to form a polygon.');
  }

  const normalized = normalizeZonePayload(zoneInput);
  const collegeCode = currentUser.collegeCode || 'DEFAULT';

  // Enforce at most ONE Campus Boundary polygon per college (replace existing boundary if present)
  if (normalized.isCampusBoundary) {
    const existingList = await fetchCollegeZones(collegeCode);
    const oldBoundaries = existingList.filter(z => z.isCampusBoundary || z.zoneCategory === 'campus_boundary');
    for (const oldB of oldBoundaries) {
      await deleteCollegeZone(oldB.id, currentUser);
    }
  }

  const id = `zone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const zoneRecord = {
    id,
    ...normalized,
    collegeCode,
    collegeName: currentUser.collegeName || 'Campus',
    createdBy: currentUser.uid,
    createdByName: currentUser.name,
    createdAt: new Date().toISOString()
  };

  if (isLiveFirebase()) {
    await setDoc(doc(db, 'zones', id), {
      ...zoneRecord,
      createdAt: serverTimestamp()
    });
  }

  const existing = getLocalZones();
  existing.unshift(zoneRecord);
  saveAllLocalZones(existing);
  postBroadcast('ZONES_UPDATED', { collegeCode });

  return zoneRecord;
};

/**
 * Update an existing campus zone (e.g. toggle Red Zone or edit allowed time windows).
 */
export const updateCollegeZone = async (zoneId, updates, currentUser) => {
  if (!currentUser || currentUser.role !== 'teacher') {
    throw new Error('Only faculty accounts can update campus zones.');
  }
  if (!zoneId) throw new Error('Zone ID is required.');

  const existing = getLocalZones();
  const target = existing.find(z => z.id === zoneId);
  if (target && target.collegeCode !== currentUser.collegeCode) {
    throw new Error('Access Denied: Cannot update a zone from another college.');
  }

  if (isLiveFirebase()) {
    await updateDoc(doc(db, 'zones', zoneId), {
      ...updates,
      updatedAt: serverTimestamp()
    });
  }

  const idx = existing.findIndex(z => z.id === zoneId);
  if (idx >= 0) {
    existing[idx] = { ...existing[idx], ...updates, updatedAt: new Date().toISOString() };
    saveAllLocalZones(existing);
    postBroadcast('ZONES_UPDATED', { collegeCode: currentUser.collegeCode });
  }
  return existing[idx] || { id: zoneId, ...updates };
};

/**
 * Delete a campus zone belonging to the faculty member's college.
 */
export const deleteCollegeZone = async (zoneId, currentUser) => {
  if (!currentUser || currentUser.role !== 'teacher') {
    throw new Error('Only faculty accounts can delete campus zones.');
  }
  const existing = getLocalZones();
  const target = existing.find(z => z.id === zoneId);
  if (target && target.collegeCode !== currentUser.collegeCode) {
    throw new Error('Access Denied: Cannot delete a zone from another college.');
  }

  if (isLiveFirebase()) {
    await deleteDoc(doc(db, 'zones', zoneId));
  }

  const filtered = existing.filter(z => z.id !== zoneId);
  saveAllLocalZones(filtered);
  postBroadcast('ZONES_UPDATED', { collegeCode: currentUser.collegeCode });
  return true;
};

/**
 * Fetch zones once for a college.
 */
export const fetchCollegeZones = async (collegeCode) => {
  if (!collegeCode) return [];
  if (isLiveFirebase()) {
    try {
      const q = query(collection(db, 'zones'), where('collegeCode', '==', collegeCode));
      const snap = await getDocs(q);
      return snap.docs.map(d => ({
        id: d.id,
        ...d.data(),
        createdAt: d.data().createdAt?.toDate ? d.data().createdAt.toDate().toISOString() : d.data().createdAt
      }));
    } catch (err) {
      console.warn('Firestore fetchCollegeZones error:', err.message);
    }
  }
  return getLocalZones(collegeCode);
};

/**
 * Real-time subscription to zones for a specific college.
 */
export const subscribeCollegeZones = (collegeCode, callback) => {
  if (!collegeCode) {
    callback([]);
    return () => {};
  }

  if (isLiveFirebase()) {
    const q = query(collection(db, 'zones'), where('collegeCode', '==', collegeCode));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map(d => {
          const data = d.data();
          return {
            id: d.id,
            ...data,
            createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : data.createdAt
          };
        });
        list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        callback(list);
      },
      (err) => {
        console.warn('Zones listener fallback:', err.message);
        callback(getLocalZones(collegeCode));
      }
    );
  }

  callback(getLocalZones(collegeCode));
  const notify = () => callback(getLocalZones(collegeCode));

  let ch = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(BROADCAST_NAME);
      ch.onmessage = (e) => {
        if (e.data?.type === 'ZONES_UPDATED') notify();
      };
    }
  } catch {}

  const onStorage = (e) => {
    if (e.key === LOCAL_ZONES_KEY) notify();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }

  return () => {
    if (ch) ch.close();
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
};
