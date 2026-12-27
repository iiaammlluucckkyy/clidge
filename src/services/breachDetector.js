/**
 * CLIDGE Breach Detector & Campus Boundary Engine (pure logic, zero Firestore calls)
 *
 * Used authoritatively on the faculty side from incoming student fixes (so a modified
 * student client cannot conceal breaches), and redundantly on the student side.
 */

import { TRACKING } from '../config/tracking.js';
import {
  calculateHaversineMeters,
  isPointInPolygon,
  getPolygonBounds,
  distanceToPolygonEdgeMeters,
  circleOverlapFraction
} from '../data/campusZones.js';

/**
 * Determine whether point (lat, lng) with accuracy circle lies cleanly inside a zone.
 * If the point is inside the zone boundary but >50% of its accuracy circle falls outside
 * (or accuracy exceeds sessionAccuracyThreshold), marks it 'possible' instead of confirmed 'inside'.
 * @returns {'inside' | 'possible' | 'outside'}
 */
export const checkPointVsZone = (lat, lng, accuracy, zone, options = {}) => {
  if (!zone || lat == null || lng == null) return 'outside';

  const acc = Number(accuracy) || 0;
  const maxAccuracy = options.maxAccuracyMeters ?? TRACKING.MAX_ACCURACY_METERS;
  const minInsideFraction = options.minInsideRatio ?? TRACKING.BREACH_ACCURACY_INSIDE_RATIO;

  if (zone.zoneType === 'polygon' && Array.isArray(zone.polygonPoints) && zone.polygonPoints.length >= 3) {
    const inside = isPointInPolygon(lat, lng, zone.polygonPoints);
    if (!inside) return 'outside';

    if (acc > 0) {
      if (acc > maxAccuracy) return 'possible';
      const edgeDist = distanceToPolygonEdgeMeters(lat, lng, zone.polygonPoints);
      const { radius: approxRadius } = getPolygonBounds(zone.polygonPoints);
      // If accuracy radius is wider than polygon radius OR distance to nearest boundary edge < accuracy * 0.35
      if (approxRadius > 0 && (acc > approxRadius * 1.15 || (edgeDist !== null && edgeDist < acc * 0.35 && acc > 20))) {
        return 'possible';
      }
    }
    return 'inside';
  }

  // Circle zone
  const zLat = Number(zone.latitude ?? zone.center?.lat);
  const zLng = Number(zone.longitude ?? zone.center?.lng);
  const zRadius = Number(zone.radius ?? zone.radiusMeters ?? 60);
  const distToCenter = calculateHaversineMeters(lat, lng, zLat, zLng);

  if (distToCenter === null || distToCenter > zRadius) return 'outside';

  if (acc > 0) {
    if (acc > maxAccuracy) return 'possible';
    const insideFrac = circleOverlapFraction(distToCenter, acc, zRadius);
    if (insideFrac < minInsideFraction) {
      return 'possible';
    }
  }

  return 'inside';
};

/**
 * Parse local time-of-day components in the specified IANA timezone.
 */
export const getTimePartsInZone = (timezone = 'Asia/Kolkata', date = new Date()) => {
  const tz = timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23'
  }).formatToParts(date);

  const get = (t) => parts.find(p => p.type === t)?.value;
  const hour = parseInt(get('hour') ?? '0', 10) % 24;
  const minute = parseInt(get('minute') ?? '0', 10);
  const weekday = (get('weekday') || 'mon').toLowerCase().slice(0, 3);
  const dateKey = `${get('year')}-${get('month')}-${get('day')}`;
  return { hour, minute, nowMin: hour * 60 + minute, weekday, dateKey, timezone: tz };
};

/**
 * Check whether current time in college timezone falls inside an allowed window,
 * inside a post-window grace period, or immediately past the grace period.
 */
