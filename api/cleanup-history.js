/**
 * Vercel Cron job: automatically deletes old location data.
 *
 * Runs once a day (see vercel.json). For every session older than the retention period
 * (default 90 days) it removes the location history, last known locations and alerts.
 * It KEEPS the session itself, the participant list and the session report, because those
 * are the college's attendance records.
 *
 * Protected by CRON_SECRET: Vercel automatically sends it as "Authorization: Bearer <secret>".
 * Needs FIREBASE_SERVICE_ACCOUNT_JSON and CRON_SECRET in the Vercel environment.
 * Free plan friendly: progress is saved in system/historyCleanup so each run reads only new sessions.
 */
import { timingSafeEqual } from 'node:crypto';
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE = 100;

const adminApp = () =>
  getApps()[0] ||
  initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)) });

export const retentionDays = () => {
  const n = Number(process.env.HISTORY_RETENTION_DAYS);
  return Number.isFinite(n) && n >= 7 ? Math.floor(n) : 90;
};

const toMillis = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : 0);

/** Deletes old location data. `db` needs collection/doc/recursiveDelete. Returns counts. */
export const purgeOldLocationData = async (db, now = Date.now(), days = 90) => {
  const cutoff = new Date(now - days * DAY_MS);
  const stateRef = db.collection('system').doc('historyCleanup');
  const state = (await stateRef.get()).data() || {};
  let from = state.upTo || new Date(0);
  const result = { sessions: 0, cutoff: cutoff.toISOString() };

  for (;;) {
    const snap = await db
      .collection('sessions')
      .where('createdAt', '>', from)
      .where('createdAt', '<', cutoff)
      .orderBy('createdAt', 'asc')
      .limit(PAGE)
      .get();
    for (const s of snap.docs) {
      await db.recursiveDelete(s.ref.collection('history'));
      await db.recursiveDelete(s.ref.collection('locations'));
      await db.recursiveDelete(s.ref.collection('alerts'));
      await s.ref.set({ locationDataPurgedAt: new Date(now) }, { merge: true });
      result.sessions += 1;
    }
    if (snap.docs.length < PAGE) {
      from = cutoff; // everything older than the cutoff has now been handled
      break;
    }
    from = snap.docs[snap.docs.length - 1].data().createdAt;
  }
  await stateRef.set({ upTo: from, lastRunAt: new Date(now), retentionDays: days }, { merge: true });
  return result;
};

const secretMatches = (given, expected) => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (!secret || !process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    console.error('cleanup-history: CRON_SECRET or FIREBASE_SERVICE_ACCOUNT_JSON missing');
    return res.status(500).json({ error: 'Cleanup is not configured.' });
  }
  const given = (req.headers.authorization || '').replace(/^Bearer /i, '');
  if (!secretMatches(given, secret)) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const db = getFirestore(adminApp());
    const result = await purgeOldLocationData(db, Date.now(), retentionDays());
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    console.error('cleanup-history failed:', err?.message || err);
    return res.status(500).json({ error: 'Cleanup failed.' });
  }
}
