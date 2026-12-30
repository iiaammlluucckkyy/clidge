import React, { useState, useEffect, useRef } from 'react';
import { MapContainer, Marker, Popup, Circle, Polygon, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import {
  MapPin,
  PlusCircle,
  Trash2,
  AlertCircle,
  CheckCircle2,
  LocateFixed,
  Compass,
  ShieldAlert,
  Shield,
  Undo2,
  Clock,
  Globe
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLocation } from '../../context/LocationContext';
import { TRACKING } from '../../config/tracking';
import { createCollegeZone, deleteCollegeZone } from '../../services/zoneService';
import { WorldTileLayers, MapStyleSwitcher } from '../map/WorldMapLayerSwitcher';
import Button from '../common/Button';
import { escapeHtml, safeColor } from '../../utils/sanitize.js';

const WORLD_CENTER = [20, 0];

const ZONE_COLORS = [
  { label: 'Cyan', hex: '#06b6d4' },
  { label: 'Emerald', hex: '#10b981' },
  { label: 'Orange (Canteen)', hex: '#f97316' },
  { label: 'Pink (Hostel)', hex: '#ec4899' },
  { label: 'Violet', hex: '#8b5cf6' },
  { label: 'Amber', hex: '#f59e0b' }
];

const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const MapClickHandler = ({ onSelectPoint }) => {
  useMapEvents({
    click(e) {
      onSelectPoint(e.latlng.lat, e.latlng.lng);
    }
  });
  return null;
};

const FlyToHelper = ({ target }) => {
  const map = useMap();
  const lastRef = useRef('');
  useEffect(() => {
    if (!target) return;
    const key = `${target.lat.toFixed(5)},${target.lng.toFixed(5)},${target.zoom}`;
    if (lastRef.current !== key) {
      lastRef.current = key;
      map.flyTo([target.lat, target.lng], target.zoom, { duration: 1.0 });
    }
  }, [target, map]);
  return null;
};

const createZoneIcon = (name, color = '#06b6d4', isDraft = false, isRedZone = false, isBoundary = false) => {
  const badgeIcon = isDraft ? '📌' : isRedZone ? '⛔' : isBoundary ? '🛡️' : '📍';
  const resolvedColor = isRedZone ? '#e11d48' : isBoundary ? '#8b5cf6' : safeColor(color);
  return L.divIcon({
    className: 'custom-zone-pin',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="background:${isDraft ? '#f59e0b' : isRedZone ? '#881337' : '#0f172a'};color:${isDraft ? '#ffffff' : '#ffffff'};border:1.5px solid ${resolvedColor};padding:3px 8px;border-radius:8px;font-size:10px;font-weight:800;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,0.45);">
          ${badgeIcon} ${isDraft ? 'New Zone' : escapeHtml(name)}
        </div>
        <div style="width:10px;height:10px;background:${resolvedColor};border:2px solid white;border-radius:50%;margin-top:2px;"></div>
      </div>
    `,
    iconSize: [0, 0]
  });
};

const createVertexIcon = (idx, color = '#e11d48') =>
  L.divIcon({
    className: 'custom-vertex-pin',
    html: `<div style="width:18px;height:18px;border-radius:9999px;background:${safeColor(color, '#e11d48')};border:2px solid #fff;color:#fff;font-size:9px;font-weight:800;display:flex;align-items:center;justify-content:center;transform:translate(-50%,-50%);box-shadow:0 2px 6px rgba(0,0,0,0.45);">${idx + 1}</div>`,
    iconSize: [18, 18]
  });

const pad2 = (n) => String(n).padStart(2, '0');

export const FacultyZonesManager = () => {
  const { currentUser, collegeTimezone } = useAuth();
  const { collegeZones, previewCoordinates, centerOnMyGps } = useLocation();

  const [mapStyle, setMapStyle] = useState('satellite-labels');
  const [flyTarget, setFlyTarget] = useState(null);

  // Zone configuration state
  const [zoneCategory, setZoneCategory] = useState('normal'); // 'normal' | 'red_zone' | 'campus_boundary'
  const [zoneType, setZoneType] = useState('circle'); // 'circle' | 'polygon'
  const [draftName, setDraftName] = useState('');
  const [draftRadius, setDraftRadius] = useState(60);
  const [draftColor, setDraftColor] = useState('#06b6d4');
  const [pickedCoords, setPickedCoords] = useState(null);
  const [polygonPoints, setPolygonPoints] = useState([]);

  // Feature 2: Allowed Time Windows & Grace Period for Red Zones
  const [allowedWindows, setAllowedWindows] = useState([]);
  const [winLabel, setWinLabel] = useState('Lunch Break');
  const [winStart, setWinStart] = useState('12:30');
  const [winEnd, setWinEnd] = useState('13:30');
  const [winDays, setWinDays] = useState([]);
  const [gracePeriodMinutes, setGracePeriodMinutes] = useState(TRACKING.GRACE_PERIOD_MINUTES);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Auto-select polygon mode for Campus Boundary
  useEffect(() => {
    if (zoneCategory === 'campus_boundary') {
      setZoneType('polygon');
      if (!draftName.trim()) setDraftName('Campus Boundary');
    } else if (zoneCategory === 'red_zone') {
      setDraftColor('#e11d48');
    } else if (draftColor === '#e11d48') {
      setDraftColor('#06b6d4');
    }
  }, [zoneCategory]);

  const trustedPreview =
    previewCoordinates && (previewCoordinates.accuracy ?? 0) <= TRACKING.APPROX_LOCATION_METERS
      ? previewCoordinates
      : null;
  const initialCenter = trustedPreview
    ? [trustedPreview.lat, trustedPreview.lng]
    : collegeZones.length > 0
    ? [Number(collegeZones[0].latitude), Number(collegeZones[0].longitude)]
    : WORLD_CENTER;
  const initialZoom = trustedPreview || collegeZones.length > 0 ? 17 : 2;

  const handleMapTap = (lat, lng) => {
    if (zoneType === 'polygon') {
      setPolygonPoints(prev => [...prev, { lat, lng }]);
    } else {
      setPickedCoords({ lat, lng });
    }
  };

  const handleUseMyGps = async () => {
    setErrorMsg('');
    try {
      const coords = await centerOnMyGps();
      if ((coords.accuracy ?? 0) > TRACKING.APPROX_LOCATION_METERS) {
        setErrorMsg(
          `This device only gives an approximate location (about ${coords.accuracy} m off), so it was not used. Laptops have no GPS. Tap the exact spot on the map, or use a phone outdoors.`
        );
        return;
      }
      if (zoneType === 'polygon') {
        setPolygonPoints(prev => [...prev, { lat: coords.lat, lng: coords.lng }]);
      } else {
        setPickedCoords({ lat: coords.lat, lng: coords.lng });
      }
      setFlyTarget({ lat: coords.lat, lng: coords.lng, zoom: 19 });
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleAddWindow = () => {
    const [sh, sm] = winStart.split(':').map(Number);
    const [eh, em] = winEnd.split(':').map(Number);
    if (Number.isNaN(sh) || Number.isNaN(eh)) return;
    if (eh * 60 + em <= sh * 60 + sm) {
      setErrorMsg('Window end time must be after start time.');
      return;
    }
    setErrorMsg('');
    setAllowedWindows(prev => [
      ...prev,
      {
        id: `win-${Date.now()}`,
        label: winLabel.trim() || `${winStart}–${winEnd}`,
        startHour: sh,
        startMin: sm,
        endHour: eh,
        endMin: em,
        days: [...winDays]
      }
    ]);
  };

  const toggleDayChip = (day) => {
    setWinDays(prev =>
      prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]
    );
  };

  const handleSaveZone = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!draftName.trim()) {
      setErrorMsg('Please enter a name for this zone.');
      return;
    }
    if (zoneType === 'polygon' && polygonPoints.length < 3) {
      setErrorMsg('Polygon mode: tap at least 3 corner points on the satellite map first.');
      return;
    }
    if (zoneType === 'circle' && !pickedCoords) {
      setErrorMsg('Circle mode: tap a point on the satellite map or click "Use my GPS" first.');
      return;
    }

    setSaving(true);
    try {
      await createCollegeZone(
        {
          name: draftName.trim(),
          latitude: pickedCoords?.lat,
          longitude: pickedCoords?.lng,
          radius: Number(draftRadius) || 60,
          color: draftColor,
          zoneCategory,
          isRedZone: zoneCategory === 'red_zone',
          isCampusBoundary: zoneCategory === 'campus_boundary',
          zoneType,
          polygonPoints,
          allowedWindows: zoneCategory === 'red_zone' ? allowedWindows : [],
          gracePeriodMinutes
        },
        currentUser
      );
      setSuccessMsg(`Saved ${zoneCategory === 'red_zone' ? 'Red Zone' : zoneCategory === 'campus_boundary' ? 'Campus Boundary' : 'Zone'} "${draftName.trim()}".`);
      setDraftName('');
      setPickedCoords(null);
      setPolygonPoints([]);
      setAllowedWindows([]);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteZone = async (zoneId) => {
    setErrorMsg('');
    try {
      await deleteCollegeZone(zoneId, currentUser);
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const previewStrokeColor =
    zoneCategory === 'red_zone' ? '#e11d48' : zoneCategory === 'campus_boundary' ? '#8b5cf6' : '#f59e0b';

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-navy-900 rounded-3xl p-4 sm:p-5 border border-slate-200/80 dark:border-navy-800 shadow-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-navy-950 dark:text-white flex items-center gap-2">
            <Compass className="w-5 h-5 text-cyan-600" /> Campus Zones, Red Zones &amp; Boundary Builder
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Zoom in cleanly (up to zoom 22) to trace exact buildings as a <strong>Circle</strong> or <strong>Polygon</strong>. Mark <strong>Red Zones</strong> with allowed hours or draw a <strong>Campus Boundary</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-navy-800 text-slate-600 dark:text-slate-300 flex items-center gap-1">
            <Globe className="w-3.5 h-3.5 text-cyan-600" /> TZ: {collegeTimezone}
          </span>
          <Button type="button" variant="cyan" size="sm" icon={LocateFixed} onClick={handleUseMyGps}>
            Use my GPS position
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Interactive High-Zoom Satellite Map */}
        <div className="lg:col-span-7 bg-white dark:bg-navy-900 rounded-3xl border border-slate-200/80 dark:border-navy-800 shadow-card overflow-hidden">
          <div className="p-3 border-b border-slate-100 dark:border-navy-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-navy-900 dark:text-white">
              {zoneType === 'polygon'
                ? `Polygon Mode: Tap corners (${polygonPoints.length} points selected)`
                : 'Circle Mode: Tap building center on map'}
            </span>
            <div className="flex items-center gap-2">
              {zoneType === 'polygon' && polygonPoints.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setPolygonPoints(p => p.slice(0, -1))}
                    className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-navy-800 font-bold flex items-center gap-1"
                  >
                    <Undo2 className="w-3 h-3" /> Undo
                  </button>
                  <button
                    type="button"
                    onClick={() => setPolygonPoints([])}
                    className="px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-bold"
                  >
                    Clear
                  </button>
                </>
              )}
              <MapStyleSwitcher mapStyle={mapStyle} setMapStyle={setMapStyle} />
            </div>
          </div>

          <div className="h-[460px] sm:h-[540px] w-full relative">
            <MapContainer
              center={initialCenter}
              zoom={initialZoom}
              maxZoom={TRACKING.MAP_MAX_ZOOM}
              scrollWheelZoom={true}
              className="h-full w-full cursor-crosshair z-0"
            >
              <MapClickHandler onSelectPoint={handleMapTap} />
              <FlyToHelper target={flyTarget} />
              <WorldTileLayers mapStyle={mapStyle} />

              {/* Existing Saved Zones */}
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
                          fillOpacity: isRed ? 0.25 : isBoundary ? 0.06 : 0.18,
                          weight: isBoundary ? 2.5 : 2,
                          dashArray: isBoundary ? '8, 6' : null
                        }}
                      />
                    ) : (
                      <Circle
                        center={[Number(zone.latitude), Number(zone.longitude)]}
                        radius={Number(zone.radius) || 60}
                        pathOptions={{
                          color: strokeColor,
                          fillColor: strokeColor,
                          fillOpacity: isRed ? 0.25 : 0.18,
                          weight: 2
                        }}
                      />
                    )}
                    <Marker
                      position={[Number(zone.latitude), Number(zone.longitude)]}
                      icon={createZoneIcon(zone.name, zone.color || '#06b6d4', false, isRed, isBoundary)}
                    >
                      <Popup>
                        <div className="p-2.5 text-xs text-navy-950 space-y-1">
                          <p className="font-bold">
                            {isRed ? '⛔ ' : isBoundary ? '🛡️ ' : ''}{zone.name}
                          </p>
                          <p className="text-slate-500">
                            {zone.zoneType === 'polygon' ? `Polygon (${zone.polygonPoints?.length || 0} vertices)` : `Radius: ${zone.radius}m`}
                          </p>
                          {zone.allowedWindows?.length > 0 && (
                            <p className="text-[11px] text-emerald-700 font-semibold">
                              Allowed windows: {zone.allowedWindows.map(w => w.label).join(', ')}
                            </p>
                          )}
                        </div>
                      </Popup>
                    </Marker>
                  </React.Fragment>
                );
              })}

              {/* Draft Circle Preview */}
              {zoneType === 'circle' && pickedCoords && (
                <>
                  <Circle
                    center={[pickedCoords.lat, pickedCoords.lng]}
                    radius={Number(draftRadius) || 60}
                    pathOptions={{
                      color: previewStrokeColor,
                      fillColor: previewStrokeColor,
                      fillOpacity: 0.25,
                      weight: 2.5,
                      dashArray: '5, 5'
                    }}
                  />
                  <Marker
                    position={[pickedCoords.lat, pickedCoords.lng]}
                    icon={createZoneIcon(draftName || 'New Zone', previewStrokeColor, true, zoneCategory === 'red_zone')}
                  />
                </>
              )}

              {/* Draft Polygon Preview */}
              {zoneType === 'polygon' && polygonPoints.length > 0 && (
                <>
                  {polygonPoints.length >= 3 && (
                    <Polygon
                      positions={polygonPoints.map(p => [p.lat, p.lng])}
                      pathOptions={{
                        color: previewStrokeColor,
                        fillColor: previewStrokeColor,
                        fillOpacity: 0.22,
                        weight: 2.5,
                        dashArray: '5, 5'
                      }}
                    />
                  )}
                  {polygonPoints.map((pt, idx) => (
                    <Marker
                      key={`v-${idx}`}
                      position={[pt.lat, pt.lng]}
                      icon={createVertexIcon(idx, previewStrokeColor)}
                    />
                  ))}
                </>
              )}
            </MapContainer>
          </div>
        </div>

        {/* Right: Zone Editor Form & Saved List */}
        <div className="lg:col-span-5 space-y-5">
          <form
            onSubmit={handleSaveZone}
            className="bg-white dark:bg-navy-900 rounded-3xl p-5 border border-slate-200/80 dark:border-navy-800 shadow-card space-y-4 text-xs"
          >
            <h3 className="text-sm font-extrabold text-navy-950 dark:text-white flex items-center gap-1.5">
              <PlusCircle className="w-4 h-4 text-cyan-600" /> Configure &amp; Save Zone
            </h3>

            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* Zone Category: Normal vs Red Zone vs Campus Boundary */}
            <div>
              <label className="block font-bold uppercase text-[10px] text-navy-900 dark:text-slate-300 mb-1.5">
                Zone Type / Security Level
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => setZoneCategory('normal')}
                  className={`p-2 rounded-xl border-2 font-bold text-center transition-all ${
                    zoneCategory === 'normal'
                      ? 'border-cyan-500 bg-cyan-50 dark:bg-cyan-950/50 text-cyan-800 dark:text-cyan-200'
                      : 'border-slate-200 dark:border-navy-700 text-slate-500'
                  }`}
                >
                  📍 Normal
                </button>
                <button
                  type="button"
                  onClick={() => setZoneCategory('red_zone')}
                  className={`p-2 rounded-xl border-2 font-bold text-center transition-all ${
                    zoneCategory === 'red_zone'
                      ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-200'
                      : 'border-slate-200 dark:border-navy-700 text-slate-500'
                  }`}
                >
                  ⛔ Red Zone
                </button>
                <button
                  type="button"
                  onClick={() => setZoneCategory('campus_boundary')}
                  className={`p-2 rounded-xl border-2 font-bold text-center transition-all ${
                    zoneCategory === 'campus_boundary'
                      ? 'border-violet-500 bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-200'
                      : 'border-slate-200 dark:border-navy-700 text-slate-500'
                  }`}
                >
                  🛡️ Boundary
                </button>
              </div>
            </div>

            {/* Shape Switcher (Circle vs Polygon) */}
            {zoneCategory !== 'campus_boundary' && (
              <div>
                <label className="block font-bold uppercase text-[10px] text-navy-900 dark:text-slate-300 mb-1.5">
                  Drawing Shape
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setZoneType('circle')}
                    className={`py-2 px-3 rounded-xl border font-bold ${
                      zoneType === 'circle'
                        ? 'bg-navy-950 dark:bg-cyan-600 text-white border-transparent'
                        : 'border-slate-200 dark:border-navy-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    ⭕ Circle (Tap + Radius)
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoneType('polygon')}
                    className={`py-2 px-3 rounded-xl border font-bold ${
                      zoneType === 'polygon'
                        ? 'bg-navy-950 dark:bg-cyan-600 text-white border-transparent'
                        : 'border-slate-200 dark:border-navy-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    ⬠ Polygon (Trace Corners)
                  </button>
                </div>
              </div>
            )}

            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-navy-700 font-mono text-[11px]">
              {zoneType === 'polygon' ? (
                polygonPoints.length >= 3 ? (
                  <span className="text-emerald-700 dark:text-emerald-400">
                    Polygon ready: {polygonPoints.length} vertices tapped
                  </span>
                ) : (
                  <span className="text-slate-500">
                    Tap {Math.max(0, 3 - polygonPoints.length)} more corner point(s) on the map...
                  </span>
                )
              ) : pickedCoords ? (
                <span className="text-emerald-700 dark:text-emerald-400">
                  Selected: {pickedCoords.lat.toFixed(6)}, {pickedCoords.lng.toFixed(6)}
                </span>
              ) : (
                <span className="text-slate-500">
                  No point selected yet — tap map or click "Use my GPS position"
                </span>
              )}
            </div>

            <div>
              <label className="block font-bold uppercase text-[10px] text-navy-900 dark:text-slate-300 mb-1">
                Place Name *
              </label>
              <input
                type="text"
                required
                placeholder={zoneCategory === 'campus_boundary' ? 'Campus Boundary' : 'e.g. Canteen, Hostel, Lab 2'}
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                className="w-full bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-navy-700 rounded-xl px-3 py-2 text-xs text-navy-950 dark:text-white"
              />
            </div>

            {zoneType === 'circle' && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold uppercase text-[10px] text-navy-900 dark:text-slate-300">
                    Zone Radius (meters)
                  </label>
                  <span className="font-mono font-bold text-cyan-600 dark:text-cyan-400">{draftRadius} m</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={400}
                  step={5}
                  value={draftRadius}
                  onChange={(e) => setDraftRadius(Number(e.target.value))}
                  className="w-full accent-cyan-600"
                />
              </div>
            )}

            {zoneCategory === 'normal' && (
              <div>
                <label className="block font-bold uppercase text-[10px] text-navy-900 dark:text-slate-300 mb-1.5">
                  Zone Color
                </label>
                <div className="flex flex-wrap gap-2">
                  {ZONE_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setDraftColor(c.hex)}
                      title={c.label}
                      className={`w-6 h-6 rounded-full border-2 transition-transform ${
                        draftColor === c.hex ? 'scale-125 border-navy-950 dark:border-white' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Allowed Time Windows Editor for Red Zones (Feature 2) */}
            {zoneCategory === 'red_zone' && (
              <div className="p-3.5 rounded-2xl bg-rose-50/50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-rose-800 dark:text-rose-200 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> Allowed Time Windows (Optional)
                  </span>
                  <span className="text-[10px] text-slate-500">Grace: {gracePeriodMinutes}m</span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Entering during an allowed window logs an allowed visit instead of an alert. Alerts trigger if still inside after window + grace ends.
                </p>

                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Label (e.g. Lunch)"
                    value={winLabel}
                    onChange={(e) => setWinLabel(e.target.value)}
                    className="col-span-3 sm:col-span-1 bg-white dark:bg-navy-950 border border-slate-200 dark:border-navy-700 rounded-lg px-2 py-1.5 text-[11px]"
                  />
                  <input
                    type="time"
                    value={winStart}
                    onChange={(e) => setWinStart(e.target.value)}
                    className="bg-white dark:bg-navy-950 border border-slate-200 dark:border-navy-700 rounded-lg px-2 py-1.5 text-[11px]"
                  />
                  <input
                    type="time"
                    value={winEnd}
                    onChange={(e) => setWinEnd(e.target.value)}
                    className="bg-white dark:bg-navy-950 border border-slate-200 dark:border-navy-700 rounded-lg px-2 py-1.5 text-[11px]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {DAYS_OF_WEEK.map(day => (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleDayChip(day)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        winDays.includes(day)
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-white dark:bg-navy-950 text-slate-500 border-slate-200 dark:border-navy-700'
                      }`}
                    >
                      {day}
                    </button>
                  ))}
                  <span className="text-[10px] text-slate-400 ml-1">(empty = all days)</span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-semibold flex items-center gap-1.5">
                    Grace period (min):
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={gracePeriodMinutes}
                      onChange={(e) => setGracePeriodMinutes(Number(e.target.value))}
                      className="w-14 bg-white dark:bg-navy-950 border border-slate-200 dark:border-navy-700 rounded-lg px-2 py-1 text-center font-bold"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleAddWindow}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px]"
                  >
                    + Add Window
                  </button>
                </div>

                {allowedWindows.length > 0 && (
                  <div className="space-y-1">
                    {allowedWindows.map(w => (
                      <div key={w.id} className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-navy-950 border border-rose-200 dark:border-rose-800 flex items-center justify-between text-[11px]">
                        <span>
                          <strong>{w.label}</strong> ({pad2(w.startHour)}:{pad2(w.startMin)}–{pad2(w.endHour)}:{pad2(w.endMin)})
                          {w.days?.length > 0 ? ` [${w.days.join(', ')}]` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAllowedWindows(prev => prev.filter(x => x.id !== w.id))}
                          className="text-rose-500 font-bold"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <Button
              type="submit"
              variant={zoneCategory === 'red_zone' ? 'danger' : 'cyan'}
              size="md"
              className="w-full"
              disabled={saving}
            >
              {saving ? 'Saving...' : `Save ${zoneCategory === 'red_zone' ? 'Red Zone' : zoneCategory === 'campus_boundary' ? 'Campus Boundary' : 'Campus Zone'}`}
            </Button>
          </form>

          {/* Saved Zones List */}
          <div className="bg-white dark:bg-navy-900 rounded-3xl p-5 border border-slate-200/80 dark:border-navy-800 shadow-card space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-navy-950 dark:text-white flex items-center justify-between">
              <span>Saved College Zones ({collegeZones.length})</span>
            </h3>

            {collegeZones.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                No zones created yet. A new college always starts with 0 zones and 0 red zones.
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {collegeZones.map((zone) => {
                  const isRed = Boolean(zone.isRedZone);
                  const isBoundary = Boolean(zone.isCampusBoundary || zone.zoneCategory === 'campus_boundary');
                  return (
                    <div
                      key={zone.id}
                      className={`p-3 rounded-2xl border flex items-center justify-between gap-2 text-xs ${
                        isRed
                          ? 'bg-rose-50/50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800'
                          : isBoundary
                          ? 'bg-violet-50/50 dark:bg-violet-950/30 border-violet-200 dark:border-violet-800'
                          : 'bg-slate-50 dark:bg-navy-950 border-slate-200 dark:border-navy-800'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setFlyTarget({
                            lat: Number(zone.latitude),
                            lng: Number(zone.longitude),
                            zoom: 19
                          })
                        }
                        className="text-left min-w-0 flex-1 hover:text-cyan-600"
                      >
                        <p className="font-bold text-navy-950 dark:text-white flex items-center gap-1.5 truncate">
                          {isRed ? (
                            <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                          ) : isBoundary ? (
                            <Shield className="w-3.5 h-3.5 text-violet-600 shrink-0" />
                          ) : (
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: zone.color || '#06b6d4' }}
                            />
                          )}
                          <span className="truncate">{zone.name}</span>
                          {isRed && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold shrink-0">RED ZONE</span>
                          )}
                          {isBoundary && (
                            <span className="px-1.5 py-0.5 rounded bg-violet-600 text-white text-[9px] font-extrabold shrink-0">BOUNDARY</span>
                          )}
                        </p>
                        <p className="text-[10px] font-mono text-slate-500 mt-0.5">
                          {zone.zoneType === 'polygon' ? `Polygon (${zone.polygonPoints?.length || 0} pts)` : `Radius: ${zone.radius}m`}
                          {zone.allowedWindows?.length > 0 ? ` • ${zone.allowedWindows.length} allowed window(s)` : ''}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteZone(zone.id)}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/60 shrink-0"
                        title="Delete zone"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default FacultyZonesManager;
