import assert from 'node:assert/strict';
import { purgeOldLocationData, retentionDays } from '../api/cleanup-history.js';

const DAY = 86400000;
const now = Date.UTC(2027, 0, 1);
const ts = (ms) => ({ toMillis: () => ms, ms });
const store = new Map();
const put = (p, d = {}) => store.set(p, d);
const ref = (path) => ({
  path,
  collection: (n) => ({ path: `${path}/${n}` }),
  set: async (d, o) => store.set(path, o?.merge ? { ...(store.get(path) || {}), ...d } : d),
  get: async () => ({ data: () => store.get(path) })
});
const db = {
  collection: (name) => ({
    doc: (id) => ref(`${name}/${id}`),
    where(f, op, v) { const c = [[f, op, v]]; const q = { where: (f2, o2, v2) => (c.push([f2, o2, v2]), q), orderBy: () => q, limit: (n) => ((q.n = n), q),
      get: async () => {
        const docs = [...store.entries()].filter(([p, d]) => p.split('/').length === 2 && p.startsWith(name + '/') &&
          c.every(([ff, o, vv]) => { const x = d[ff]?.ms; const y = typeof vv.getTime === 'function' ? vv.getTime() : vv.ms; return o === '>' ? x > y : x < y; }))
          .sort((a, b) => a[1].createdAt.ms - b[1].createdAt.ms).slice(0, q.n)
          .map(([p, d]) => ({ ref: ref(p), data: () => d }));
        return { docs };
      } }; return q; }
  }),
  recursiveDelete: async (r) => { for (const p of [...store.keys()]) if (p.startsWith(r.path + '/')) store.delete(p); }
};
// keep Date-aware where for the cleanup state doc
const origDoc = db.collection;
const mk = (code, ageDays) => {
  put(`sessions/${code}`, { createdAt: ts(now - ageDays * DAY), collegeCode: 'C' });
  put(`sessions/${code}/history/u1/points/p1`, { lat: 1 });
  put(`sessions/${code}/locations/u1`, { lat: 1 });
  put(`sessions/${code}/alerts/a1`, { x: 1 });
  put(`sessions/${code}/participants/u1`, { name: 'x' });
  put(`sessions/${code}/report/summary`, { total: 1 });
};
mk('OLD111', 120); mk('OLD222', 95); mk('NEW111', 10); mk('MID111', 89);

const r1 = await purgeOldLocationData(db, now, 90);
assert.equal(r1.sessions, 2);
for (const c of ['OLD111', 'OLD222']) {
  assert.ok(![...store.keys()].some((p) => p.startsWith(`sessions/${c}/`) && /\/(history|locations|alerts)\//.test(p)), 'location data removed');
  assert.ok(store.has(`sessions/${c}/participants/u1`) && store.has(`sessions/${c}/report/summary`), 'attendance + report kept');
  assert.ok(store.get(`sessions/${c}`).locationDataPurgedAt, 'marked purged');
}
for (const c of ['NEW111', 'MID111']) assert.ok(store.has(`sessions/${c}/history/u1/points/p1`), 'recent kept');
assert.ok(store.get('system/historyCleanup').upTo, 'progress saved');

const r2 = await purgeOldLocationData(db, now, 90); // nothing new
assert.equal(r2.sessions, 0);
const r3 = await purgeOldLocationData(db, now + 30 * DAY, 90); // MID111 now old enough
assert.equal(r3.sessions, 1);
assert.ok(!store.has('sessions/MID111/history/u1/points/p1'));
assert.equal(retentionDays(), 90);
console.log('PASS cleanup-history');
