/**
 * Vercel Serverless Function: the ONLY way to create a faculty account.
 *
 * The browser creates the Firebase Auth user, then calls this with its ID token and the
 * Faculty Access Key. This function verifies both and writes the college + teacher profile
 * with the Admin SDK. Firestore rules forbid clients from writing role 'teacher'.
 *
 * Required Vercel environment variables (never prefix with VITE_):
 *   FACULTY_ACCESS_KEY             at least 16 characters, newly generated
 *   FIREBASE_SERVICE_ACCOUNT_JSON  service account key JSON for your Firebase project
 */
import crypto from 'node:crypto';
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const MIN_KEY_LENGTH = 16;
const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_USER = 5;
const MAX_PER_IP = 20;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Keys that were once committed to the repository. They must never be accepted again.
const COMPROMISED_KEY_DIGESTS = [
  '1a547ce6f1d9765b6e542f35ecc4f33663defc8c1d066aef1a7165774821db45',
  '4e66cffe6b6c9638073b66e12be82c3f4d257bd1e18de35a95d8d3efe402318b'
];

const sha256 = (value) => crypto.createHash('sha256').update(value).digest();

const clean = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

const adminApp = () =>
  getApps()[0] ||
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)) });

/** Count this attempt and report whether the caller is still under the hourly limit. */
const withinLimit = (db, id, max) => {
  const ref = db.collection('facultyKeyAttempts').doc(id);
  return db.runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data();
    const now = Date.now();
    const fresh = !data || now - data.windowStart > WINDOW_MS;
    const count = fresh ? 1 : data.count + 1;
    tx.set(ref, { count, windowStart: fresh ? now : data.windowStart });
    return count <= max;
  });
};

const randomCode = () =>
  Array.from({ length: 6 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

  // Trim: a pasted env value often carries a trailing space or newline.
  const expected = (process.env.FACULTY_ACCESS_KEY || '').trim();
  if (
    expected.length < MIN_KEY_LENGTH ||
    COMPROMISED_KEY_DIGESTS.includes(sha256(expected).toString('hex')) ||
    !process.env.FIREBASE_SERVICE_ACCOUNT_JSON
  ) {
    console.error('register-faculty: FACULTY_ACCESS_KEY (new, 16+ chars) or FIREBASE_SERVICE_ACCOUNT_JSON missing');
    return res.status(500).json({ error: 'Faculty signup is not configured. Check FACULTY_ACCESS_KEY on the server.' });
  }

  try {
    const app = adminApp();
    const db = getFirestore(app);

    const idToken = (req.headers.authorization || '').replace(/^Bearer /i, '');
    let user;
    try {
      user = await getAuth(app).verifyIdToken(idToken, true);
    } catch {
      return res.status(401).json({ error: 'Please sign in again.' });
    }

    const ip = String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim();
    const userOk = await withinLimit(db, `uid_${user.uid}`, MAX_PER_USER);
    const ipOk = await withinLimit(db, `ip_${sha256(ip).toString('hex').slice(0, 32)}`, MAX_PER_IP);
    if (!userOk || !ipOk) return res.status(429).json({ error: 'Too many attempts. Try again in an hour.' });

    const body = (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body) || {};
    const submitted = typeof body.key === 'string' ? body.key.trim() : '';
    if (!crypto.timingSafeEqual(sha256(submitted), sha256(expected))) {
      return res.status(403).json({ error: 'Invalid Faculty Access Key.' });
    }

    const name = clean(body.name, 80);
    const collegeName = clean(body.collegeName, 120);
    const timezone = clean(body.timezone, 60) || 'UTC';
    if (!name || !collegeName) return res.status(400).json({ error: 'Name and college name are required.' });

    const collegeCode = await db.runTransaction(async (tx) => {
      const userRef = db.collection('users').doc(user.uid);
      if ((await tx.get(userRef)).exists) throw new Error('PROFILE_EXISTS');

      let code;
      for (let i = 0; i < 5 && !code; i++) {
        const candidate = randomCode();
        if (!(await tx.get(db.collection('colleges').doc(candidate))).exists) code = candidate;
      }
      if (!code) throw new Error('NO_CODE');

      tx.create(db.collection('colleges').doc(code), {
        code,
        name: collegeName,
        timezone,
        createdBy: user.uid,
        createdAt: FieldValue.serverTimestamp()
      });
      tx.create(userRef, {
        uid: user.uid,
        name,
        email: user.email || '',
        role: 'teacher',
        collegeCode: code,
        collegeName,
        collegeTimezone: timezone,
        registrationNumber: clean(body.registrationNumber, 40).toUpperCase(),
        department: clean(body.department, 80) || 'General',
        year: 'Faculty',
        createdAt: FieldValue.serverTimestamp()
      });
      return code;
    });

    return res.status(200).json({ collegeCode, collegeName, timezone });
  } catch (err) {
    if (err.message === 'PROFILE_EXISTS') return res.status(409).json({ error: 'This account already has a profile.' });
    console.error('register-faculty failed:', err);
    return res.status(500).json({ error: 'Could not create the faculty account.' });
  }
}