export const checkAllowedWindow = (
  allowedWindows,
  timezone = 'Asia/Kolkata',
  gracePeriodMinutes = TRACKING.GRACE_PERIOD_MINUTES,
  nowDate = new Date()
) => {
  if (!Array.isArray(allowedWindows) || allowedWindows.length === 0) {
    return { isAllowed: false, inGracePeriod: false, graceExpiredWindow: null, windowLabel: null };
  }

  try {
    const { nowMin, weekday, dateKey } = getTimePartsInZone(timezone, nowDate);
    const grace = Math.max(0, Number(gracePeriodMinutes) || 0);

    let recentlyExpired = null;

    for (const win of allowedWindows) {
      if (Array.isArray(win.days) && win.days.length > 0) {
        const matchesDay = win.days.some(d => String(d).toLowerCase().slice(0, 3) === weekday);
        if (!matchesDay) continue;
      }

      const startMin = Number(win.startHour) * 60 + Number(win.startMin ?? 0);
      const endMin = Number(win.endHour) * 60 + Number(win.endMin ?? 0);
      const label =
        win.label ||
        `${String(win.startHour).padStart(2, '0')}:${String(win.startMin ?? 0).padStart(2, '0')}–${String(win.endHour).padStart(2, '0')}:${String(win.endMin ?? 0).padStart(2, '0')}`;

      if (nowMin >= startMin && nowMin < endMin) {
        return {
          isAllowed: true,
          inGracePeriod: false,
          graceExpiredWindow: null,
          windowLabel: label,
          windowKey: `${dateKey}_${startMin}_${endMin}`,
          minutesRemaining: endMin - nowMin
        };
      }

      // Grace period immediately after allowed window ended
      if (grace > 0 && nowMin >= endMin && nowMin < endMin + grace) {
        return {
          isAllowed: false,
          inGracePeriod: true,
          graceExpiredWindow: null,
          windowLabel: label,
          windowKey: `${dateKey}_${startMin}_${endMin}`,
          graceMinutesRemaining: endMin + grace - nowMin
        };
      }

      // Window + grace period ended
      if (nowMin >= endMin + grace) {
        if (!recentlyExpired || endMin > recentlyExpired.endMin) {
          recentlyExpired = {
            label,
            endMin,
            windowKey: `${dateKey}_${startMin}_${endMin}`
          };
        }
      }
    }

    return {
      isAllowed: false,
      inGracePeriod: false,
      graceExpiredWindow: recentlyExpired,
      windowLabel: null
    };
  } catch (err) {
    console.warn('Timezone check failed:', err.message);
    return { isAllowed: false, inGracePeriod: false, graceExpiredWindow: null, windowLabel: null };
  }
};

/**
 * Stateful breach tracker for one student–red-zone pair.
 */
