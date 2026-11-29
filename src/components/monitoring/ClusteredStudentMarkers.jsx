import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import { MarkerClusterGroup } from 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';

const escapeHtml = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatRelTime = (isoString) => {
  if (!isoString) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 1000));
  if (diffSec < 5) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  return new Date(isoString).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

const getMarkerColor = (student) => {
  if (student.isDemo) return '#8b5cf6';
  switch (student.computedStatus) {
    case 'IN RED ZONE':
      return '#e11d48';
    case 'OUTSIDE CAMPUS':
      return '#7c3aed';
    case 'LIVE':
      return '#10b981';
    case 'STALE':
      return '#f59e0b';
    case 'GPS OFF':
      return '#ea580c';
    case 'OFFLINE':
    case 'STOPPED':
    default:
      return '#64748b';
  }
};

const createStudentPinIcon = (student, isSelected) => {
  const isDemo = Boolean(student.isDemo);
  const tag = isDemo ? 'DEMO' : student.computedStatus;
  const color = getMarkerColor(student);
  const isRedZone = student.computedStatus === 'IN RED ZONE';
  const isLive = student.computedStatus === 'LIVE';

  const roll = (student.regNumber || student.rollNumber || '').trim();
  const initial = (student.name || 'S').charAt(0).toUpperCase();
  const badgeLabel = roll ? roll.slice(-4) : initial;

  const shouldPulse = !isDemo && (isRedZone || isLive);
  const pulseAnim = isRedZone
    ? 'animation: clidgePing 1s cubic-bezier(0,0,0.2,1) infinite;'
    : isLive
    ? 'animation: ping 1.6s cubic-bezier(0,0,0.2,1) infinite;'
    : '';

  return L.divIcon({
    className: 'custom-live-student',
    html: `
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:44px;height:44px;transform:translate(-50%,-50%);cursor:pointer;">
        ${shouldPulse ? `<div style="position:absolute;width:40px;height:40px;border-radius:50%;background:${color};opacity:0.42;${pulseAnim}"></div>` : ''}
        <div style="position:relative;min-width:28px;height:28px;padding:0 5px;border-radius:9999px;background:${isRedZone ? '#881337' : '#061727'};border:2.5px solid ${isSelected ? '#38bdf8' : color};color:white;display:flex;align-items:center;justify-content:center;font-size:${roll ? '9px' : '11px'};font-weight:800;box-shadow:0 3px 10px rgba(0,0,0,0.5);${isSelected ? 'transform:scale(1.18);' : ''}">
          ${escapeHtml(badgeLabel)}
        </div>
        <div style="position:absolute;bottom:-9px;padding:1px 5px;border-radius:5px;background:${color};color:white;font-size:8px;font-weight:800;white-space:nowrap;box-shadow:0 2px 4px rgba(0,0,0,0.35);">
          ${escapeHtml(tag)}
        </div>
      </div>
    `,
    iconSize: [44, 44],
    iconAnchor: [22, 22]
  });
};

