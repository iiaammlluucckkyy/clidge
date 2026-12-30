/**
 * CLIDGE Tracking Configuration
 * Single source of truth for all GPS quality, alert, history, and map zoom thresholds.
 */

export const TRACKING = {
  // GPS quality & smoothing (Feature 6)
  MAX_ACCURACY_METERS: 150,            // Hard reject threshold ("Waiting for a better fix")
  ACCURACY_OPTIONS: [30, 50, 100, 150], // Faculty-selectable max accuracy for zone decisions (m)
  DEFAULT_SESSION_ACCURACY: 50,        // Default zone-decision accuracy cap (m)
  APPROX_LOCATION_METERS: 300,         // Above this a browser location is only a rough guess (e.g. laptop Wi-Fi/IP)
  POOR_ACCURACY_HINT_METERS: 30,       // Show student outdoor/Wi-Fi tip if accuracy > this
  MAX_SPEED_KMH: 50,                   // Reject fixes implying faster than this on foot
  MIN_JUMP_CHECK_METERS: 15,           // Ignore micro jitter below this when checking speed
  SMOOTH_WINDOW: 3,                    // Average last N fixes when stationary
  STATIONARY_RADIUS_METERS: 15,        // Consider student stationary if fixes stay within this radius

  // Location history (Feature 5 — keeps writes within Spark free tier)
  HISTORY_MIN_MOVE_METERS: 10,         // Write history point if moved >= 10 m
  HISTORY_HEARTBEAT_SECONDS: 60,       // Or if stationary for >= 60 s

  // Live / Stale / Offline thresholds (Feature 3 & existing LIVE < 30s rule)
  LIVE_WINDOW_MS: 30_000,              // LIVE if last update < 30 s ago
  STALE_WINDOW_MS: 60_000,             // STALE if 30 s .. 60 s ago
  OFFLINE_WINDOW_MS: 60_000,           // OFFLINE if > 60 s ago
  SIGNAL_LOST_SECONDS: 60,             // Faculty alert when no update for > 60 s

  // Red-zone breach & campus boundary detection (Features 1, 2, 3)
  BREACH_CONSECUTIVE_FIXES: 3,         // Inside for >= N consecutive accepted fixes
  BREACH_MIN_DURATION_MS: 30_000,      // OR inside for >= 30 s (writes arrive about every 10 s)
  BREACH_ACCURACY_INSIDE_RATIO: 0.5,   // If < 50% of accuracy circle is inside zone -> possible_breach
  GRACE_PERIOD_MINUTES: 5,             // Default grace period after allowed time window ends
  CAMPUS_EXIT_CONSECUTIVE_FIXES: 3,    // Outside campus boundary for N fixes -> left_campus alert
  CAMPUS_EXIT_MIN_DURATION_MS: 30_000, // ...and for at least this long (when fixes carry timestamps)
  CAMPUS_BOUNDARY_MAX_ACCURACY_METERS: 100, // Fixes less accurate than this say nothing about leaving campus
  APP_BACKGROUND_WARNING: true,        // Warn student when tab hidden / screen sleeps

  // Map zoom (Feature 7)
  ESRI_MAX_NATIVE_ZOOM: 18,
  OSM_MAX_NATIVE_ZOOM: 19,
  MAPTILER_MAX_NATIVE_ZOOM: 20,
  MAPBOX_MAX_NATIVE_ZOOM: 20,
  MAP_MAX_ZOOM: 22
};

export default TRACKING;
