/** Opaque Applet-owned UI preferences; values never enter ordinary settings. */
export interface AppletUiStateSnapshot<T = unknown> {
  value: T | null;
  revision: string;
}

export function validUiStateKey(key: unknown): key is string {
  return (
    typeof key === 'string' &&
    /^[a-zA-Z0-9._-]+$/.test(key) &&
    !['__proto__', 'constructor', 'prototype'].includes(key)
  );
}

export function assertUiStateValue(value: unknown): void {
  const pending = [value];
  const seen = new Set<object>();
  while (pending.length) {
    const current = pending.pop();
    if (current === null || typeof current === 'string' || typeof current === 'boolean') continue;
    if (typeof current === 'number' && Number.isFinite(current)) continue;
    if (!current || typeof current !== 'object' || seen.has(current))
      throw Error('Invalid Applet UI state value');
    seen.add(current);
    if (
      !Array.isArray(current) &&
      ![Object.prototype, null].includes(Object.getPrototypeOf(current))
    )
      throw Error('Invalid Applet UI state object');
    for (const [key, item] of Object.entries(current)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key))
        throw Error('Invalid Applet UI state property');
      pending.push(item);
    }
  }
}
