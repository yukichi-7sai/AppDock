import type { SettingDefinition } from './contracts';

/** Visibility never removes or resets stored values. */
export function isSettingVisible(
  field: Pick<SettingDefinition, 'visibleWhen'>,
  values: Record<string, unknown>,
): boolean {
  const condition = field.visibleWhen;
  return (
    !condition ||
    (Array.isArray(condition) ? condition : [condition]).every(
      (entry) => values[entry.key] === entry.equals,
    )
  );
}

export function settingVisibilityValues(
  definitions: SettingDefinition[],
  stored: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    definitions.map((field) => [field.key, stored[field.key] ?? field.default]),
  );
}

/** Search leads to the controlling field without changing the selected mode. */
export function visibleSettingTarget(
  field: SettingDefinition,
  definitions: SettingDefinition[],
  values: Record<string, unknown>,
): SettingDefinition {
  const byKey = new Map(definitions.map((entry) => [entry.key, entry]));
  const visited = new Set<string>();
  while (!isSettingVisible(field, values) && !visited.has(field.key)) {
    visited.add(field.key);
    const condition = field.visibleWhen!;
    const failed = (Array.isArray(condition) ? condition : [condition]).find(
      (entry) => values[entry.key] !== entry.equals,
    );
    const source = failed && byKey.get(failed.key);
    if (!source) break;
    field = source;
  }
  return field;
}
