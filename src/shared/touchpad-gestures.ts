import { localizedMetadata } from './translation-metadata';
import { effectiveGestureExclusions } from './gesture-exclusions';
import { hostText } from './i18n';
import { inputRows } from './settings-indexes';
import {
  inputExecutionMode,
  parseInputSwitches,
  parseInputExecutionModes,
  type InputExecutionModes,
} from './input-execution';
import {
  commandCondition,
  defaultConditionEnvironment,
  type ConditionEnvironment,
  type TriggerContext,
} from './command-conditions';
import { planCommandBatch, type CommandCatalogEntry } from './command-execution';
import {
  defaultGestures,
  moveDirections,
  parseGestureBindings,
  type GestureBinding,
} from './gestures';
import { parseKeybindingOptions } from './keybindings';
import {
  defaultGestureIndicator,
  parseGestureIndicator,
  type GestureIndicatorSettings,
} from './gesture-indicator-settings';

export const touchpadInputTypes = localizedMetadata(
  () =>
    [
      ['three.tap', hostText('settings.touchpad-gestures.threeTap')],
      ['three.click', hostText('settings.touchpad-gestures.threeClick')],
      ['three.up', hostText('settings.touchpad-gestures.threeUp')],
      ['three.down', hostText('settings.touchpad-gestures.threeDown')],
      ['three.left', hostText('settings.touchpad-gestures.threeLeft')],
      ['three.right', hostText('settings.touchpad-gestures.threeRight')],
      ['four.tap', hostText('settings.touchpad-gestures.fourTap')],
      ['four.click', hostText('settings.touchpad-gestures.fourClick')],
      ['four.up', hostText('settings.touchpad-gestures.fourUp')],
      ['four.down', hostText('settings.touchpad-gestures.fourDown')],
      ['four.left', hostText('settings.touchpad-gestures.fourLeft')],
      ['four.right', hostText('settings.touchpad-gestures.fourRight')],
    ] as const,
);
export type TouchpadInputId = (typeof touchpadInputTypes)[number][0];
export const touchpadGestureTypes = localizedMetadata(() => [
  ...touchpadInputTypes,
  ...(['three', 'four'] as const).flatMap((fingers) =>
    moveDirections.flatMap(([first, firstLabel]) =>
      moveDirections
        .filter(([second]) => first !== second)
        .map(
          ([second, secondLabel]) =>
            [
              `${fingers}.${first}-${second}`,
              hostText('settings.touchpad-gestures.sequence', {
                count: fingers === 'three' ? 3 : 4,
                first: firstLabel,
                second: secondLabel,
              }),
            ] as const,
        ),
    ),
  ),
]);
export type TouchpadGestureId = (typeof touchpadGestureTypes)[number][0];
export const firstTouchpadInput = (gesture: TouchpadGestureId) =>
  gesture.split('-')[0] as TouchpadInputId;
export function touchpadTriggerEnabled(
  settings: TouchpadGestureSettings,
  gesture: TouchpadGestureId,
) {
  return (
    settings.inputs[firstTouchpadInput(gesture)] &&
    (!gesture.includes('-') || settings.recognition.swipeTiming === 'release')
  );
}
export const touchpadTriggerEnablement = (settings: TouchpadGestureSettings) =>
  Object.fromEntries(
    touchpadGestureTypes.map(([id]) => [id, touchpadTriggerEnabled(settings, id)]),
  ) as Record<TouchpadGestureId, boolean>;
/** Windows has one tap action for both touching and pressing each finger group. */
export const touchpadWindowsId = (id: TouchpadInputId): TouchpadInputId =>
  id === 'three.click' ? 'three.tap' : id === 'four.click' ? 'four.tap' : id;
export const touchpadWindowsEnabled = (
  inputs: Record<TouchpadInputId, boolean>,
  id: TouchpadInputId,
) =>
  touchpadInputTypes.some(
    ([input]) => touchpadWindowsId(input) === touchpadWindowsId(id) && inputs[input],
  );
