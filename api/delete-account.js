/**
 * Vercel Serverless Function: lets a STUDENT delete their own account and data.
 *
 * The browser asks the student to re-enter their password, then calls this with a fresh ID
 * token. This function checks the token is recent, then with the Admin SDK removes:
 *   - the student's live location, participant record, location history and alerts in every
 *     session of their college
 *   - their event sign-ups
 *   - their profile and sign-in account
 * Attendance records and end-of-session reports are the college's records and are kept.
 * Faculty accounts cannot be deleted here.
 *
 * Needs FIREBASE_SERVICE_ACCOUNT_JSON in the Vercel environment (already set for register-faculty).
 */
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const RECENT_LOGIN_MS = 5 * 60 * 1000;
const BATCH = 400;

const adminApp = () =>
  getApps()[0] ||
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)) });

const deleteAll = async (db, snap) => {
  let count = 0;
  for (let i = 0; i < snap.docs.length; i += BATCH) {
    const batch = db.batch();
    snap.docs.slice(i, i + BATCH).forEach((d) => batch.delete(d.ref));
    await batch.commit();
    count += Math.min(BATCH, snap.docs.length - i);
  }
  return count;
};

/** Removes one student's data. `db` only needs collection/doc/batch/recursiveDelete. */
export const deleteStudentData = async (db, uid, collegeCode) => {
  const counts = { sessions: 0, alerts: 0, eventSignups: 0 };

  const sessions = await db.collection('sessions').where('collegeCode', '==', collegeCode).get();
  for (const s of sessions.docs) {
    const base = s.ref;
    await db.recursiveDelete(base.collection('locations').doc(uid));
    await db.recursiveDelete(base.collection('participants').doc(uid));
    await db.recursiveDelete(base.collection('history').doc(uid));
    counts.alerts += await deleteAll(db, await base.collection('alerts').where('studentUid', '==', uid).get());
    counts.sessions += 1;
  }

  counts.eventSignups += await deleteAll(
    db,
    await db.collection('eventParticipants').where('studentId', '==', uid).get()
  );
  return counts;
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    console.error('delete-account: FIREBASE_SERVICE_ACCOUNT_JSON missing');
    return res.status(500).json({ error: 'Account deletion is not configured.' });
  }

  try {
    const app = adminApp();
    const auth = getAuth(app);
    const db = getFirestore(app);

    const idToken = (req.headers.authorization || '').replace(/^Bearer /i, '');
    let decoded;
    try {
      decoded = await auth.verifyIdToken(idToken, true);
    } catch {
      return res.status(401).json({ error: 'Please sign in again.' });
    }
    if (!decoded.auth_time || Date.now() - decoded.auth_time * 1000 > RECENT_LOGIN_MS) {
      return res.status(401).json({ error: 'Please confirm your password again.' });
    }

    const profileSnap = await db.collection('users').doc(decoded.uid).get();
    const profile = profileSnap.data();
    if (profileSnap.exists && profile.role !== 'student') {
      return res.status(403).json({ error: 'Faculty accounts cannot be deleted here. Contact the app owner.' });
    }

    if (profileSnap.exists && profile.collegeCode) {
      await deleteStudentData(db, decoded.uid, profile.collegeCode);
    }
    if (profileSnap.exists) await profileSnap.ref.delete();
    await auth.deleteUser(decoded.uid);

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('delete-account failed:', err?.message || err);
    return res.status(500).json({ error: 'Could not delete the account. Please try again.' });
  }
}