export const createBreachTracker = (zone, options = {}) => {
  const minFixes = options.consecutiveFixes ?? TRACKING.BREACH_CONSECUTIVE_FIXES;
  const minDurationMs = options.minDurationMs ?? TRACKING.BREACH_MIN_DURATION_MS;

  let consecutiveInsideCount = 0;
  let consecutiveOutsideCount = 0;
  let enteredAt = null;
  let confirmedBreach = false;
  let possibleAlertSent = false;
  let visitedDuringAllowedWindowKey = null;
  let sentStillInsideWindowKeys = new Set();

  return {
    update(fix) {
      const {
        lat,
        lng,
        accuracy,
        timestamp = Date.now(),
        timezone = 'Asia/Kolkata',
        maxAccuracyMeters = options.maxAccuracyMeters ?? TRACKING.DEFAULT_SESSION_ACCURACY
      } = fix;

      const status = checkPointVsZone(lat, lng, accuracy, zone, { maxAccuracyMeters });
      const now = typeof timestamp === 'number' ? timestamp : new Date(timestamp).getTime();
      const nowDate = new Date(now);
      const windowCheck = checkAllowedWindow(
        zone.allowedWindows,
        timezone,
        zone.gracePeriodMinutes ?? TRACKING.GRACE_PERIOD_MINUTES,
        nowDate
      );

      if (status === 'inside') {
        consecutiveOutsideCount = 0;
        consecutiveInsideCount++;
        possibleAlertSent = false;
        if (!enteredAt) enteredAt = now;

        // Allowed visit window active
        if (windowCheck.isAllowed) {
          visitedDuringAllowedWindowKey = windowCheck.windowKey;
          return {
            type: 'allowed_visit',
            windowLabel: windowCheck.windowLabel,
            lat,
            lng,
            accuracy
          };
        }

        // In grace period immediately after allowed window: hold off breach alert if student was allowed in
        if (windowCheck.inGracePeriod && visitedDuringAllowedWindowKey === windowCheck.windowKey) {
          return null;
        }

        // Still inside after allowed window + grace period expired
        if (
          windowCheck.graceExpiredWindow &&
          visitedDuringAllowedWindowKey === windowCheck.graceExpiredWindow.windowKey &&
          !sentStillInsideWindowKeys.has(windowCheck.graceExpiredWindow.windowKey)
        ) {
          sentStillInsideWindowKeys.add(windowCheck.graceExpiredWindow.windowKey);
          confirmedBreach = true;
          return {
            type: 'still_inside',
            windowLabel: windowCheck.graceExpiredWindow.label,
            enteredAt,
            lat,
            lng,
            accuracy
          };
        }

        const durationMs = now - enteredAt;
        const meetsThreshold = consecutiveInsideCount >= minFixes || durationMs >= minDurationMs;

        if (!confirmedBreach && meetsThreshold) {
          confirmedBreach = true;
          return { type: 'enter', enteredAt, lat, lng, accuracy };
        }
      } else if (status === 'possible') {
        consecutiveOutsideCount = 0;
        if (windowCheck.isAllowed) return null;
        if (!possibleAlertSent && !confirmedBreach) {
          possibleAlertSent = true;
          return { type: 'possible_breach', lat, lng, accuracy };
        }
      } else {
        // outside
        consecutiveInsideCount = 0;
        consecutiveOutsideCount++;
        visitedDuringAllowedWindowKey = null;

        // Reset unconfirmed entry timestamp immediately when stepping outside so stale timestamps never trigger later
        if (!confirmedBreach) {
          enteredAt = null;
          possibleAlertSent = false;
        }

        if (confirmedBreach && consecutiveOutsideCount >= 2) {
          const exitedAt = now;
          const durationMs = enteredAt ? exitedAt - enteredAt : 0;
          confirmedBreach = false;
          enteredAt = null;
          possibleAlertSent = false;
          return { type: 'exit', exitedAt, durationMs, lat, lng, accuracy };
        }
      }

      return null;
    },

    isCurrentlyInside() {
      return confirmedBreach;
    },

    getEnteredAt() {
      return enteredAt;
    },

    reset() {
      consecutiveInsideCount = 0;
      consecutiveOutsideCount = 0;
      enteredAt = null;
      confirmedBreach = false;
      possibleAlertSent = false;
      visitedDuringAllowedWindowKey = null;
      sentStillInsideWindowKeys.clear();
    }
  };
};

/**
 * Stateful tracker for leaving the College's Campus Boundary polygon.
 */
