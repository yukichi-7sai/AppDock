import type { SettingsPageAuxiliary } from '../../shared/settings-page';
import { firstTouchpadInput, touchpadId } from '../../shared/touchpad-gestures';
import type { GestureFileIssue, TriggerStack } from '../../shared/trigger-stacks';

export const gestureStatusLabels = {
  enabled: 'gestureAssignments.state.enabled',
  disabled: 'gestureAssignments.state.disabled',
  triggerDisabled: 'gestureAssignments.state.triggerDisabled',
  swipeTiming: 'gestureAssignments.state.swipeTiming',
  unconnected: 'gestureAssignments.state.unconnected',
  windowsChanged: 'gestureAssignments.state.windowsChanged',
  unavailable: 'gestureAssignments.state.unavailable',
  checking: 'gestureAssignments.state.checking',
  unknown: 'gestureAssignments.state.unknown',
  invalidFile: 'gestureAssignments.fileInvalid',
  unavailableFile: 'gestureAssignments.fileUnavailable',
} as const;

export type GestureStatus = keyof typeof gestureStatusLabels;
export type GestureStatusDetails = { state: GestureStatus; reason?: string };

export function gestureAssignmentStatus(
  stack: TriggerStack,
  issue: GestureFileIssue | undefined,
  {
    triggerEnablement,
    touchpadReleaseSwipes,
    touchpadInputEnablement,
    touchpad,
  }: SettingsPageAuxiliary,
): GestureStatusDetails {
  if (issue)
    return {
      state: issue.reason === 'invalid' ? 'invalidFile' : 'unavailableFile',
      reason: issue.file,
    };
  if (triggerEnablement?.[stack.kind] === false) return { state: 'disabled' };
  if (stack.enabled === false) return { state: 'triggerDisabled' };
  if (stack.kind !== 'touchpad-gestures') return { state: 'enabled' };

  const input = touchpadId(stack.input);
  if (input.includes('-') && touchpadReleaseSwipes === false) return { state: 'swipeTiming' };
  if (touchpadInputEnablement?.[input] === false) return { state: 'unconnected' };
  const connection = touchpad?.statuses.find((item) => item.gesture === firstTouchpadInput(input));
  if (connection?.state === 'conflict')
    return { state: 'windowsChanged', reason: connection.message };
  if (touchpad?.busy || connection?.state === 'checking' || connection?.state === 'applying')
    return { state: 'checking' };
  if (connection?.state === 'error' || connection?.state === 'unavailable')
    return { state: 'unavailable', reason: connection.message };
  return { state: connection?.state === 'connected' ? 'enabled' : 'unknown' };
}
