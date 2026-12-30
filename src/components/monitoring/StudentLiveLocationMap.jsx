import React, { useState, useEffect, useRef } from 'react';
import { MapContainer, Marker, Popup, Circle, Polygon, useMap } from 'react-leaflet';
import L from 'leaflet';
import { Html5Qrcode } from 'html5-qrcode';
import {
  Navigation,
  Power,
  QrCode,
  Crosshair,
  AlertCircle,
  Clock,
  MapPin,
  Radio,
  Camera,
  X,
  WifiOff,
  Loader2,
  ShieldCheck,
  AlertTriangle
} from 'lucide-react';
import { useLocation as useRouterLocation } from 'react-router-dom';
import { useLocation } from '../../context/LocationContext';
import { useAuth } from '../../context/AuthContext';
import { TRACKING } from '../../config/tracking';
import { WorldTileLayers, MapStyleSwitcher } from '../map/WorldMapLayerSwitcher';
import Button from '../common/Button';
import Modal from '../common/Modal';
import { escapeHtml, safeColor } from '../../utils/sanitize.js';

const WORLD_CENTER = [20, 0];

const MapFollower = ({ center, zoom }) => {
  const map = useMap();
  const lastKeyRef = useRef('');
  useEffect(() => {
    if (!center || center.length < 2) return;
    const key = `${center[0].toFixed(4)},${center[1].toFixed(4)},${zoom}`;
    if (lastKeyRef.current !== key) {
      lastKeyRef.current = key;
      map.flyTo(center, zoom, { duration: 1.0 });
    }
  }, [center, zoom, map]);
  return null;
};

const createZoneMarkerIcon = (zone) => {
  const isRed = Boolean(zone.isRedZone);
  const isBoundary = Boolean(zone.isCampusBoundary || zone.zoneCategory === 'campus_boundary');
  const color = isRed ? '#e11d48' : isBoundary ? '#8b5cf6' : safeColor(zone.color, '#38bdf8');
  const icon = isRed ? '⛔' : isBoundary ? '🛡️' : '📍';
  return L.divIcon({
    className: 'custom-college-zone',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
        <div style="background:${isRed ? '#881337' : '#0f172a'};color:#fff;border:1.5px solid ${color};padding:2px 7px;border-radius:8px;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.45);">
          ${icon} ${escapeHtml(zone.name)}
        </div>
        <div style="width:8px;height:8px;background:${color};border:1.5px solid white;border-radius:50%;margin-top:2px;"></div>
      </div>
    `,
    iconSize: [0, 0]
  });
};

const createMyLocationIcon = (name, isSharing, waiting) => {
  const color = !isSharing ? '#64748b' : waiting ? '#f59e0b' : '#10b981';
  const initial = (name || 'U').charAt(0).toUpperCase();
  const tag = !isSharing ? 'MY GPS' : waiting ? 'ACQUIRING' : 'SHARING LIVE';
  return L.divIcon({
    className: 'custom-student-dot',
    html: `
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:42px;height:42px;transform:translate(-50%,-50%);">
        ${isSharing ? `<div style="position:absolute;width:42px;height:42px;border-radius:50%;background:${color};opacity:0.35;animation:ping 1.5s infinite;"></div>` : ''}
        <div style="position:relative;width:28px;height:28px;border-radius:50%;background:#061727;border:3px solid ${color};color:white;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;box-shadow:0 4px 12px rgba(0,0,0,0.5);">
          ${escapeHtml(initial)}
        </div>
        <div style="position:absolute;bottom:-10px;padding:1px 6px;border-radius:6px;background:${color};color:white;font-size:8px;font-weight:800;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.35);">
          ${tag}
        </div>
      </div>
    `,
    iconSize: [42, 42],
    iconAnchor: [21, 21]
  });
};

const extractSessionCode = (raw) => {
  if (!raw) return '';
  const trimmed = raw.trim();
  try {
    if (trimmed.includes('session=')) {
      const url = new URL(trimmed.startsWith('http') ? trimmed : `https://example.com/${trimmed}`);
      return (url.searchParams.get('session') || '').trim().toUpperCase();
    }
  } catch {}
  return trimmed.toUpperCase();
};

