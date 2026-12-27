import assert from 'node:assert/strict';
import { deleteStudentData } from '../api/delete-account.js';

// Minimal in-memory Firestore: docs live in a Map keyed by their full path.
const store = new Map();
const put = (path, data = {}) => store.set(path, data);
const mkRef = (path) => ({
  path,
  collection: (name) => mkCol(`${path}/${name}`),
  delete: async () => store.delete(path)
});
const mkCol = (path) => ({
  doc: (id) => mkRef(`${path}/${id}`),
  where: (field, op, value) => ({
    get: async () => {
      const docs = [...store.entries()]
        .filter(([p, d]) => p.startsWith(`${path}/`) && p.split('/').length === path.split('/').length + 1 && d[field] === value)
        .map(([p, d]) => ({ ref: mkRef(p), data: () => d }));
      return { docs };
    }
  })
});
const fakeDb = {
  collection: (name) => mkCol(name),
  batch: () => {
    const ops = [];
    return { delete: (ref) => ops.push(ref), commit: async () => ops.forEach((r) => store.delete(r.path)) };
  },
  recursiveDelete: async (ref) => {
    for (const p of [...store.keys()]) if (p === ref.path || p.startsWith(`${ref.path}/`)) store.delete(p);
  }
};
// where('collegeCode', ...) on sessions returns session docs with a .ref that can reach subcollections
const sessionsWhere = mkCol('sessions').where;
fakeDb.collection = (name) => {
  const col = mkCol(name);
  if (name === 'sessions') col.where = (f, o, v) => sessionsWhere(f, o, v);
  return col;
};

// Two sessions of college A, one of college B; two students (u1 is deleted, u2 stays)
put('sessions/AAA111', { collegeCode: 'COLA' });
put('sessions/AAA222', { collegeCode: 'COLA' });
put('sessions/BBB111', { collegeCode: 'COLB' });
for (const code of ['AAA111', 'AAA222', 'BBB111']) {
  for (const uid of ['u1', 'u2']) {
    put(`sessions/${code}/locations/${uid}`, { studentUid: uid });
    put(`sessions/${code}/participants/${uid}`, { studentUid: uid });
    put(`sessions/${code}/history/${uid}`, {});
    put(`sessions/${code}/history/${uid}/points/p1`, { lat: 1 });
    put(`sessions/${code}/history/${uid}/points/p2`, { lat: 2 });
    put(`sessions/${code}/alerts/al_${uid}`, { studentUid: uid });
  }
  put(`sessions/${code}/report/summary`, { total: 2 });
}
put('eventParticipants/e1_u1', { studentId: 'u1' });
put('eventParticipants/e1_u2', { studentId: 'u2' });
put('attendanceRecords/r1', { studentId: 'u1' });

const counts = await deleteStudentData(fakeDb, 'u1', 'COLA');

const left = (prefix) => [...store.keys()].filter((p) => p.startsWith(prefix));
assert.equal(counts.sessions, 2);
for (const code of ['AAA111', 'AAA222']) {
  assert.equal(left(`sessions/${code}/locations/u1`).length, 0);
  assert.equal(left(`sessions/${code}/participants/u1`).length, 0);
  assert.equal(left(`sessions/${code}/history/u1`).length, 0, 'history points removed too');
  assert.equal(left(`sessions/${code}/alerts/al_u1`).length, 0);
  assert.equal(left(`sessions/${code}/locations/u2`).length, 1, 'other student untouched');
  assert.equal(left(`sessions/${code}/history/u2`).length, 3, 'other student history untouched');
  assert.equal(left(`sessions/${code}/report/summary`).length, 1, 'report kept');
}
assert.equal(left('sessions/BBB111/locations/u1').length, 1, 'other college untouched');
assert.equal(left('eventParticipants/e1_u1').length, 0);
assert.equal(left('eventParticipants/e1_u2').length, 1);
assert.equal(left('attendanceRecords/r1').length, 1, 'attendance record kept');
assert.equal(counts.alerts, 2);
assert.equal(counts.eventSignups, 1);

console.log('delete account: all checks passed');
