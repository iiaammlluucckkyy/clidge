/**
 * CLIDGE Campus Location & Zone Matching Utilities
 * A brand-new college always starts with ZERO default or fake zones.
 * Supports circle zones (center + radius), polygon zones, red zones, and campus boundary.
 */

export const CAMPUS_ZONES = [];

/**
 * Ray-casting point-in-polygon test for simple polygons.
 * @param {number} lat
 * @param {number} lng
 * @param {Array<{lat: number, lng: number}>} polygon
 * @returns {boolean}
 */
export const isPointInPolygon = (lat, lng, polygon) => {
  if (!Array.isArray(polygon) || polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = Number(polygon[i].lat);
    const yi = Number(polygon[i].lng);
    const xj = Number(polygon[j].lat);
    const yj = Number(polygon[j].lng);
    const denom = yj - yi;
    const intersect =
      ((yi > lng) !== (yj > lng)) &&
      (denom !== 0 && lat < ((xj - xi) * (lng - yi)) / denom + xi);
    if (intersect) inside = !inside;
  }
  return inside;
};

/**
 * Compute centroid and max vertex radius for a polygon.
 */
export const getPolygonBounds = (polygonPoints = []) => {
  if (!Array.isArray(polygonPoints) || polygonPoints.length === 0) {
    return { lat: 0, lng: 0, radius: 60 };
  }
  const lat = polygonPoints.reduce((s, p) => s + Number(p.lat), 0) / polygonPoints.length;
  const lng = polygonPoints.reduce((s, p) => s + Number(p.lng), 0) / polygonPoints.length;
  let maxR = 25;
  for (const pt of polygonPoints) {
    const d = calculateHaversineMeters(lat, lng, Number(pt.lat), Number(pt.lng));
    if (d !== null && d > maxR) maxR = Math.round(d);
  }
  return { lat, lng, radius: maxR };
};

/**
 * Minimum distance in meters from point (lat, lng) to polygon edges (flat-earth local approx).
 */
export const distanceToPolygonEdgeMeters = (lat, lng, polygonPoints = []) => {
  if (!Array.isArray(polygonPoints) || polygonPoints.length < 2) return null;
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.cos((lat * Math.PI) / 180);

  let minDist = Infinity;
  for (let i = 0, j = polygonPoints.length - 1; i < polygonPoints.length; j = i++) {
    const ax = (Number(polygonPoints[j].lng) - lng) * metersPerDegLng;
    const ay = (Number(polygonPoints[j].lat) - lat) * metersPerDegLat;
    const bx = (Number(polygonPoints[i].lng) - lng) * metersPerDegLng;
    const by = (Number(polygonPoints[i].lat) - lat) * metersPerDegLat;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 0) {
      t = Math.max(0, Math.min(1, (-ax * dx - ay * dy) / lenSq));
    }
    const px = ax + t * dx;
    const py = ay + t * dy;
    const d = Math.hypot(px, py);
    if (d < minDist) minDist = d;
  }
  return minDist === Infinity ? null : minDist;
};

/**
 * Fraction of the accuracy disk (radius A around point P) that overlaps the zone circle (radius R at distance d).
 * Returns a number in [0, 1].
 */
export const circleOverlapFraction = (distanceMeters, accuracyMeters, zoneRadiusMeters) => {
  const A = Number(accuracyMeters) || 0;
  const R = Number(zoneRadiusMeters) || 60;
  const d = Math.max(0, Number(distanceMeters) || 0);
  if (A <= 0) return d <= R ? 1 : 0;

  if (d >= R + A) return 0; // Disjoint
  if (d + A <= R) return 1; // Accuracy circle completely inside zone
  if (d + R <= A) return (R * R) / (A * A); // Zone completely inside larger accuracy circle

  const r1 = A;
  const r2 = R;
  const part1 = r1 * r1 * Math.acos(Math.max(-1, Math.min(1, (d * d + r1 * r1 - r2 * r2) / (2 * d * r1))));
  const part2 = r2 * r2 * Math.acos(Math.max(-1, Math.min(1, (d * d + r2 * r2 - r1 * r1) / (2 * d * r2))));
  const radTerm = Math.max(0, (-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2));
  const part3 = 0.5 * Math.sqrt(radTerm);
  const intersectionArea = part1 + part2 - part3;
  const accuracyArea = Math.PI * r1 * r1;
  return accuracyArea > 0 ? Math.max(0, Math.min(1, intersectionArea / accuracyArea)) : 0;
};

