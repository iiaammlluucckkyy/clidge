# CLIDGE: Smart Campus Location Tracking, Red-Zone Safety & Event Platform

[![Vercel Deployment](https://img.shields.io/badge/Vercel-Deployed-emerald?style=flat&logo=vercel)](https://clidge.vercel.app)
[![React](https://img.shields.io/badge/React-18.3-cyan?style=flat&logo=react)](https://react.dev)
[![Vite](https://img.shields.io/badge/Vite-6.4-purple?style=flat&logo=vite)](https://vitejs.dev)
[![Firebase](https://img.shields.io/badge/Firebase-Firestore%20%2B%20Auth-amber?style=flat&logo=firebase)](https://firebase.google.com)
[![Privacy](https://img.shields.io/badge/Privacy-Consent--First%20GPS-teal?style=flat)]()

> **Live Production Website:** [https://clidge.vercel.app](https://clidge.vercel.app)  
> **Architecture:** Multi-College Isolated Campus Platform with Real-Time Firestore Sync & Server-Side Auth Verification

---

## Core Capabilities (v2.0)

1. **Consent-First Live Location Sharing:** Students join via 6-character code or QR link and share GPS **only after tapping Start Sharing**. Stopping is always available and clearly logged.
2. **Strict Multi-College Isolation:** Every college gets a unique 6-character College Code and stores zero pre-seeded events, zones, or red zones. Firestore security rules strictly enforce college-level access isolation.
3. **Restricted Red Zones (Circle & Polygon):** Faculty can mark zones as **Normal**, **Red Zone (Restricted)**, or a **Campus Boundary** polygon using satellite map tapping up to Zoom 22 (`maxNativeZoom` upscaling + optional Mapbox/MapTiler satellite providers).
4. **Faculty-Side Breach Detection & Time Windows:** Detects breaches using 2 consecutive accepted fixes OR 20s duration, accounts for GPS accuracy overlap (`possible_breach` vs confirmed `enter`/`exit`), respects timezone-aware **Allowed Time Windows** + configurable grace periods (`still_inside`), and triggers in-app toasts, Web Audio chimes, and Browser Notifications.
5. **Off-Location & Signal-Lost Monitoring:** Tracks `LIVE` (<30s), `STALE` (30–60s), `OFFLINE` (>60s detected server/faculty-side), `STOPPED`, `GPS OFF`, `IN RED ZONE`, and `OUTSIDE CAMPUS` states, plus `visibilitychange` / `pagehide` warnings.
6. **High-Scale Campus Map (100+ Students):** `leaflet.markercluster` clustering with in-place marker updates, summary counters, search by name/roll number, filters by status/department/year, full telemetry modal, and Google Maps links.
7. **End-of-Session Full Reports & Replay:** Generates student location timelines (`09:02–09:40 Library → 09:41–09:55 Canteen RED ZONE`), interactive polyline playback with time slider, alerts log, **Session History** tab, and one-click **PDF** (`jsPDF` + `jspdf-autotable`) & **CSV/Excel** export.
8. **Server-Side Faculty Key Protection:** Faculty accounts are created only by `/api/register-faculty`, which checks the `FACULTY_ACCESS_KEY` on the server. See [SECURITY.md](SECURITY.md) before deploying.

---

## Firestore Schema

```text
colleges/{collegeCode}
  ├── code, name, timezone (IANA), createdBy, createdAt
users/{uid}
  ├── uid, name, email, role ('teacher'|'student'), collegeCode, registrationNumber, department, year
zones/{zoneId}
  ├── name, latitude, longitude, radius, color, collegeCode
  ├── isRedZone, isCampusBoundary, zoneCategory, zoneType ('circle'|'polygon'), polygonPoints[]
  └── allowedWindows[{ label, startHour, startMin, endHour, endMin, days }], gracePeriodMinutes
events/{eventId}
  ├── title, venue, date, startTime, description, collegeCode, teacherId
sessions/{sessionCode}
  ├── sessionCode, title, collegeCode, facultyUid, facultyName, maxAccuracyMeters, active, createdAt, endedAt
  ├── locations/{studentUid}     (live GPS fix, accuracy, matched zone, status)
  ├── alerts/{alertId}           (enter/exit/possible_breach/offline/gps_off/stopped/left_campus/still_inside)
  ├── participants/{studentUid}  (join/leave timestamps, statusChanges, disconnects)
  ├── history/{studentUid}/points/{pointId} (sparse trail: move >=10m, zone change, or 60s heartbeat)
  └── report/summary             (pre-computed end-of-session report & timelines)
```

---

## Configuration & Thresholds

All tracking parameters live cleanly in [`src/config/tracking.js`](src/config/tracking.js):
- Hard GPS reject cap: `150 m` | Faculty-selectable zone decision threshold: `30 / 50 / 100 / 150 m` (default `50 m`)
- Speed jump jitter filter: `> 50 km/h` rejected | Stationary average window: last `3` fixes within `15 m`
- History write budget: `>= 10 m` move, zone change, or `60 s` heartbeat
- Status thresholds: `LIVE < 30 s`, `STALE 30–60 s`, `OFFLINE > 60 s`
- Red-zone breach confirmation: `2` consecutive fixes OR `20 s`, accuracy overlap ratio `< 50%` → `possible_breach`
- Default grace period after allowed window ends: `5 min`

### Required Environment Variables (Vercel)
- `FACULTY_ACCESS_KEY` — Secret key required for creating Faculty accounts (16+ characters, verified in `api/register-faculty.js`).
- `FIREBASE_SERVICE_ACCOUNT_JSON` — Service account key used by the same function. Keep it secret.
- Optional high-res satellite tiles: `VITE_MAPBOX_TOKEN` or `VITE_MAPTILER_KEY` (falls back to Esri World Imagery + Labels).

---

## Running Locally & Verification

```bash
npm install
npm run dev
```

### Build & Automated Tests
```bash
npm run build
node testAuth.js
node scripts/testEventManagement.js
node scripts/testFinalComprehensive.js
node scripts/verifyPhase6Personas.js
node scripts/testMultiCollegeFeatures.js
node scripts/testNewFeatures.js
```

---

## Credits

Conceptualized and built for campus coordination and student safety by **Lakshmanaraja Ramaraj** (Department of CSE, Muthayammal Engineering College).

