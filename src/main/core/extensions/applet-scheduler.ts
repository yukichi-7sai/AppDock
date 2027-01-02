/** Keep the native interval cadence, skipping ticks while an Applet callback is pending. */
export function scheduleEvery(milliseconds: number, callback: () => unknown): () => void {
  if (!Number.isFinite(milliseconds) || milliseconds < 1000)
    throw new Error('Scheduler interval must be >= 1000 ms');
  let busy = false;
  const run = async () => {
    if (busy) return;
    busy = true;
    try {
      await callback();
    } catch (error) {
      console.error(error);
    } finally {
      busy = false;
    }
  };
  // Node truncates fractional delays, but converts an overflowing delay to 1 ms.
  const interval = Math.trunc(milliseconds);
  const maximumDelay = 2_147_483_647;
  if (interval <= maximumDelay) {
    const timer = setInterval(run, interval);
    return () => clearInterval(timer);
  }

  let started = performance.now();
  const tick = () => {
    const now = performance.now();
    const remaining = interval - (now - started);
    if (remaining > 0) {
      timer = setTimeout(tick, Math.min(maximumDelay, Math.ceil(remaining)));
      return;
    }
    // Count a delayed wake once, not once per missed period. Arm before running so
    // disposal from inside the callback also cancels the next period.
    started = now;
    timer = setTimeout(tick, maximumDelay);
    void run();
  };
  let timer = setTimeout(tick, maximumDelay);
  return () => clearTimeout(timer);
}
