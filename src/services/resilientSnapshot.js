import { onSnapshot } from 'firebase/firestore';

/**
 * onSnapshot that reconnects by itself.
 *
 * A Firestore listener that errors is dead for good. For live screens (faculty map,
 * sessions, alerts) that means a stale page until the user reloads. This wrapper
 * re-subscribes with backoff (1s, 2s, 4s ... max 15s). After `maxRetries` failures in a
 * row it calls `onFinalError` (the old fallback behaviour) and then waits for the browser
 * to come back online / the tab to become visible before trying again.
 *
 * Returns an unsubscribe function that also cancels any pending retry.
 */
export const resilientSnapshot = (ref, onData, onFinalError, options = {}) => {
  const {
    maxRetries = 6,
    label = 'Listener',
    snapshotFn = onSnapshot,
    schedule = setTimeout,
    cancel = clearTimeout,
    target = typeof window !== 'undefined' ? window : null
  } = options;

  let unsub = null;
  let timer = null;
  let stopped = false;
  let dead = false;
  let attempts = 0;

  const start = () => {
    if (stopped) return;
    dead = false;
    unsub = snapshotFn(
      ref,
      (snap) => {
        attempts = 0;
        onData(snap);
      },
      (err) => {
        if (stopped) return;
        console.warn(`${label} error:`, err?.message || err);
        dead = true;
        unsub = null;
        if (attempts >= maxRetries) {
          onFinalError?.(err);
          return;
        }
        attempts += 1;
        const delay = Math.min(1000 * 2 ** (attempts - 1), 15000);
        timer = schedule(() => {
          timer = null;
          start();
        }, delay);
      }
    );
  };

  const wake = () => {
    if (stopped || !dead || timer) return;
    if (target?.document && target.document.visibilityState === 'hidden') return;
    attempts = 0;
    start();
  };

  target?.addEventListener?.('online', wake);
  target?.document?.addEventListener?.('visibilitychange', wake);

  start();

  return () => {
    stopped = true;
    if (timer) cancel(timer);
    if (unsub) unsub();
    target?.removeEventListener?.('online', wake);
    target?.document?.removeEventListener?.('visibilitychange', wake);
  };
};