export const StudentLiveLocationMap = () => {
  const { currentUser } = useAuth();
  const routerLocation = useRouterLocation();
  const {
    activeSession,
    sessionError,
    setSessionError,
    joinSessionCode,
    isSharing,
    coordinates,
    previewCoordinates,
    accuracy,
    currentPlace,
    matchedZoneName,
    lastUpdatedAt,
    waitingForBetterFix,
    lowAccuracyValue,
    lowAccuracyForZones,
    poorAccuracyHint,
    backgroundWarning,
    setBackgroundWarning,
    gpsError,
    isOnline,
    collegeZones,
    startSharing,
    stopSharing,
    centerOnMyGps
  } = useLocation();

  const [codeInput, setCodeInput] = useState('');
  const [mapStyle, setMapStyle] = useState('satellite-labels');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState('');
  const [connectingSession, setConnectingSession] = useState(false);

  const html5QrRef = useRef(null);

  // Populate ?session=CODE without starting sharing automatically (Consent-First)
  useEffect(() => {
    const params = new URLSearchParams(routerLocation.search);
    const urlSession = params.get('session');
    if (urlSession) {
      const clean = extractSessionCode(urlSession);
      setCodeInput(clean);
      joinSessionCode(clean).catch((err) => {
        setSessionError(err.message);
      });
    }
  }, [routerLocation.search, joinSessionCode, setSessionError]);

  useEffect(() => {
    if (!scannerOpen) {
      if (html5QrRef.current) {
        html5QrRef.current.stop().catch(() => {}).finally(() => {
          html5QrRef.current = null;
        });
      }
      return;
    }

    setScannerError('');
    const regionId = 'clidge-student-qr-reader';
    const timer = setTimeout(async () => {
      try {
        const scanner = new Html5Qrcode(regionId);
        html5QrRef.current = scanner;
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          async (decodedText) => {
            const parsed = extractSessionCode(decodedText);
            if (parsed) {
              setCodeInput(parsed);
              setScannerOpen(false);
              try {
                await joinSessionCode(parsed);
              } catch (err) {
                setSessionError(err.message);
              }
            }
          },
          () => {}
        );
      } catch {
        setScannerError(
          'Could not access phone camera. You can still type the 6-character Session Code manually or scan the QR with your phone camera app.'
        );
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      if (html5QrRef.current) {
        html5QrRef.current.stop().catch(() => {}).finally(() => {
          html5QrRef.current = null;
        });
      }
    };
  }, [scannerOpen, joinSessionCode, setSessionError]);

  const handleConnectCode = async (e) => {
    e.preventDefault();
    const cleaned = extractSessionCode(codeInput);
    if (!cleaned) {
      setSessionError('Enter the 6-character session code shown by your faculty.');
      return;
    }
    setConnectingSession(true);
    try {
      await joinSessionCode(cleaned);
    } catch (err) {
      setSessionError(err.message);
    } finally {
      setConnectingSession(false);
    }
  };

  const handleStartClick = () => {
    const code = activeSession?.sessionCode || extractSessionCode(codeInput);
    startSharing(code);
  };

  // A laptop has no GPS chip: its browser location is a rough guess (Wi-Fi / internet address) and
  // can be kilometres off. Don't centre the map on such a guess.
  const approxPreview =
    !coordinates && previewCoordinates && (previewCoordinates.accuracy ?? 0) > TRACKING.APPROX_LOCATION_METERS;
  const activePoint = coordinates || (approxPreview ? null : previewCoordinates);
  const mapCenter = activePoint
    ? [activePoint.lat, activePoint.lng]
    : collegeZones.length > 0
    ? [Number(collegeZones[0].latitude), Number(collegeZones[0].longitude)]
    : WORLD_CENTER;
  const mapZoom = activePoint ? 18 : collegeZones.length > 0 ? 17 : 2;

  return (
    <div className="space-y-5">
      {!isOnline && (
        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-100 flex items-center gap-2.5">
          <WifiOff className="w-4 h-4 text-amber-600 shrink-0" />
          <span>Internet connection lost. Reconnect to send live GPS updates to your faculty.</span>
        </div>
      )}

      {/* App backgrounded / screen sleep warning (Feature 3) */}
      {backgroundWarning && (
        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-700 text-xs text-amber-900 dark:text-amber-100 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>Keep this page open</strong> while sharing. Your screen stays awake while you share (plug in your charger for long sessions). Switching apps or locking the phone pauses GPS updates and notifies faculty.
            </span>
          </div>
          <button type="button" onClick={() => setBackgroundWarning(false)} className="font-bold text-amber-700">
            Dismiss
          </button>
        </div>
      )}

      {/* Privacy & Consent Notice (Security Requirement) */}
      <div className="p-4 rounded-2xl bg-cyan-50/60 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800 text-xs text-navy-900 dark:text-slate-200 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-cyan-600 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <p className="font-bold text-navy-950 dark:text-white">Consent-First Privacy Notice</p>
          <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
            Your GPS coordinates, accuracy, and matched zone are shared with your college faculty{' '}
            <strong>only after you tap Start sharing</strong>. Visits to restricted Red Zones, leaving campus boundaries, and tapping Stop sharing are logged and reported to the active session&apos;s faculty. You can stop sharing at any time.{' '}
            <a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-bold text-cyan-700 dark:text-cyan-300 underline">Read the full Privacy Notice</a>.
          </p>
        </div>
      </div>

      {/* Step 1: Enter Session Code or Scan QR + Start/Stop Sharing Controls */}
      <div className="bg-white dark:bg-navy-900 rounded-3xl p-5 sm:p-6 border border-slate-200/80 dark:border-navy-800 shadow-card space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-navy-800">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-navy-950 dark:text-white flex items-center gap-2">
              <Navigation className="w-5 h-5 text-cyan-600" /> My Location Sharing
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Enter your faculty&apos;s session code (or scan their QR), then tap <strong>Start sharing</strong>.
            </p>
          </div>

          <span
            className={`self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
              isSharing && !waitingForBetterFix
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-700'
                : isSharing && waitingForBetterFix
                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-700'
                : 'bg-slate-100 dark:bg-navy-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-navy-700'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isSharing && !waitingForBetterFix
                  ? 'bg-emerald-500 animate-pulse'
                  : isSharing
                  ? 'bg-amber-500 animate-pulse'
                  : 'bg-slate-400'
              }`}
            ></span>
            {isSharing ? (waitingForBetterFix ? 'Waiting for Better Fix' : 'Sharing LIVE') : 'Sharing Off'}
          </span>
        </div>

        <form onSubmit={handleConnectCode} className="flex flex-col sm:flex-row gap-2.5">
          <div className="flex-1 relative">
            <QrCode className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Session code (e.g. A1B2C3)"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              className="w-full bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-navy-700 rounded-xl pl-10 pr-4 py-2.5 text-xs font-mono uppercase text-navy-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-500/30"
            />
          </div>

          <div className="flex items-center gap-2">
            <Button type="submit" variant="outline" size="md" disabled={connectingSession}>
              {connectingSession ? 'Checking...' : 'Load Session'}
            </Button>
            <Button type="button" variant="outline" size="md" icon={Camera} onClick={() => setScannerOpen(true)}>
              Scan QR
            </Button>
          </div>
        </form>

        {activeSession && (
          <div className="p-3 rounded-2xl bg-cyan-50/70 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span className="font-bold text-navy-950 dark:text-white">{activeSession.title || 'Location Session'}</span>
              <span className="text-slate-500 dark:text-slate-400 block text-[11px]">
                Faculty: {activeSession.facultyName} • Code: <strong className="font-mono text-cyan-700 dark:text-cyan-300">{activeSession.sessionCode}</strong> • Zone threshold: ±{activeSession.maxAccuracyMeters || TRACKING.DEFAULT_SESSION_ACCURACY}m
              </span>
            </div>
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${activeSession.active ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200' : 'bg-rose-100 text-rose-800'}`}>
              {activeSession.active ? 'Session Active' : 'Session Ended'}
            </span>
          </div>
        )}

        {sessionError && (
          <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{sessionError}</span>
          </div>
        )}

        {gpsError && (
          <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{gpsError}</span>
          </div>
        )}

        {approxPreview && !isSharing && (
          <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs">
            This device only gives an approximate location (about {previewCoordinates.accuracy} m off), so it may show the
            wrong place. Computers and laptops have no GPS chip. <strong>Use your phone, outdoors, with Location turned on.</strong>
          </div>
        )}

        {waitingForBetterFix && (
          <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-amber-600 shrink-0" />
            <span>
              Waiting for a better GPS fix... (Signal accuracy ±{lowAccuracyValue}m; signals worse than {TRACKING.MAX_ACCURACY_METERS}m are ignored. Move near a window or go outdoors and turn on Wi-Fi.)
            </span>
          </div>
        )}

        {/* Feature 6: Poor accuracy guidance hint */}
        {isSharing && !waitingForBetterFix && (poorAccuracyHint || lowAccuracyForZones) && (
          <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-[11px] flex items-start gap-2">
            <Radio className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              GPS accuracy is currently ±{accuracy}m. <strong>Move near a window or go outdoors, and turn on Wi-Fi for better accuracy.</strong> Note: Browser GPS is typically 3–20 m outdoors and less accurate indoors.
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 pt-1">
          <Button
            type="button"
            variant="emerald"
            size="lg"
            icon={Power}
            disabled={isSharing}
            onClick={handleStartClick}
            className="w-full justify-center"
          >
            Start sharing
          </Button>
          <Button
            type="button"
            variant="danger"
            size="lg"
            icon={X}
            disabled={!isSharing}
            onClick={() => stopSharing()}
            className="w-full justify-center"
          >
            Stop sharing
          </Button>
        </div>
      </div>

      {/* Live Telemetry Readout */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="bg-white dark:bg-navy-900 p-3.5 rounded-2xl border border-slate-200 dark:border-navy-800">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">Current Place</span>
          <span className="font-bold text-navy-950 dark:text-white mt-0.5 block truncate" title={currentPlace}>
            {matchedZoneName ? `📍 ${matchedZoneName}` : currentPlace || 'Not acquired yet'}
          </span>
        </div>

        <div className="bg-white dark:bg-navy-900 p-3.5 rounded-2xl border border-slate-200 dark:border-navy-800">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">Lat / Long</span>
          <span className="font-mono font-bold text-cyan-700 dark:text-cyan-300 mt-0.5 block">
            {activePoint ? `${activePoint.lat.toFixed(6)}, ${activePoint.lng.toFixed(6)}` : '—'}
          </span>
        </div>

        <div className="bg-white dark:bg-navy-900 p-3.5 rounded-2xl border border-slate-200 dark:border-navy-800">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">GPS Accuracy</span>
          <span className="font-bold text-navy-950 dark:text-white mt-0.5 flex items-center gap-1">
            <Radio className={`w-3.5 h-3.5 ${accuracy != null && accuracy <= 25 ? 'text-emerald-500' : 'text-amber-500'}`} />
            {accuracy !== null ? `±${accuracy} m` : 'Pending'}
          </span>
          <span className="text-[9px] text-slate-400 block">Outdoors ~3–20 m</span>
        </div>

        <div className="bg-white dark:bg-navy-900 p-3.5 rounded-2xl border border-slate-200 dark:border-navy-800">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">Last Updated</span>
          <span className="font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            {lastUpdatedAt ? new Date(lastUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'Idle'}
          </span>
        </div>
      </div>

      {/* Worldwide Satellite Map */}
      <div className="bg-white dark:bg-navy-900 rounded-3xl border border-slate-200/80 dark:border-navy-800 shadow-card overflow-hidden">
        <div className="p-3 sm:p-4 border-b border-slate-100 dark:border-navy-800 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-navy-950 dark:text-white flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-cyan-600" /> Live Worldwide Map
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => centerOnMyGps().catch(() => {})}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-navy-800 hover:bg-cyan-50 text-xs font-bold text-navy-900 dark:text-white flex items-center gap-1"
            >
              <Crosshair className="w-3.5 h-3.5 text-cyan-600" /> Center on my GPS
            </button>
            <MapStyleSwitcher mapStyle={mapStyle} setMapStyle={setMapStyle} />
          </div>
        </div>

        <div className="h-[380px] sm:h-[440px] w-full relative">
          <MapContainer
            center={mapCenter}
            zoom={mapZoom}
            maxZoom={TRACKING.MAP_MAX_ZOOM}
            scrollWheelZoom={true}
            className="h-full w-full z-0"
          >
            <MapFollower center={mapCenter} zoom={mapZoom} />
            <WorldTileLayers mapStyle={mapStyle} />

            {/* College Zones (Normal, Red Zones, Campus Boundary) */}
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
                        fillOpacity: isRed ? 0.24 : isBoundary ? 0.05 : 0.14,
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
                        fillOpacity: isRed ? 0.24 : 0.14,
                        weight: 2,
                        dashArray: isRed ? null : '4, 4'
                      }}
                    />
                  )}
                  <Marker
                    position={[Number(zone.latitude), Number(zone.longitude)]}
                    icon={createZoneMarkerIcon(zone)}
                  >
                    <Popup>
                      <div className="p-2 text-xs text-navy-950">
                        <p className="font-bold">{isRed ? '⛔ Red Zone: ' : ''}{zone.name}</p>
                        <p className="text-slate-500">
                          {zone.zoneType === 'polygon' ? 'Polygon Area' : `Radius: ${zone.radius}m`}
                        </p>
                      </div>
                    </Popup>
                  </Marker>
                </React.Fragment>
              );
            })}

            {activePoint && (
              <>
                {(accuracy || activePoint.accuracy) > 0 && (
                  <Circle
                    center={[activePoint.lat, activePoint.lng]}
                    radius={accuracy || activePoint.accuracy}
                    pathOptions={{
                      color: isSharing ? '#10b981' : '#06b6d4',
                      fillColor: isSharing ? '#10b981' : '#06b6d4',
                      fillOpacity: 0.16,
                      weight: 1.5
                    }}
                  />
                )}
                <Marker
                  position={[activePoint.lat, activePoint.lng]}
                  icon={createMyLocationIcon(currentUser?.name, isSharing, waitingForBetterFix)}
                >
                  <Popup>
                    <div className="p-2.5 text-xs text-navy-950 space-y-1 min-w-[180px]">
                      <p className="font-bold">{currentUser?.name}</p>
                      <p className="text-cyan-700 font-semibold">{currentPlace || 'Current GPS Position'}</p>
                      <p className="font-mono text-[11px]">
                        {activePoint.lat.toFixed(6)}, {activePoint.lng.toFixed(6)}
                      </p>
                      <p className="text-slate-500">Accuracy: ±{accuracy ?? activePoint.accuracy ?? '?'} m</p>
                    </div>
                  </Popup>
                </Marker>
              </>
            )}
          </MapContainer>
        </div>
      </div>

      {/* Camera QR Scanner Modal */}
      <Modal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        title="Scan Faculty Session QR Code"
        subtitle="Point your camera at the QR code shown by your faculty"
        maxWidth="max-w-sm"
      >
        <div className="space-y-3 text-xs">
          {scannerError ? (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200">
              {scannerError}
            </div>
          ) : (
            <div id="clidge-student-qr-reader" className="w-full rounded-2xl overflow-hidden bg-black min-h-[260px]" />
          )}
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => setScannerOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default StudentLiveLocationMap;
