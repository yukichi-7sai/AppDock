import { gestureTypes } from '../../shared/gestures';
import { touchpadGestureTypes, touchpadInputTypes } from '../../shared/touchpad-gestures';
import {
  sortTriggerStacksForDisplay,
  type TriggerStack,
  type TriggerStackKind,
} from '../../shared/trigger-stacks';

export function emptyGestureStack(kind: TriggerStackKind, input: string): TriggerStack {
  return { kind, input, executionMode: 'inherit', entries: [] };
}

export const gestureMethodLabels = {
  shortcuts: 'gestureAssignments.keyboard',
  gestures: 'settings.commandTriggers.mouseFilter',
  'touchpad-gestures': 'gestureAssignments.touchpad',
} as const;

export function gestureAssignmentTargets(
  stored: readonly TriggerStack[],
  kind: TriggerStackKind,
  issueInputs: Iterable<string>,
  includeEmpty: boolean,
  releaseSwipes?: boolean,
) {
  const byInput = new Map(stored.map((stack) => [stack.input, stack]));
  function include(input: string) {
    if (!byInput.has(input)) byInput.set(input, emptyGestureStack(kind, input));
  }
  for (const input of issueInputs) include(input);
  if (includeEmpty && kind !== 'shortcuts') {
    const catalog =
      kind === 'gestures'
        ? gestureTypes
        : releaseSwipes
          ? touchpadGestureTypes
          : touchpadInputTypes;
    for (const [input] of catalog) include(input);
  }
  return sortTriggerStacksForDisplay([...byInput.values()]);
}
