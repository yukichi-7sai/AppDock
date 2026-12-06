/** Preserve exact millisecond arithmetic; long waits use successive native timers. */
export const maximumGenerationTimeoutSeconds = Math.floor(Number.MAX_SAFE_INTEGER / 1000);
export const defaultGenerationTimeoutSeconds = 1800;
export const validGenerationTimeoutSeconds = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  value <= maximumGenerationTimeoutSeconds;
