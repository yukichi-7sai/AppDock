/** User-selected deadlines support safe integers beyond a single native timer span. */
export function deadline(milliseconds: number | undefined, expire: () => void): () => void {
  if (milliseconds === undefined) return () => {};
  if (!Number.isSafeInteger(milliseconds) || milliseconds <= 0) throw Error('Invalid deadline');
  const started = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = () => {
    const remaining = milliseconds - (performance.now() - started);
    if (remaining <= 0) expire();
    else timer = setTimeout(tick, Math.min(remaining, 2147483647));
  };
  tick();
  return () => clearTimeout(timer);
}
