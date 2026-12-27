import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from './AuthContext';
import { TRACKING } from '../config/tracking.js';
import { subscribeCollegeZones } from '../services/zoneService.js';
import { calculateHaversineMeters, getCampusLandmark } from '../data/campusZones.js';
import { reverseGeocodeAddress } from '../services/geocodingService.js';
import { filterSpeedJump, smoothStationaryFixes } from '../services/locationFilters.js';
import { checkAllowedWindow, evaluateStudentFixAgainstZones } from '../services/breachDetector.js';
import { createAlert } from '../services/alertService.js';
import {
  recordParticipantJoin,
  updateParticipantStatus,
  maybeRecordHistoryPoint
} from '../services/reportService.js';
import {
  validateSessionForStudent,
  subscribeSingleSession,
  publishStudentSessionLocation,
  stopStudentSessionLocation,
  updateStudentLocationStatus
} from '../services/sessionService.js';

const LocationContext = createContext();

// Firestore free-tier friendly: one location write per student every 10 s (LIVE < 30 s, breach rule 20 s still holds).
const WRITE_MIN_INTERVAL_MS = 10000;
// Only bypass the interval for a real jump (not GPS jitter), and never faster than every 3 s.
const WRITE_FAST_MOVE_METERS = 40;
const WRITE_FAST_MIN_INTERVAL_MS = 3000;

