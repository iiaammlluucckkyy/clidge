import assert from 'node:assert/strict';
import { resilientSnapshot } from '../src/services/resilientSnapshot.js';

// Fake Firestore listener: records callbacks so the test can fire data/errors by hand.
const makeFake = () => {
  const calls = [];
  const snapshotFn = (ref, onData, onErr) => {
    const c = { ref, onData, onErr, unsubbed: false };
    calls.push(c);
    return () => { c.unsubbed = true; };
  };
  return { calls, snapshotFn };
};
const makeClock = () => {
  const tasks = [];
  return {
    tasks,
    schedule: (fn, ms) => { const t = { fn, ms, cancelled: false }; tasks.push(t); return t; },
    cancel: (t) => { t.cancelled = true; }
  };
};
const quiet = (fn) => { const w = console.warn; console.warn = () => {}; try { fn(); } finally { console.warn = w; } };

// 1. error -> reconnects with backoff 1s, 2s, 4s; data resets the counter
{
  const f = makeFake(), clk = makeClock(), got = [];
  resilientSnapshot('ref', (s) => got.push(s), () => assert.fail('no final error yet'),
    { snapshotFn: f.snapshotFn, schedule: clk.schedule, cancel: clk.cancel, target: null });
  assert.equal(f.calls.length, 1);
  quiet(() => f.calls[0].onErr(new Error('boom')));
  assert.equal(clk.tasks[0].ms, 1000);
  clk.tasks[0].fn();
  assert.equal(f.calls.length, 2);
  quiet(() => f.calls[1].onErr(new Error('boom')));
  assert.equal(clk.tasks[1].ms, 2000);
  clk.tasks[1].fn();
  f.calls[2].onData('hello');
  assert.deepEqual(got, ['hello']);
  quiet(() => f.calls[2].onErr(new Error('boom')));
  assert.equal(clk.tasks[2].ms, 1000, 'counter resets after good data');
}

// 2. gives up after maxRetries and calls the final fallback once
{
  const f = makeFake(), clk = makeClock(); let finals = 0;
  resilientSnapshot('ref', () => {}, () => { finals += 1; },
    { maxRetries: 2, snapshotFn: f.snapshotFn, schedule: clk.schedule, cancel: clk.cancel, target: null });
  quiet(() => f.calls[0].onErr(new Error('x'))); clk.tasks[0].fn();
  quiet(() => f.calls[1].onErr(new Error('x'))); clk.tasks[1].fn();
  quiet(() => f.calls[2].onErr(new Error('x')));
  assert.equal(finals, 1);
  assert.equal(f.calls.length, 3);
}

// 3. unsubscribe cancels pending retry and the live listener
{
  const f = makeFake(), clk = makeClock();
  const stop = resilientSnapshot('ref', () => {}, () => {},
    { snapshotFn: f.snapshotFn, schedule: clk.schedule, cancel: clk.cancel, target: null });
  quiet(() => f.calls[0].onErr(new Error('x')));
  stop();
  assert.equal(clk.tasks[0].cancelled, true);
  const f2 = makeFake();
  const stop2 = resilientSnapshot('ref', () => {}, () => {}, { snapshotFn: f2.snapshotFn, target: null });
  stop2();
  assert.equal(f2.calls[0].unsubbed, true);
}

// 4. after giving up, coming back online restarts the listener
{
  const f = makeFake(), clk = makeClock(); const handlers = {};
  const target = { addEventListener: (n, h) => { handlers[n] = h; }, removeEventListener: () => {} };
  resilientSnapshot('ref', () => {}, () => {},
    { maxRetries: 0, snapshotFn: f.snapshotFn, schedule: clk.schedule, cancel: clk.cancel, target });
  quiet(() => f.calls[0].onErr(new Error('x')));
  handlers.online();
  assert.equal(f.calls.length, 2);
}

console.log('resilientSnapshot: all checks passed');