export const createCampusBoundaryTracker = (boundaryZone, options = {}) => {
  const minOutsideFixes = options.consecutiveOutsideFixes ?? TRACKING.CAMPUS_EXIT_CONSECUTIVE_FIXES;
  const minOutsideMs = options.minOutsideDurationMs ?? TRACKING.CAMPUS_EXIT_MIN_DURATION_MS;
  const maxAccuracy = options.maxAccuracyMeters ?? TRACKING.CAMPUS_BOUNDARY_MAX_ACCURACY_METERS;
  let consecutiveOutside = 0;
  let firstOutsideAt = null;
  let hasAlertedOutside = false;

  return {
    update(fix) {
      if (!boundaryZone || !Array.isArray(boundaryZone.polygonPoints) || boundaryZone.polygonPoints.length < 3) {
        return null;
      }
      const { lat, lng, accuracy, timestamp } = fix;
      const acc = Number(accuracy) || 0;
      const now = timestamp == null ? null : (typeof timestamp === 'number' ? timestamp : new Date(timestamp).getTime());

      // A very imprecise fix cannot say whether the student left campus: ignore it.
      if (acc > maxAccuracy) return null;

      const inside = isPointInPolygon(lat, lng, boundaryZone.polygonPoints);
      if (!inside) {
        // Only count it when the whole accuracy circle is outside the boundary.
        const edgeDist = distanceToPolygonEdgeMeters(lat, lng, boundaryZone.polygonPoints);
        if (acc > 0 && edgeDist !== null && edgeDist < acc) return null;

        consecutiveOutside++;
        if (firstOutsideAt == null && now != null) firstOutsideAt = now;
        const longEnough = now == null || firstOutsideAt == null || now - firstOutsideAt >= minOutsideMs;
        if (!hasAlertedOutside && consecutiveOutside >= minOutsideFixes && longEnough) {
          hasAlertedOutside = true;
          return { type: 'left_campus', zoneName: boundaryZone.name, lat, lng, accuracy };
        }
      } else {
        consecutiveOutside = 0;
        firstOutsideAt = null;
        hasAlertedOutside = false;
      }
      return null;
    },
    isOutsideCampus() {
      return hasAlertedOutside;
    },
    reset() {
      consecutiveOutside = 0;
      firstOutsideAt = null;
      hasAlertedOutside = false;
    }
  };
};

/**
 * Pure batch evaluator for Faculty-side detection across all zones and boundary.
 */
export const evaluateStudentFixAgainstZones = ({
  student,
  zones = [],
  trackersMap,
  boundaryTrackersMap,
  timezone = 'Asia/Kolkata',
  sessionMaxAccuracy = TRACKING.DEFAULT_SESSION_ACCURACY
}) => {
  const redZones = zones.filter(z => z.isRedZone && !z.isCampusBoundary);
  const boundaryZone = zones.find(z => z.isCampusBoundary || z.zoneCategory === 'campus_boundary') || null;
  const studentId = student.studentUid || student.id;
  const events = [];

  if (!trackersMap.has(studentId)) {
    trackersMap.set(studentId, new Map());
  }
  const studentTrackers = trackersMap.get(studentId);
  const fixTimestamp = student.updatedAt ? new Date(student.updatedAt).getTime() : Date.now();

  let anyConfirmedRedZone = false;
  let activeRedZoneName = null;

  for (const rz of redZones) {
    if (!studentTrackers.has(rz.id)) {
      studentTrackers.set(rz.id, createBreachTracker(rz, { maxAccuracyMeters: sessionMaxAccuracy }));
    }
    const tracker = studentTrackers.get(rz.id);
    const ev = tracker.update({
      lat: Number(student.latitude),
      lng: Number(student.longitude),
      accuracy: Number(student.accuracy || 0),
      timestamp: fixTimestamp,
      timezone,
      maxAccuracyMeters: sessionMaxAccuracy
    });

    if (tracker.isCurrentlyInside()) {
      anyConfirmedRedZone = true;
      activeRedZoneName = rz.name;
    }

    if (ev && ev.type !== 'allowed_visit') {
      events.push({
        ...ev,
        zoneId: rz.id,
        zoneName: rz.name
      });
    }
  }

  let outsideCampus = false;
  if (boundaryZone && boundaryTrackersMap) {
    if (!boundaryTrackersMap.has(studentId)) {
      boundaryTrackersMap.set(studentId, createCampusBoundaryTracker(boundaryZone));
    }
    const bTracker = boundaryTrackersMap.get(studentId);
    const bEv = bTracker.update({
      lat: Number(student.latitude),
      lng: Number(student.longitude),
      accuracy: Number(student.accuracy || 0),
      timestamp: fixTimestamp
    });
    outsideCampus = bTracker.isOutsideCampus();
    if (bEv) {
      events.push({
        ...bEv,
        zoneId: boundaryZone.id,
        zoneName: boundaryZone.name
      });
    }
  }

  return {
    events,
    inRedZone: anyConfirmedRedZone,
    activeRedZoneName,
    outsideCampus
  };
};
