/**
 * CLIDGE GPS Quality Filters & Stationary Smoothing
 * Pure helpers (no React / Firestore dependencies) so both LocationContext and tests use identical math.
 */

import { TRACKING } from '../config/tracking.js';
import { calculateHaversineMeters } from '../data/campusZones.js';

/**
 * Reject sudden GPS teleport jumps that imply impossible walking/running speed (> maxSpeedKmh).
 * Returns { accepted: boolean, speedKmh: number, distanceMeters: number, reason?: string }.
 */
export const filterSpeedJump = (prevFix, newFix, maxSpeedKmh = TRACKING.MAX_SPEED_KMH) => {
  if (!prevFix || prevFix.lat == null || prevFix.lng == null) {
    return { accepted: true, speedKmh: 0, distanceMeters: 0 };
  }

  const distMeters = calculateHaversineMeters(prevFix.lat, prevFix.lng, newFix.lat, newFix.lng);
  if (distMeters === null) {
    return { accepted: true, speedKmh: 0, distanceMeters: 0 };
  }

  const prevTime = Number(prevFix.timestamp || 0);
  const currTime = Number(newFix.timestamp || Date.now());
  const elapsedSec = (currTime - prevTime) / 1000;

  // If the previous fix is stale (> 2 minutes old), do not reject new position as teleportation
  if (elapsedSec <= 0 || elapsedSec > 120) {
    return { accepted: true, speedKmh: 0, distanceMeters: distMeters };
  }

  const effectiveSec = Math.max(0.5, elapsedSec);
  const speedKmh = (distMeters / effectiveSec) * 3.6;

  if (distMeters >= TRACKING.MIN_JUMP_CHECK_METERS && speedKmh > maxSpeedKmh) {
    return {
      accepted: false,
      speedKmh: Math.round(speedKmh * 10) / 10,
      distanceMeters: distMeters,
      reason: `Rejected impossible speed jump (${Math.round(speedKmh)} km/h over ${Math.round(distMeters)}m)`
    };
  }

  return {
    accepted: true,
    speedKmh: Math.round(speedKmh * 10) / 10,
    distanceMeters: distMeters
  };
};

/**
 * Average the last N good fixes when the student is stationary (within stationaryRadiusMeters).
 * Preserves responsiveness while walking by returning the latest raw fix when moving.
 */
export const smoothStationaryFixes = (
  recentFixes = [],
  windowSize = TRACKING.SMOOTH_WINDOW,
  stationaryRadiusMeters = TRACKING.STATIONARY_RADIUS_METERS
) => {
  if (!Array.isArray(recentFixes) || recentFixes.length === 0) return null;
  const slice = recentFixes.slice(-Math.max(1, windowSize));
  const latest = slice[slice.length - 1];
  if (slice.length === 1) return { lat: latest.lat, lng: latest.lng, accuracy: latest.accuracy, smoothed: false };

  // Check if all recent fixes stay within stationaryRadiusMeters of the latest point
  let isStationary = true;
  for (const fix of slice) {
    const d = calculateHaversineMeters(fix.lat, fix.lng, latest.lat, latest.lng);
    if (d !== null && d > stationaryRadiusMeters) {
      isStationary = false;
      break;
    }
  }

  if (!isStationary) {
    return { lat: latest.lat, lng: latest.lng, accuracy: latest.accuracy, smoothed: false };
  }

  // Inverse-accuracy weighted average (sharper fixes weigh slightly more)
  let sumWeight = 0;
  let sumLat = 0;
  let sumLng = 0;
  for (const fix of slice) {
    const acc = Math.max(3, Number(fix.accuracy) || 20);
    const weight = 1 / acc;
    sumWeight += weight;
    sumLat += Number(fix.lat) * weight;
    sumLng += Number(fix.lng) * weight;
  }

  return {
    lat: sumLat / sumWeight,
    lng: sumLng / sumWeight,
    accuracy: latest.accuracy,
    smoothed: true
  };
};
