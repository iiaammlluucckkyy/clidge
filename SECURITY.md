# Deploying CLIDGE safely

Do these in order. Test on a separate Firebase project or a Vercel preview first.

## 1. Rotate secrets
Earlier faculty keys are in this repository's history. Treat them as public.
Generate a new one, for example: `node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"`

## 2. Vercel environment variables
| Name | Value |
|---|---|
| `FACULTY_ACCESS_KEY` | the new key (16+ characters) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | service account key JSON, same Firebase project as the web app |
| `VITE_RECAPTCHA_SITE_KEY` | optional, enables App Check |

Remove `ADMIN_PROVISION_SECRET` and `VITE_ADMIN_PROVISION_SECRET` if present.

## 3. Deploy the app and the rules together
1. Deploy the site.
2. Right after, deploy the rules: `firebase deploy --only firestore:rules --project clidge-827ab` (or paste `firestore.rules` into the console).

## 4. Clean existing data (Firebase Console)
- In `users`, check every document with `role: teacher`. Delete any you do not recognise, in Authentication too.
- Delete demo accounts (`@clidge.edu.in`, demo faculty) if they exist in Authentication.
- Check `zones` for names containing `<` or `>`.

## Test before real users
On a preview deployment with a test Firebase project, try: faculty signup, student signup, login, start a session,
join from a phone, draw a circle and a polygon zone, trigger a red-zone alert, acknowledge it, end the session,
open the report and export PDF/CSV, scan a session QR with the camera.
Watch the browser console for "Content-Security-Policy" or "permission-denied" errors.

## 5. Console settings
- Restrict the web API key to your domain (Google Cloud Console → Credentials).
- Enable App Check enforcement for Firestore and Authentication after verifying the site works.
- Turn on budget alerts.

## Flask backend (optional)
Never set `ALLOW_DEV_TOKENS` on a public server. Set `FLASK_ENV=production` and `FIREBASE_SERVICE_ACCOUNT_JSON`.

If the backend is hosted anywhere other than `*.onrender.com`, add its address to `connect-src` in `vercel.json`.

## Known limits
- GPS and network data from a phone can be faked. Do not use them as the only proof of attendance.
- Email addresses are not verified at signup.
- There is no in-app deletion of location history.
- Anyone who knows a college code can register as a student of that college.