export const LocationProvider = ({ children }) => {
  const { currentUser, collegeTimezone } = useAuth();

  // Sharing & session state
  const [activeSession, setActiveSession] = useState(null);
  const [sessionError, setSessionError] = useState(null);
  const [isSharing, setIsSharing] = useState(false);

  // Real device coordinates (null until real GPS acquired — never fake!)
  const [coordinates, setCoordinates] = useState(null);
  const [previewCoordinates, setPreviewCoordinates] = useState(null);
  const [accuracy, setAccuracy] = useState(null);
  const [currentPlace, setCurrentPlace] = useState('');
  const [matchedZoneName, setMatchedZoneName] = useState(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [waitingForBetterFix, setWaitingForBetterFix] = useState(false);
  const [lowAccuracyValue, setLowAccuracyValue] = useState(null);
  const [lowAccuracyForZones, setLowAccuracyForZones] = useState(false);
  const [poorAccuracyHint, setPoorAccuracyHint] = useState(false);
  const [backgroundWarning, setBackgroundWarning] = useState(false);
  const [gpsError, setGpsError] = useState(null);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [pingCount, setPingCount] = useState(0);

  // College custom zones
  const [collegeZones, setCollegeZones] = useState([]);

  // Legacy-safe fields
  const [activeApprovedEvent, setActiveApprovedEvent] = useState(null);
  const [stalenessStatus, setStalenessStatus] = useState('UNAVAILABLE');

  const watchIdRef = useRef(null);
  const lastWriteAtRef = useRef(0);
  const lastWrittenCoordsRef = useRef(null);
  const lastGoodFixRef = useRef(null);
  const recentFixesRef = useRef([]);
  const collegeZonesRef = useRef([]);
  const joinedAtRef = useRef(null);
  const breachTrackersRef = useRef(new Map());
  const boundaryTrackersRef = useRef(new Map());
  const activeSessionRef = useRef(null);
  const isSharingRef = useRef(false);
  const currentUserRef = useRef(currentUser);
  const timezoneRef = useRef(collegeTimezone);

  useEffect(() => { collegeZonesRef.current = collegeZones; }, [collegeZones]);
  useEffect(() => { activeSessionRef.current = activeSession; }, [activeSession]);
  useEffect(() => { isSharingRef.current = isSharing; }, [isSharing]);
  useEffect(() => { currentUserRef.current = currentUser; }, [currentUser]);
  useEffect(() => { timezoneRef.current = collegeTimezone; }, [collegeTimezone]);

  // Subscribe to this college's zones
  useEffect(() => {
    if (!currentUser?.collegeCode) {
      setCollegeZones([]);
      return;
    }
    const unsub = subscribeCollegeZones(currentUser.collegeCode, (zones) => {
      setCollegeZones(zones);
    });
    return () => unsub && unsub();
  }, [currentUser?.collegeCode]);

  // Monitor network connectivity
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Passively center map ONLY if browser geolocation permission is already granted
  // (Never prompts without explicit user click; never shares automatically)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    let permObj = null;
    const onPermChange = () => {
      if (permObj?.state === 'denied' && isSharingRef.current && activeSessionRef.current?.sessionCode && currentUserRef.current?.uid) {
        const code = activeSessionRef.current.sessionCode;
        const user = currentUserRef.current;
        updateStudentLocationStatus(code, user, 'gps_off');
        updateParticipantStatus(code, user.uid, 'gps_off');
        createAlert(code, {
          studentUid: user.uid,
          studentName: user.name,
          rollNumber: user.registrationNumber || '',
          department: user.department || '',
          year: user.year || '',
          collegeCode: user.collegeCode,
          type: 'gps_off',
          message: 'Browser location permission was revoked while sharing.'
        });
      }
    };

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((perm) => {
          permObj = perm;
          perm.addEventListener?.('change', onPermChange);
          if (perm.state === 'granted') {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                setPreviewCoordinates({
                  lat: pos.coords.latitude,
                  lng: pos.coords.longitude,
                  accuracy: Math.round(pos.coords.accuracy || 0)
                });
              },
              () => {},
              { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
            );
          }
        })
        .catch(() => {});
    }

    return () => {
      permObj?.removeEventListener?.('change', onPermChange);
    };
  }, []);

  // Detect tab hidden / phone screen sleep during active sharing (Feature 3)
  useEffect(() => {
    if (typeof document === 'undefined' || !TRACKING.APP_BACKGROUND_WARNING) return;

    const handleVisibility = () => {
      if (!isSharingRef.current || !activeSessionRef.current?.sessionCode || !currentUserRef.current?.uid) return;
      const code = activeSessionRef.current.sessionCode;
      const user = currentUserRef.current;

      if (document.visibilityState === 'hidden') {
        setBackgroundWarning(true);
        updateStudentLocationStatus(code, user, 'app_backgrounded');
        updateParticipantStatus(code, user.uid, 'app_backgrounded');
      } else if (document.visibilityState === 'visible') {
        updateStudentLocationStatus(code, user, 'sharing');
        updateParticipantStatus(code, user.uid, 'sharing');
      }
    };

    const handlePageHide = () => {
      if (!isSharingRef.current || !activeSessionRef.current?.sessionCode || !currentUserRef.current?.uid) return;
      const code = activeSessionRef.current.sessionCode;
      const user = currentUserRef.current;
      updateStudentLocationStatus(code, user, 'app_backgrounded');
      updateParticipantStatus(code, user.uid, 'app_backgrounded');
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, []);

  // Keep the screen awake while sharing, so the browser does not pause GPS when the phone sleeps.
  // (It cannot help if the student locks the phone or switches apps.)
  useEffect(() => {
    if (!isSharing || typeof navigator === 'undefined' || !navigator.wakeLock) return undefined;
    let lock = null;
    let cancelled = false;

    const acquire = async () => {
      try {
        if (document.visibilityState !== 'visible') return;
        const next = await navigator.wakeLock.request('screen');
        if (cancelled) {
          next.release().catch(() => {});
        } else {
          lock = next;
        }
      } catch {
        /* not supported or refused: carry on without it */
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') acquire();
    };

    acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      if (lock) lock.release().catch(() => {});
    };
  }, [isSharing]);

  // Monitor staleness for current user's own indicator (30s LIVE threshold)
  useEffect(() => {
    const timer = setInterval(() => {
      if (!lastUpdatedAt) {
        setStalenessStatus('UNAVAILABLE');
        return;
      }
      const age = Date.now() - new Date(lastUpdatedAt).getTime();
      setStalenessStatus(isSharing && age <= TRACKING.LIVE_WINDOW_MS ? 'LIVE' : 'OUTDATED');
    }, 5000);
    return () => clearInterval(timer);
  }, [lastUpdatedAt, isSharing]);

  const clearGeoWatch = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  // Stop sharing completely
  const stopSharing = useCallback(async (reasonMessage = null, endedByFaculty = false) => {
    const wasSharing = isSharingRef.current;
    clearGeoWatch();
    setIsSharing(false);
    setWaitingForBetterFix(false);
    setLowAccuracyValue(null);
    setLowAccuracyForZones(false);
    setPoorAccuracyHint(false);
    lastGoodFixRef.current = null;
    recentFixesRef.current = [];
    breachTrackersRef.current.clear();
    boundaryTrackersRef.current.clear();

    if (reasonMessage) {
      setSessionError(reasonMessage);
    }

    if (activeSession?.sessionCode && currentUser?.uid) {
      await stopStudentSessionLocation(activeSession.sessionCode, currentUser);
      await updateParticipantStatus(activeSession.sessionCode, currentUser.uid, endedByFaculty ? 'left' : 'stopped');

      // Notify faculty if student manually stopped sharing BEFORE session ended
      if (wasSharing && !endedByFaculty && currentUser.role === 'student') {
        await createAlert(activeSession.sessionCode, {
          studentUid: currentUser.uid,
          studentName: currentUser.name,
          rollNumber: currentUser.registrationNumber || '',
          department: currentUser.department || '',
          year: currentUser.year || '',
          collegeCode: currentUser.collegeCode,
          type: 'stopped',
          lat: lastWrittenCoordsRef.current?.lat ?? null,
          lng: lastWrittenCoordsRef.current?.lng ?? null,
          message: 'Student tapped Stop Sharing before session ended.'
        });
      }
    }
  }, [clearGeoWatch, activeSession?.sessionCode, currentUser]);

  // Listen to active session status: if faculty clicks "End session", stop sharing immediately
  useEffect(() => {
    if (!activeSession?.sessionCode) return;
    const unsub = subscribeSingleSession(activeSession.sessionCode, (updatedSession) => {
      if (!updatedSession || !updatedSession.active) {
        if (isSharingRef.current) {
          stopSharing('This location session has been ended by your faculty.', true);
        }
        setActiveSession(updatedSession);
      } else {
        setActiveSession(updatedSession);
      }
    });
    return () => unsub && unsub();
  }, [activeSession?.sessionCode, stopSharing]);

  // Clean up watch on unmount or logout
  useEffect(() => {
    if (!currentUser) {
      clearGeoWatch();
      setIsSharing(false);
      setActiveSession(null);
      setCoordinates(null);
      setAccuracy(null);
      setCurrentPlace('');
    }
    return () => clearGeoWatch();
  }, [currentUser, clearGeoWatch]);

  // Validate a session code without auto-starting sharing
  const joinSessionCode = useCallback(async (rawCode) => {
    setSessionError(null);
    const session = await validateSessionForStudent(rawCode, currentUser);
    setActiveSession(session);
    return session;
  }, [currentUser]);

  // User-triggered center map on GPS (does NOT start sharing to faculty)
  const centerOnMyGps = useCallback(() => {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        const msg = 'Geolocation is not supported by this browser. Use Chrome or Safari on HTTPS.';
        setGpsError(msg);
        reject(new Error(msg));
        return;
      }
      setGpsError(null);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: Math.round(pos.coords.accuracy || 0)
          };
          setPreviewCoordinates(coords);
          resolve(coords);
        },
        (err) => {
          let msg = 'Unable to get your GPS position.';
          if (err.code === err.PERMISSION_DENIED) {
            msg = 'Location permission denied. Please enable Location access in your browser settings and try again.';
          } else if (err.code === err.POSITION_UNAVAILABLE) {
            msg = 'GPS position is unavailable. Turn on device Location / GPS and move near a window or outdoors.';
          } else if (err.code === err.TIMEOUT) {
            msg = 'GPS request timed out after 20 seconds. Move closer to open sky and retry.';
          }
          setGpsError(msg);
          reject(new Error(msg));
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
      );
    });
  }, []);

  /**
   * Explicit Start Sharing: runs ONLY when student taps "Start sharing".
   */
  const startSharing = useCallback(async (sessionCodeOverride = null) => {
    setGpsError(null);
    setSessionError(null);
    setBackgroundWarning(false);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Your browser does not support GPS location tracking. Please open on a smartphone browser over HTTPS.');
      return;
    }

    let sessionToUse = activeSession;
    const code = sessionCodeOverride?.trim() || activeSession?.sessionCode;
    if (!code) {
      setSessionError('Please enter a Session Code or scan the faculty QR code first.');
      return;
    }

    try {
      sessionToUse = await validateSessionForStudent(code, currentUser);
      setActiveSession(sessionToUse);
    } catch (err) {
      setSessionError(err.message);
      return;
    }

    clearGeoWatch();
    setIsSharing(true);
    setWaitingForBetterFix(false);
    lastWriteAtRef.current = 0;
    lastGoodFixRef.current = null;
    recentFixesRef.current = [];
    breachTrackersRef.current.clear();
    boundaryTrackersRef.current.clear();
    joinedAtRef.current = new Date().toISOString();

    if (currentUser?.role === 'student') {
      recordParticipantJoin(sessionToUse.sessionCode, currentUser);
    }

    watchIdRef.current = navigator.geolocation.watchPosition(
      async (position) => {
        const { latitude: rawLat, longitude: rawLng, accuracy: rawAcc } = position.coords;
        const accMeters = Math.round(rawAcc || 0);
        const nowMs = Date.now();

        setPreviewCoordinates({ lat: rawLat, lng: rawLng, accuracy: accMeters });

        // 1. Reject fixes worse than MAX_ACCURACY_METERS (150m)
        if (accMeters > TRACKING.MAX_ACCURACY_METERS) {
          setWaitingForBetterFix(true);
          setLowAccuracyValue(accMeters);
          return;
        }

        // 2. Reject impossible GPS speed jumps (> 50 km/h on foot)
        const jumpCheck = filterSpeedJump(lastGoodFixRef.current, {
          lat: rawLat,
          lng: rawLng,
          timestamp: nowMs
        });
        if (!jumpCheck.accepted) {
          console.warn(jumpCheck.reason);
          return;
        }

        // 3. Record good fix & smooth if stationary
        const rawFix = { lat: rawLat, lng: rawLng, accuracy: accMeters, timestamp: nowMs };
        lastGoodFixRef.current = rawFix;
        recentFixesRef.current.push(rawFix);
        if (recentFixesRef.current.length > TRACKING.SMOOTH_WINDOW) {
          recentFixesRef.current = recentFixesRef.current.slice(-TRACKING.SMOOTH_WINDOW);
        }

        const smoothed = smoothStationaryFixes(recentFixesRef.current);
        const latitude = smoothed.lat;
        const longitude = smoothed.lng;

        const sessionZoneAccuracyCap =
          activeSessionRef.current?.maxAccuracyMeters ?? TRACKING.DEFAULT_SESSION_ACCURACY;
        const isLowForZones = accMeters > sessionZoneAccuracyCap;

        setWaitingForBetterFix(false);
        setLowAccuracyValue(null);
        setLowAccuracyForZones(isLowForZones);
        setPoorAccuracyHint(accMeters > TRACKING.POOR_ACCURACY_HINT_METERS);
        setGpsError(null);
        setCoordinates({ lat: latitude, lng: longitude });
        setAccuracy(accMeters);

        // 4. Match against college Zones
        const landmarkMatch = getCampusLandmark(latitude, longitude, collegeZonesRef.current);
        let placeLabel = '';
        let zoneName = null;
        let zoneId = null;
        let isInsideZone = false;
        let isRedZone = false;
        let isAllowedVisit = false;

        if (landmarkMatch.isInside && landmarkMatch.landmark) {
          placeLabel = landmarkMatch.landmark;
          zoneName = landmarkMatch.landmark;
          zoneId = landmarkMatch.zone?.id || null;
          isInsideZone = true;
          isRedZone = Boolean(landmarkMatch.zone?.isRedZone);

          if (isRedZone && landmarkMatch.zone?.allowedWindows?.length > 0) {
            const winRes = checkAllowedWindow(
              landmarkMatch.zone.allowedWindows,
              timezoneRef.current,
              landmarkMatch.zone.gracePeriodMinutes ?? TRACKING.GRACE_PERIOD_MINUTES
            );
            isAllowedVisit = Boolean(winRes.isAllowed);
          }
        } else {
          // Rate-limited Nominatim reverse geocoding (1 req / 5s)
          placeLabel = await reverseGeocodeAddress(latitude, longitude);
        }

        setCurrentPlace(placeLabel);
        setMatchedZoneName(zoneName);
        const nowIso = new Date().toISOString();
        setLastUpdatedAt(nowIso);
        setStalenessStatus('LIVE');

        // 5. Push to Firestore / Demo Session store (throttled cleanly)
        const elapsed = Date.now() - lastWriteAtRef.current;
        const moved = lastWrittenCoordsRef.current
          ? calculateHaversineMeters(
              lastWrittenCoordsRef.current.lat,
              lastWrittenCoordsRef.current.lng,
              latitude,
              longitude
            )
          : 999;

        if (elapsed >= WRITE_MIN_INTERVAL_MS || (moved >= WRITE_FAST_MOVE_METERS && elapsed >= WRITE_FAST_MIN_INTERVAL_MS)) {
          lastWriteAtRef.current = Date.now();
          lastWrittenCoordsRef.current = { lat: latitude, lng: longitude };
          try {
            await publishStudentSessionLocation(sessionToUse.sessionCode, currentUser, {
              latitude,
              longitude,
              accuracy: accMeters,
              lowAccuracyForZones: isLowForZones,
              placeName: placeLabel,
              zoneName,
              zoneId,
              isInsideZone,
              isRedZone,
              joinedAt: joinedAtRef.current,
              status: 'sharing'
            });
            setPingCount(c => c + 1);

            // Record sparse location history point (>10m move / zone change / 60s heartbeat)
            await maybeRecordHistoryPoint(sessionToUse.sessionCode, currentUser.uid, {
              lat: latitude,
              lng: longitude,
              accuracy: accMeters,
              placeName: placeLabel,
              zone: zoneName,
              zoneId,
              isRedZone,
              isAllowedVisit,
              timestamp: nowIso
            });

            // Redundant client-side breach check (faculty also performs authoritative check independently)
            if (currentUser.role === 'student' && collegeZonesRef.current.length > 0) {
              const evalRes = evaluateStudentFixAgainstZones({
                student: {
                  studentUid: currentUser.uid,
                  latitude,
                  longitude,
                  accuracy: accMeters,
                  updatedAt: nowIso
                },
                zones: collegeZonesRef.current,
                trackersMap: breachTrackersRef.current,
                boundaryTrackersMap: boundaryTrackersRef.current,
                timezone: timezoneRef.current,
                sessionMaxAccuracy: sessionZoneAccuracyCap
              });

              for (const ev of evalRes.events) {
                await createAlert(sessionToUse.sessionCode, {
                  studentUid: currentUser.uid,
                  studentName: currentUser.name,
                  rollNumber: currentUser.registrationNumber || '',
                  department: currentUser.department || '',
                  year: currentUser.year || '',
                  collegeCode: currentUser.collegeCode,
                  zoneId: ev.zoneId,
                  zoneName: ev.zoneName,
                  type: ev.type,
                  lat: latitude,
                  lng: longitude,
                  accuracy: accMeters,
                  durationMs: ev.durationMs ?? null,
                  windowLabel: ev.windowLabel ?? null,
                  source: 'student_redundancy'
                });
              }
            }
          } catch (err) {
            setGpsError(err.message || 'Could not upload GPS location.');
          }
        }
      },
      async (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          setGpsError(
            'Location permission denied. Tap the lock/settings icon in your browser address bar, set Location to Allow, and tap Start sharing again.'
          );
          clearGeoWatch();
          setIsSharing(false);
          if (activeSessionRef.current?.sessionCode && currentUser?.uid) {
            await updateStudentLocationStatus(activeSessionRef.current.sessionCode, currentUser, 'gps_off');
            await updateParticipantStatus(activeSessionRef.current.sessionCode, currentUser.uid, 'gps_off');
            await createAlert(activeSessionRef.current.sessionCode, {
              studentUid: currentUser.uid,
              studentName: currentUser.name,
              rollNumber: currentUser.registrationNumber || '',
              department: currentUser.department || '',
              year: currentUser.year || '',
              collegeCode: currentUser.collegeCode,
              type: 'gps_off',
              message: 'Location permission denied or turned off on device.'
            });
          }
        } else if (error.code === error.POSITION_UNAVAILABLE) {
          setGpsError(
            'GPS position unavailable. Make sure your device Location / GPS toggle is ON and try moving near a window or outdoors.'
          );
          if (activeSessionRef.current?.sessionCode && currentUser?.uid) {
            await updateStudentLocationStatus(activeSessionRef.current.sessionCode, currentUser, 'gps_off');
          }
        } else if (error.code === error.TIMEOUT) {
          setGpsError(
            'GPS signal timed out after 20 seconds. Waiting for satellite lock — step closer to open sky.'
          );
        } else {
          setGpsError(error.message || 'GPS error occurred.');
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 20000
      }
    );
  }, [activeSession, currentUser, clearGeoWatch]);

  const endLocationSharingForEvent = useCallback(() => {
    stopSharing(null, true);
  }, [stopSharing]);

  const startBackgroundSharing = useCallback(() => {}, []);
  const toggleSharing = useCallback(() => {
    if (isSharing) stopSharing();
    else startSharing();
  }, [isSharing, startSharing, stopSharing]);

  const geofenceStatus = !isSharing
    ? 'Standby'
    : waitingForBetterFix
    ? 'Waiting for GPS fix'
    : matchedZoneName
    ? 'Inside Venue'
    : 'GPS Live';

  return (
    <LocationContext.Provider
      value={{
        activeSession,
        setActiveSession,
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
        pingCount,
        collegeZones,
        startSharing,
        stopSharing,
        centerOnMyGps,
        geofenceStatus,
        stalenessStatus,
        currentZone: matchedZoneName || currentPlace || 'Not sharing',
        zoneCode: activeSession?.sessionCode || '',
        lastPingTime: lastUpdatedAt ? new Date(lastUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : null,
        activeApprovedEvent,
        setActiveApprovedEvent,
        endLocationSharingForEvent,
        startBackgroundSharing,
        toggleSharing
      }}
    >
      {children}
    </LocationContext.Provider>
  );
};

export const useLocation = () => {
  const context = useContext(LocationContext);
  if (!context) {
    throw new Error('useLocation must be used within a LocationProvider');
  }
  return context;
};
