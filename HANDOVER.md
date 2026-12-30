# CLIDGE: Project Handover

_Prepared 14 December 2026. This file contains **no private keys**. Hand those over separately (section 5)._

## 1. What the project is
CLIDGE is a campus web app for consent-based live location sharing, restricted-zone alerts, session reports and event attendance.
Faculty start a session and watch a map. Students join with a 6-character code or QR link and choose when to share.

- Repository: https://github.com/iiaammlluucckkyy/clidge
- Live site: https://clidge.vercel.app
- Original author (from README): Lakshmanaraja Ramaraj

## 2. Current status (read first)
- Security fixes are written but **not pushed or deployed**. The GitHub repository and live site may still have the old holes.
- On 16 Dec 2026 the production build succeeded, all 6 Node test suites (159 checks) and 31 Python tests passed, and the built files contain no demo passwords or old keys.
- `firestore.rules` and the live signup flow are **untested**. Test them on a test Firebase project first.
- Follow [SECURITY.md](SECURITY.md) before real users.

## 3. Structure
| Path | Contents |
|---|---|
| `src/pages`, `src/components` | React screens |
| `src/context` | Auth, location, events, attendance state |
| `src/services` | Firebase reads and writes, alerts, reports |
| `src/config/tracking.js` | GPS and alert thresholds |
| `api/register-faculty.js` | Vercel function, the only way to create faculty |
| `firestore.rules` | Database access rules |
| `backend/` | Optional Flask API (QR attendance) |
| `scripts/`, `testAuth.js` | Node tests and document generators |
| `docs/` | Older documentation, partly outdated |

Stack: React 18, Vite 6, Tailwind, Leaflet, Firebase Auth and Firestore, Vercel, Flask. Use **Node 24.12 or newer** (required by the Firebase library).

## 4. Public configuration
The Firebase web config is visible to every visitor by design. It is set in `src/services/firebaseConfig.js`:

```js
apiKey: "AIzaSyBKAxB4fN8-RcB4iPkrglb56-3Vg3MNyvM"
authDomain: "clidge-827ab.firebaseapp.com"
projectId: "clidge-827ab"
storageBucket: "clidge-827ab.firebasestorage.app"
messagingSenderId: "193612065259"
appId: "1:193612065259:web:7ef29c726d46b33ac091ae"
```

Restrict the API key to your domain in Google Cloud Console.

> **Warnings**
> - This pasted config **overrides** the `VITE_FIREBASE_*` variables. `npm run dev` and preview deployments use the **real database**. For a test project, edit this file.
> - Project IDs disagree: the app uses `clidge-827ab`, `.firebaserc` says `clidge-campus`, and `backend/.env.example` says `clidge-smart-campus`. Confirm which is real, and always pass `--project` to the Firebase CLI.

## 5. Private secrets (hand over through a password manager)
Never put these values in this file, in Git or in chat.

| Secret | Where it is set | How to get or create it | Given to new owner |
|---|---|---|---|
| `FACULTY_ACCESS_KEY` | Vercel environment variables | Create a new one (command below) | [ ] |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Vercel, and backend host | Firebase Console → Project settings → Service accounts | [ ] |
| `CRON_SECRET` | Vercel | Make up a long random string (32+ characters). Never share it or commit it. Used by the daily cleanup job `/api/cleanup-history`, which deletes location data of sessions older than 90 days (change with optional `HISTORY_RETENTION_DAYS`, minimum 7). | [ ] |
| `SECRET_KEY` | Backend host | Create a new one (command below) | [ ] |
| `VITE_MAPBOX_TOKEN` / `VITE_MAPTILER_KEY` (optional) | Vercel | Provider dashboard. Visible in the browser, so restrict by domain | [ ] |
| `VITE_RECAPTCHA_SITE_KEY` (optional, public) | Vercel | reCAPTCHA v3 admin console | [ ] |

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
```

**Old faculty keys are compromised** because they are in Git history. Do not reuse them.

### Account access to transfer
| Service | Action | Done |
|---|---|---|
| GitHub | Transfer the repository or add the new owner | [ ] |
| Firebase / Google Cloud | Add as Owner; check billing and budget alerts | [ ] |
| Vercel | Transfer the project | [ ] |
| Render (if used) | Transfer the service | [ ] |

After handover, remove the old owner and create new keys.

## 6. Run locally
```bash
npm ci
npm run dev          # http://localhost:5173
```

### Local demo mode (no real database)
Open `http://localhost:5173/?localDemo=1`. Data stays in the browser. This switch does not work on the published site.
The accounts below are test data from the source code. **Never create them in real Firebase.**

| Role | Email | Password | College code |
|---|---|---|---|
| Faculty | `indrapriyadharshini@clidge.edu.in` | `Teacher@123` | `MEC001` |
| Faculty | `meenakshi.cse@muthayammal.edu.in` | `Password@123` | `MEC001` |
| Student | `lakshmanaraja@clidge.edu.in` | `Student@123` | `MEC001` |

In demo mode on the dev server, faculty signup accepts any non-empty key.
If you used demo mode before, clear the site data to reset it.

### Faculty signup against real Firebase
`npm run dev` does not run `/api`. Use `npx vercel dev` with `FACULTY_ACCESS_KEY` and `FIREBASE_SERVICE_ACCOUNT_JSON` set in `.env.local`.

### Flask backend (optional)
```bash
cd backend
pip install -r requirements.txt
python run.py        # http://127.0.0.1:5000
```

`backend/.env` for local testing only:
```ini
FLASK_ENV=development
ALLOW_DEV_TOKENS=True
SECRET_KEY=<any-local-value>
FIREBASE_PROJECT_ID=clidge-827ab
# FIREBASE_SERVICE_ACCOUNT_PATH=./serviceAccountKey.json
```
Set `VITE_ENABLE_FLASK_API=true` in the root `.env` to connect the frontend.
In production set `FLASK_ENV=production`, never set `ALLOW_DEV_TOKENS`, set `CORS_ORIGINS`, and set `VITE_FLASK_API_URL`.

## 7. Tests
```bash
npm run build
node testAuth.js
node scripts/testEventManagement.js
node scripts/testFinalComprehensive.js
node scripts/verifyPhase6Personas.js
node scripts/testMultiCollegeFeatures.js
node scripts/testNewFeatures.js
cd backend && python -m pytest tests -v
```
All passed on 16 Dec 2026 (scratch copy, Node 22).

## 8. Deploy
1. Set the variables from section 5 in Vercel.
2. Deploy the site.
3. Right after: `firebase deploy --only firestore:rules --project clidge-827ab`
4. Follow the cleanup and test checklist in [SECURITY.md](SECURITY.md).

## 9. Known issues
- Signal-lost alerts work only while the faculty map is open.
- Email addresses are not verified.
- Anyone with a college code can register as its student.
- Phone GPS can be faked.
- No in-app deletion of location history.
- Coordinates outside known zones are sent to OpenStreetMap for address lookup.
