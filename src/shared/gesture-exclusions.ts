import { normalizeProcessName, processNameIndex, prepareProcessNames } from './settings-indexes';

interface GestureExclusions {
  excludedProcesses?: readonly string[];
  excludeRemoteDesktop?: boolean;
}
const empty: readonly string[] = Object.freeze([]);
const remoteDesktopProcesses = ['mstsc', 'msrdc'];
const remoteExclusions = new WeakMap<readonly string[], readonly string[]>();

/** Automatic exclusions are effective input policy, never additions to the editable list. */
export function effectiveGestureExclusions(settings: GestureExclusions): readonly string[] {
  const manual = settings.excludedProcesses ?? empty;
  if (settings.excludeRemoteDesktop === false) return manual;
  let effective = Object.isFrozen(manual) ? remoteExclusions.get(manual) : undefined;
  if (!effective) {
    const manualIndex = processNameIndex(manual);
    const automatic = remoteDesktopProcesses.filter((process) => !manualIndex.has(process));
    if (!automatic.length) return manual;
    effective = [...manual, ...automatic];
    prepareProcessNames(effective);
    if (Object.isFrozen(manual)) remoteExclusions.set(manual, effective);
  }
  return effective;
}

export function gestureTargetExcluded(settings: GestureExclusions, processName?: string): boolean {
  const effective = effectiveGestureExclusions(settings);
  return (
    effective.length > 0 &&
    (!processName || processNameIndex(effective).has(normalizeProcessName(processName)))
  );
}