/**
 * Great-circle Haversine distance in meters.
 */
export const calculateHaversineMeters = (lat1, lon1, lat2, lon2) => {
  if (
    lat1 === undefined || lon1 === undefined ||
    lat2 === undefined || lon2 === undefined ||
    lat1 === null || lon1 === null || lat2 === null || lon2 === null
  ) {
    return null;
  }
  const nLat1 = Number(lat1);
  const nLon1 = Number(lon1);
  const nLat2 = Number(lat2);
  const nLon2 = Number(lon2);
  if ([nLat1, nLon1, nLat2, nLon2].some(Number.isNaN)) return null;

  const R = 6371000;
  const phi1 = (nLat1 * Math.PI) / 180;
  const phi2 = (nLat2 * Math.PI) / 180;
  const deltaPhi = ((nLat2 - nLat1) * Math.PI) / 180;
  const deltaLambda = ((nLon2 - nLon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
};

/**
 * Finds the nearest matching zone (excluding campus boundary, which surrounds all buildings)
 * ONLY if (lat, lng) is strictly inside circle radius or polygon points.
 */
export const matchCampusZone = (lat, lng, zones = []) => {
  if (!Array.isArray(zones) || zones.length === 0) return null;
  let bestMatch = null;
  let bestDist = Infinity;

  for (const zone of zones) {
    // Campus boundary is an outer perimeter, not a named building landmark
    if (zone.isCampusBoundary || zone.zoneCategory === 'campus_boundary') continue;

    if (zone.zoneType === 'polygon' && Array.isArray(zone.polygonPoints) && zone.polygonPoints.length >= 3) {
      if (isPointInPolygon(lat, lng, zone.polygonPoints)) {
        const { lat: cLat, lng: cLng } = getPolygonBounds(zone.polygonPoints);
        const dist = calculateHaversineMeters(lat, lng, cLat, cLng) ?? 0;
        if (dist < bestDist) {
          bestDist = dist;
          bestMatch = { ...zone, distanceMeters: Math.round(dist) };
        }
      }
      continue;
    }

    const zLat = Number(zone.latitude ?? zone.center?.lat);
    const zLng = Number(zone.longitude ?? zone.center?.lng);
    const zRadius = Number(zone.radius ?? zone.radiusMeters ?? 60);
    const dist = calculateHaversineMeters(lat, lng, zLat, zLng);
    if (dist !== null && dist <= zRadius && dist < bestDist) {
      bestDist = dist;
      bestMatch = { ...zone, distanceMeters: Math.round(dist), radius: zRadius };
    }
  }

  return bestMatch;
};

/**
 * Resolves a coordinate against the college's configured zones.
 */
export const getCampusLandmark = (lat, lng, zones = []) => {
  if (lat === undefined || lng === undefined || lat === null || lng === null) {
    return {
      landmark: 'Waiting for GPS...',
      isInside: false,
      distanceMeters: null,
      zone: null
    };
  }

  const matched = matchCampusZone(lat, lng, zones);
  if (matched) {
    return {
      landmark: matched.name,
      isInside: true,
      distanceMeters: matched.distanceMeters,
      color: matched.isRedZone ? '#e11d48' : (matched.color || '#06b6d4'),
      zone: matched
    };
  }

  return {
    landmark: null,
    isInside: false,
    distanceMeters: null,
    zone: null
  };
};
