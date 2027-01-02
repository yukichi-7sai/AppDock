import { hostText } from '../../../shared/i18n';
import type { Settings, SettingsSnapshot } from '../../../shared/contracts';
import {
  defaultTouchpadGestures,
  touchpadGestureTypes,
  touchpadId,
  touchpadInputTypes,
  firstTouchpadInput,
  setTouchpadConnection,
  type TouchpadInputId,
} from '../../../shared/touchpad-gestures';
import type { AutomationCommand } from '../../core/automation/automation-commands';
import type { SettingsStore } from '../../core/settings/settings';
import { SettingsCommands, SettingsCommandError } from '../../core/settings/settings-commands';

export const touchpadBridgeCommands: AutomationCommand[] = [
  'set-input-enabled',
  'reconnect',
  'restore',
  'clear',
].map((kind) => ({
  id: 'appdock.touchpadGestures.' + kind,
  title:
    kind === 'set-input-enabled'
      ? hostText('settings.touchpadRaw.inputCommandTitle')
      : kind === 'restore'
        ? hostText('settings.touchpadRaw.restoreCommandTitle')
        : kind === 'reconnect'
          ? hostText('services.touchpadCommands.reconnectTitle')
          : hostText('services.touchpadCommands.clearTitle'),
  description:
    kind === 'set-input-enabled'
      ? 'このPCの接続スイッチを変更します。ONでWindowsを「何もしない」にし、OFFで元の割り当てを復元します。同じ本数のタップとクリックは一緒に変更します。'
      : kind === 'reconnect'
        ? 'ONの入力について、Windowsの割り当てを「何もしない」に再設定します。'
        : kind === 'restore'
          ? 'OFFの入力について、元のWindows割り当ての復元を再試行します。外部で変更された値は上書きしません。'
          : '指定ジェスチャーのAppDock割り当てを全部削除します。Windowsは変更しません。',
  appletId: null,
  available: true,
  unavailableReason: null,
  permission: 'touchpadGestures.write',
  completion: 'settingsSaved',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      expectedRevision: { type: 'string' },
      dryRun: { type: 'boolean' },
      gesture: {
        type: 'string',
        enum: (kind === 'clear' ? touchpadGestureTypes : touchpadInputTypes).map(([id]) => id),
      },
      ...(kind === 'set-input-enabled' ? { enabled: { type: 'boolean' } } : {}),
    },
    required: ['expectedRevision', 'gesture', ...(kind === 'set-input-enabled' ? ['enabled'] : [])],
  },
}));
export async function executeTouchpadBridgeCommand(
  id: string,
  args: Record<string, unknown>,
  options: {
    settings: SettingsStore;
    settingsCommands: SettingsCommands;
    save(value: Settings, revision: number): SettingsSnapshot;
    touchpadBridge?: {
      available?(): boolean;
      snapshot(): unknown;
      connect(ids: TouchpadInputId[]): Promise<unknown>;
      restore(ids: TouchpadInputId[]): Promise<unknown>;
      afterLocalEdit(before: Settings): Promise<unknown>;
    };
  },
) {
  const kind = id.split('.').at(-1);
  const validKeys = [
    'expectedRevision',
    'dryRun',
    'gesture',
    ...(kind === 'set-input-enabled' ? ['enabled'] : []),
  ];
  if (
    !['set-input-enabled', 'reconnect', 'restore', 'clear'].includes(kind ?? '') ||
    Object.keys(args).some((key) => !validKeys.includes(key)) ||
    typeof args.expectedRevision !== 'string' ||
    (args.dryRun !== undefined && typeof args.dryRun !== 'boolean') ||
    (kind === 'set-input-enabled' && typeof args.enabled !== 'boolean')
  )
    throw new SettingsCommandError(
      'INVALID_ARGUMENT',
      hostText('services.touchpadCommands.invalidArguments'),
    );
  options.settingsCommands.checkRevision(args.expectedRevision);
  const before = structuredClone(options.settings.value);
  if (
    kind !== 'clear' &&
    (!options.touchpadBridge || options.touchpadBridge.available?.() === false)
  )
    throw new SettingsCommandError('NOT_READY', hostText('services.touchpadCommands.notReady'));
  const current = before.touchpadGestures ?? defaultTouchpadGestures();
  const gesture = touchpadId(args.gesture);
  const input = firstTouchpadInput(gesture);
  if (kind !== 'clear' && gesture !== input)
    throw new SettingsCommandError(
      'INVALID_ARGUMENT',
      hostText('settings.touchpad-gestures.gesture'),
    );
  const next =
    kind === 'set-input-enabled'
      ? {
          ...current,
          inputs: setTouchpadConnection(current.inputs, input, args.enabled as boolean),
        }
      : kind === 'clear'
        ? { ...current, bindings: current.bindings.filter((row) => row.gesture !== gesture) }
        : current;
  if (
    (kind === 'reconnect' && !current.inputs[input]) ||
    (kind === 'restore' && current.inputs[input])
  )
    throw new SettingsCommandError(
      'INVALID_ARGUMENT',
      hostText(
        kind === 'restore'
          ? 'settings.touchpadRaw.switchOffRequired'
          : 'settings.touchpadRaw.switchRequired',
      ),
    );
  const changed = JSON.stringify(current) !== JSON.stringify(next);
  if (args.dryRun !== true) {
    if (changed) options.save({ ...before, touchpadGestures: next }, options.settings.revision);
    if (kind !== 'clear' && options.touchpadBridge) {
      if (kind === 'reconnect') await options.touchpadBridge.connect([input]);
      else if (kind === 'restore') await options.touchpadBridge.restore([input]);
      else await options.touchpadBridge.afterLocalEdit(before);
    }
  }
  return {
    dryRun: args.dryRun === true,
    changed,
    completion: args.dryRun ? 'validated' : 'settingsSaved',
    effectVerified: false,
    revision: options.settingsCommands.revision(),
    state: options.touchpadBridge?.snapshot(),
    message: hostText('services.touchpadCommands.resultEffect'),
  };
}