const buildPopupContent = (std, alertCount, onOpenDetails, onShowPath) => {
  const wrap = document.createElement('div');
  wrap.className = 'p-3 text-xs text-slate-900 space-y-1.5 min-w-[235px]';

  const statusText = std.isDemo ? 'DEMO' : std.computedStatus;
  const color = getMarkerColor(std);
  const joinedStr = std.joinedAt
    ? new Date(std.joinedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : 'Active';

  wrap.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
      <strong style="font-size:13px;color:#0f172a;">${escapeHtml(std.name)}</strong>
      <span style="padding:2px 7px;border-radius:9999px;font-size:9px;font-weight:800;background:${color};color:#fff;white-space:nowrap;">
        ${escapeHtml(statusText)}
      </span>
    </div>
    ${std.regNumber || std.rollNumber ? `<div style="font-family:monospace;font-size:10px;color:#475569;">Roll: ${escapeHtml(std.regNumber || std.rollNumber)} • ${escapeHtml(std.department || 'General')} (${escapeHtml(std.year || 'Student')})</div>` : ''}
    ${std.email ? `<div style="font-size:10px;color:#64748b;">${escapeHtml(std.email)}</div>` : ''}
    <div style="color:#0e7490;font-weight:700;">${escapeHtml(std.zoneName ? `📍 ${std.zoneName}` : (std.placeName || 'Locating...'))}</div>
    <div style="font-family:monospace;font-size:10px;color:#475569;">
      ${Number(std.latitude).toFixed(6)}, ${Number(std.longitude).toFixed(6)}
    </div>
    <div style="font-size:11px;color:#475569;">
      Accuracy: ±${escapeHtml(std.accuracy ?? '?')}m • Updated ${escapeHtml(formatRelTime(std.updatedAt))}
    </div>
    <div style="font-size:10px;color:#64748b;">
      Joined: ${escapeHtml(joinedStr)} • Violations: <strong style="color:${alertCount > 0 ? '#e11d48' : '#0f172a'}">${alertCount}</strong>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;padding-top:6px;border-top:1px solid #e2e8f0;">
      <button type="button" data-action="details" style="padding:4px 8px;border-radius:8px;background:#0f172a;color:#fff;font-size:10px;font-weight:700;border:none;cursor:pointer;">Full Details</button>
      ${!std.isDemo ? `<button type="button" data-action="path" style="padding:4px 8px;border-radius:8px;background:#e0f2fe;color:#0369a1;font-size:10px;font-weight:700;border:none;cursor:pointer;">Show Path</button>` : ''}
      <a href="https://www.google.com/maps?q=${encodeURIComponent(Number(std.latitude))},${encodeURIComponent(Number(std.longitude))}" target="_blank" rel="noopener noreferrer" style="padding:4px 8px;border-radius:8px;background:#f1f5f9;color:#0e7490;font-size:10px;font-weight:700;text-decoration:none;">Google Maps ↗</a>
    </div>
  `;

  const detailsBtn = wrap.querySelector('[data-action="details"]');
  if (detailsBtn) {
    detailsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onOpenDetails?.(std);
    });
  }
  const pathBtn = wrap.querySelector('[data-action="path"]');
  if (pathBtn) {
    pathBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onShowPath?.(std);
    });
  }

  return wrap;
};

/**
 * Renders 100+ student markers cleanly with Leaflet.markercluster.
 * Updates positions, icons, accuracy circles, and popups IN PLACE without recreating all layers.
 */
export const ClusteredStudentMarkers = ({
  students = [],
  alerts = [],
  selectedStudentId,
  focusRequest,
  onSelectStudent,
  onOpenDetails,
  onShowPath
}) => {
  const map = useMap();
  const clusterGroupRef = useRef(null);
  const circleLayerRef = useRef(null);
  const entriesRef = useRef(new Map()); // id -> { marker, circle, iconKey, student }

  const callbacksRef = useRef({ onSelectStudent, onOpenDetails, onShowPath });
  useEffect(() => {
    callbacksRef.current = { onSelectStudent, onOpenDetails, onShowPath };
  }, [onSelectStudent, onOpenDetails, onShowPath]);

  // Initialize cluster group & accuracy layer once
  useEffect(() => {
    const clusterGroup = new MarkerClusterGroup({
      chunkedLoading: true,
      maxClusterRadius: 48,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      zoomToBoundsOnClick: true,
      iconCreateFunction: (cluster) => {
        const children = cluster.getAllChildMarkers();
        const count = cluster.getChildCount();
        const hasRedZone = children.some(m => m.options?.clidgeRedZone);
        const bg = hasRedZone ? '#e11d48' : '#0891b2';
        return L.divIcon({
          html: `<div style="width:36px;height:36px;border-radius:9999px;background:${bg};color:#fff;border:3px solid #fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;box-shadow:0 4px 12px rgba(0,0,0,0.45);">${count}</div>`,
          className: 'clidge-cluster-icon',
          iconSize: L.point(36, 36)
        });
      }
    });

    const circleLayer = L.layerGroup();
    map.addLayer(circleLayer);
    map.addLayer(clusterGroup);

    clusterGroupRef.current = clusterGroup;
    circleLayerRef.current = circleLayer;

    return () => {
      map.removeLayer(clusterGroup);
      map.removeLayer(circleLayer);
      entriesRef.current.clear();
    };
  }, [map]);

  // Sync student markers & accuracy circles in place
  useEffect(() => {
    const clusterGroup = clusterGroupRef.current;
    const circleLayer = circleLayerRef.current;
    if (!clusterGroup || !circleLayer) return;

    const violationCounts = {};
    for (const al of alerts) {
      if (al.type === 'enter' || al.type === 'still_inside') {
        violationCounts[al.studentUid] = (violationCounts[al.studentUid] || 0) + 1;
      }
    }

    const activeIds = new Set();

    for (const std of students) {
      const id = std.id || std.studentUid;
      if (std.latitude == null || std.longitude == null) continue;
      activeIds.add(id);

      const lat = Number(std.latitude);
      const lng = Number(std.longitude);
      const acc = Number(std.accuracy) || 0;
      const isSelected = selectedStudentId === id;
      const isRed = std.computedStatus === 'IN RED ZONE';
      const color = getMarkerColor(std);
      const roll = (std.regNumber || std.rollNumber || '').trim();
      const iconKey = `${std.computedStatus}|${isSelected}|${roll}|${std.name}|${Boolean(std.isDemo)}`;

      let entry = entriesRef.current.get(id);
      if (!entry) {
        const marker = L.marker([lat, lng], {
          icon: createStudentPinIcon(std, isSelected),
          clidgeRedZone: isRed
        });

        marker.on('click', () => {
          const latestStd = entriesRef.current.get(id)?.student || std;
          callbacksRef.current.onSelectStudent?.(latestStd);
        });

        marker.bindPopup(
          () => {
            const latestStd = entriesRef.current.get(id)?.student || std;
            return buildPopupContent(
              latestStd,
              violationCounts[id] || 0,
              callbacksRef.current.onOpenDetails,
              callbacksRef.current.onShowPath
            );
          },
          { maxWidth: 280 }
        );

        const circle = L.circle([lat, lng], {
          radius: acc,
          color,
          fillColor: color,
          fillOpacity: 0.14,
          weight: 1.2
        });

        if (acc > 0) circleLayer.addLayer(circle);
        clusterGroup.addLayer(marker);

        entry = { marker, circle, iconKey, student: std };
        entriesRef.current.set(id, entry);
      } else {
        entry.student = std;
        entry.marker.options.clidgeRedZone = isRed;
        entry.marker.setLatLng([lat, lng]);

        if (entry.iconKey !== iconKey) {
          entry.marker.setIcon(createStudentPinIcon(std, isSelected));
          entry.iconKey = iconKey;
          // Trigger cluster color refresh when red-zone state changes
          clusterGroup.refreshClusters?.(entry.marker);
        }

        if (entry.marker.isPopupOpen()) {
          entry.marker.setPopupContent(
            buildPopupContent(
              std,
              violationCounts[id] || 0,
              callbacksRef.current.onOpenDetails,
              callbacksRef.current.onShowPath
            )
          );
        }

        if (acc > 0) {
          entry.circle.setLatLng([lat, lng]);
          entry.circle.setRadius(acc);
          entry.circle.setStyle({ color, fillColor: color });
          if (!circleLayer.hasLayer(entry.circle)) {
            circleLayer.addLayer(entry.circle);
          }
        } else if (circleLayer.hasLayer(entry.circle)) {
          circleLayer.removeLayer(entry.circle);
        }
      }
    }

    // Remove students that left filter/search/session
    for (const [id, entry] of entriesRef.current.entries()) {
      if (!activeIds.has(id)) {
        clusterGroup.removeLayer(entry.marker);
        circleLayer.removeLayer(entry.circle);
        entriesRef.current.delete(id);
      }
    }
  }, [students, alerts, selectedStudentId]);

  // Expand cluster & open popup when a student is clicked in the side panel
  useEffect(() => {
    if (!focusRequest?.id || !clusterGroupRef.current) return;
    const entry = entriesRef.current.get(focusRequest.id);
    if (!entry) return;
    clusterGroupRef.current.zoomToShowLayer(entry.marker, () => {
      entry.marker.openPopup();
    });
  }, [focusRequest]);

  return null;
};

export default ClusteredStudentMarkers;
