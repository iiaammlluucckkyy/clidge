import assert from 'node:assert/strict';
import { createCampusBoundaryTracker } from '../src/services/breachDetector.js';

// Roughly a 440 m x 440 m square around (11.4445, 78.2255)
const poly = [
  { lat: 11.4425, lng: 78.2235 }, { lat: 11.4425, lng: 78.2275 },
  { lat: 11.4465, lng: 78.2275 }, { lat: 11.4465, lng: 78.2235 }
];
const zone = { name: 'Campus Boundary', polygonPoints: poly };
const farOut = { lat: 11.4520, lng: 78.2255 }; // ~600 m north of the edge
const nearOut = { lat: 11.4467, lng: 78.2255 }; // ~22 m outside the edge

// 1. a very imprecise fix far outside is ignored
{
  const t = createCampusBoundaryTracker(zone);
  for (let i = 0; i < 6; i++) assert.equal(t.update({ ...farOut, accuracy: 150, timestamp: i * 10000 }), null);
  assert.equal(t.isOutsideCampus(), false);
}
// 2. a fix whose accuracy circle still touches campus does not count
{
  const t = createCampusBoundaryTracker(zone);
  for (let i = 0; i < 6; i++) assert.equal(t.update({ ...nearOut, accuracy: 60, timestamp: i * 10000 }), null);
  assert.equal(t.isOutsideCampus(), false);
}
// 3. three confident fixes spread over 30 s raise the alert; fewer or faster do not
{
  const t = createCampusBoundaryTracker(zone);
  assert.equal(t.update({ ...farOut, accuracy: 10, timestamp: 0 }), null);
  assert.equal(t.update({ ...farOut, accuracy: 10, timestamp: 10000 }), null);
  assert.equal(t.update({ ...farOut, accuracy: 10, timestamp: 20000 }), null, '3 fixes in 20 s is too fast');
  const ev = t.update({ ...farOut, accuracy: 10, timestamp: 30000 });
  assert.equal(ev?.type, 'left_campus');
}
// 4. coming back inside resets the count
{
  const t = createCampusBoundaryTracker(zone);
  t.update({ ...farOut, accuracy: 10, timestamp: 0 });
  t.update({ ...farOut, accuracy: 10, timestamp: 10000 });
  t.update({ lat: 11.4445, lng: 78.2255, accuracy: 10, timestamp: 15000 });
  assert.equal(t.update({ ...farOut, accuracy: 10, timestamp: 40000 }), null, 'count restarted after returning inside');
}
console.log('campus boundary accuracy: all checks passed');
