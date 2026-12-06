/** Declarative object paths only; never expressions or prototype traversal. */
export function generationPath(path: string): string[] {
  const parts = path.split('.');
  if (
    !parts.every((part) => /^[A-Za-z_][A-Za-z0-9_-]*$/.test(part)) ||
    parts.some((part) => ['__proto__', 'prototype', 'constructor'].includes(part))
  )
    throw Error('Invalid parameter path');
  return parts;
}
export function generationValue(value: unknown, path: string): unknown {
  for (const key of generationPath(path)) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.hasOwn(value, key))
      return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}
export function setGenerationValue(body: Record<string, unknown>, path: string, value: unknown) {
  const parts = generationPath(path);
  let target = body;
  const parents: [Record<string, unknown>, string][] = [];
  for (const key of parts.slice(0, -1)) {
    if (
      Object.hasOwn(target, key) &&
      (!target[key] || typeof target[key] !== 'object' || Array.isArray(target[key]))
    )
      throw Error('Parameter parent is not an object');
    if (!Object.hasOwn(target, key)) {
      if (value === undefined) return;
      target[key] = {};
    }
    parents.push([target, key]);
    target = target[key] as Record<string, unknown>;
  }
  const key = parts[parts.length - 1];
  if (value === undefined) {
    delete target[key];
    for (const [parent, name] of parents.reverse()) {
      if (Object.keys(parent[name] as object).length) break;
      delete parent[name];
    }
  } else target[key] = value;
}
export const generationPathsOverlap = (a: string, b: string) =>
  a === b || a.startsWith(b + '.') || b.startsWith(a + '.');