/** Connection controls follow Windows actions; tap and click retain separate trigger IDs. */
export const touchpadConnectionTypes = localizedMetadata(() =>
  touchpadInputTypes
    .filter(([id]) => !id.endsWith('.click'))
    .map(
      ([id, title]) =>
        [
          id,
          id.endsWith('.tap')
            ? hostText(`settings.touchpadRaw.${id.startsWith('three.') ? 'three' : 'four'}TapClick`)
            : title,
        ] as const,
    ),
);
export function setTouchpadConnection(
  inputs: Record<TouchpadInputId, boolean>,
  id: TouchpadInputId,
  enabled: boolean,
) {
  return Object.fromEntries(
    touchpadInputTypes.map(([input]) => [
      input,
      touchpadWindowsId(input) === touchpadWindowsId(id) ? enabled : inputs[input],
    ]),
  ) as Record<TouchpadInputId, boolean>;
}
export interface TouchpadRecognitionSettings {
  moveMm: number;
  preMoveMm: number;
  tapMs: number;
  swipeTiming: 'immediate' | 'release';
}
export const defaultTouchpadRecognition = (): TouchpadRecognitionSettings => ({
  moveMm: 5,
  preMoveMm: 5,
  tapMs: 300,
  swipeTiming: 'immediate',
});
export const defaultTouchpadInputs = () =>
  Object.fromEntries(touchpadInputTypes.map(([id]) => [id, false])) as Record<
    TouchpadInputId,
    boolean
  >;
export interface TouchpadGestureSettings extends GestureIndicatorSettings {
  /** Effective setting; persisted in this device's settings JSON only. */
  inputs: Record<TouchpadInputId, boolean>;
  recognition: TouchpadRecognitionSettings;
  executionMode: 'first' | 'all';
  inputEnabled?: Record<string, boolean>;
  inputExecutionModes: InputExecutionModes;
  excludedProcesses: string[];
  excludeRemoteDesktop: boolean;
  bindings: GestureBinding[];
}
export type TouchpadState =
  | 'unassigned'
  | 'off'
  | 'unconnected'
  | 'checking'
  | 'applying'
  | 'connected'
  | 'conflict'
  | 'unavailable'
  | 'error';
export interface TouchpadGestureStatus {
  gesture: TouchpadInputId;
  state: TouchpadState;
  message?: string;
  actual?: string;
}
export interface TouchpadSnapshot {
  statuses: TouchpadGestureStatus[];
  busy: boolean;
  operationId?: string;
  receiver?: { registered: boolean; devices: number; error?: string };
}
export const touchpadTitle = (gesture: string) =>
  touchpadGestureTypes.find(([id]) => id === gesture)?.[1] ?? gesture;
export function touchpadInputId(value: unknown): TouchpadInputId {
  if (!touchpadInputTypes.some(([id]) => id === value))
    throw Error(hostText('settings.touchpad-gestures.gesture'));
  return value as TouchpadInputId;
}
export function touchpadId(value: unknown): TouchpadGestureId {
  if (!touchpadGestureTypes.some(([id]) => id === value))
    throw Error(hostText('settings.touchpad-gestures.gesture'));
  return value as TouchpadGestureId;
}
export function defaultTouchpadGestures(): TouchpadGestureSettings {
  return {
    ...defaultGestureIndicator(),
    executionMode: 'all',
    inputEnabled: {},
    inputExecutionModes: {},
    excludedProcesses: [],
    excludeRemoteDesktop: true,
    bindings: [],
    inputs: defaultTouchpadInputs(),
    recognition: defaultTouchpadRecognition(),
  };
}
export function parseTouchpadGestures(raw: unknown): TouchpadGestureSettings {
  if (raw === undefined) return defaultTouchpadGestures();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw Error(hostText('settings.touchpad-gestures.settings'));
  const value = raw as TouchpadGestureSettings;
  const defaults = defaultTouchpadGestures();
  if (
    (value.excludeRemoteDesktop !== undefined && typeof value.excludeRemoteDesktop !== 'boolean') ||
    Object.keys(value).some(
      (key) =>
        !Object.keys(defaults).includes(key) &&
        !['browsers', 'requireChromiumWindowClass', 'connections', 'enabled'].includes(key),
    )
  )
    throw Error(hostText('settings.touchpad-gestures.fields'));
  // Legacy connection keys are read only for migration; they never enable Raw HID or reserve keys.
  const source = value.inputs ?? defaults.inputs;
  if (
    !source ||
    typeof source !== 'object' ||
    Array.isArray(source) ||
    Object.keys(source).some((key) => !touchpadInputTypes.some(([id]) => id === key))
  )
    throw Error(hostText('settings.touchpad-gestures.keys'));
  const inputs = Object.fromEntries(
    touchpadInputTypes.map(([id]) => {
      const enabled = source[id] ?? false;
      if (typeof enabled !== 'boolean') throw Error(hostText('settings.touchpad-gestures.fields'));
      return [id, enabled];
    }),
  ) as TouchpadGestureSettings['inputs'];
  // Older configurations can enable only one half. Preserve the Windows connection.
  for (const prefix of ['three', 'four'] as const) {
    const enabled = inputs[`${prefix}.tap`] || inputs[`${prefix}.click`];
    inputs[`${prefix}.tap`] = inputs[`${prefix}.click`] = enabled;
  }
  const recognition = value.recognition ?? defaults.recognition;
  if (
    !recognition ||
    typeof recognition !== 'object' ||
    Array.isArray(recognition) ||
    Object.keys(recognition).some((key) => !Object.hasOwn(defaults.recognition, key))
  )
    throw Error(hostText('settings.touchpad-gestures.fields'));
  const parsedRecognition = { ...defaults.recognition, ...recognition };
  if (
    (['moveMm', 'preMoveMm', 'tapMs'] as const).some(
      (key) =>
        typeof parsedRecognition[key] !== 'number' ||
        !Number.isFinite(parsedRecognition[key]) ||
        parsedRecognition[key] <= 0,
    )
  )
    throw Error(hostText('settings.touchpadRaw.positiveThreshold'));
  if (!['immediate', 'release'].includes(parsedRecognition.swipeTiming))
    throw Error(hostText('settings.touchpadRaw.invalidTiming'));
  const options = parseKeybindingOptions({
    executionMode: value.executionMode ?? 'all',
    excludedProcesses: value.excludedProcesses,
  });
  return {
    ...parseGestureIndicator(value),
    executionMode: options.executionMode,
    excludedProcesses: options.excludedProcesses,
    excludeRemoteDesktop: value.excludeRemoteDesktop ?? true,
    inputEnabled: parseInputSwitches(value.inputEnabled, touchpadId),
    inputExecutionModes: parseInputExecutionModes(value.inputExecutionModes, touchpadId),
    inputs,
    recognition: parsedRecognition,
    bindings: parseGestureBindings(value.bindings ?? [], touchpadId),
  };
}
export function planTouchpadCommands(
  settings: TouchpadGestureSettings,
  gesture: TouchpadGestureId,
  context: TriggerContext,
  commands: readonly CommandCatalogEntry[],
  environment: ConditionEnvironment = defaultConditionEnvironment(),
) {
  if (settings.inputEnabled?.[gesture] === false) return { commands: [], rowIds: [] };
  return planCommandBatch(
    inputRows(settings.bindings, [gesture], 'gesture').map((row) => ({
      ...row,
      when: commandCondition(row.when),
    })),
    context,
    commands,
    inputExecutionMode(settings.executionMode, settings.inputExecutionModes, gesture),
    { ...environment, excludedProcesses: effectiveGestureExclusions(settings) },
  );
}

/** Shared row editor helpers accept the same condition model as mouse gestures. */
export const touchpadAsGestureSettings = (value: TouchpadGestureSettings) => ({
  ...defaultGestures(),
  ...value,
});
