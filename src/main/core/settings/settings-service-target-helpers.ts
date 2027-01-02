import type { ExtensionSnapshot, SettingDefinition, Settings } from '../../../shared/contracts';
import { hostText } from '../../../shared/i18n';
import type { NotificationTypeEntry } from '../../../shared/notification-types';
import type { SettingsUiBinding } from '../../../shared/settings-mcp-access';
import type { AiSettingsController } from '../../core-plugins/generation-ai/ai-settings';
import type { AppletManagement } from '../extensions/applet-management';
import type { ImageAiSettingsController } from '../../core-plugins/generation-ai/image-ai-settings';
import { SettingsConflictError, type SettingsScope, type SettingsStore } from './settings';
import { SettingsTargetError, type SettingsFieldTarget } from './settings-target-types';
import type { TtsSecrets } from '../security/tts-secrets';
import type { WindowsLaunch } from '../../platform/windows/launch';

export type RecordValue = Record<string, unknown>;

export interface Field extends SettingDefinition {
  schema?: RecordValue;
  writable?: boolean;
  resettable?: boolean;
  inherit?: boolean;
  resetWhenDefault?: boolean;
}

export interface Target {
  ui?: SettingsUiBinding;
  id: string;
  title: string;
  category: string;
  ownerId?: string;
  fields: Field[];
  values(settings: Settings): RecordValue;
  overrides(raw: RecordValue): RecordValue;
  stored?(): RecordValue;
  rewriteScope?: SettingsScope | (() => SettingsScope);
  replace(settings: Settings, changes: RecordValue, reset: string[]): Settings;
  guard?(next: Settings): void;
  normalize?(changes: RecordValue): RecordValue;
  context?: unknown;
  guardRevision?(): string;
  applies?(key: string): string;
  hasDependentChanges?(before: Settings, after: Settings, key: string): boolean;
}

export interface ServiceTargetOptions {
  settings: SettingsStore;
  revision(): string;
  checkRevision(revision: string): void;
  validate(value: Settings): Settings;
  save(value: Settings, revision: number, rewrite: SettingsScope[]): unknown;
  ai: AiSettingsController;
  imageAi?: ImageAiSettingsController;
  tts: TtsSecrets;
  notifications(): NotificationTypeEntry[];
  applets?(): ExtensionSnapshot[];
  appletManagement?: AppletManagement;
  launch?: WindowsLaunch;
  assertWritable?(): void;
}

export type FieldTargetFactory = (spec: Target) => SettingsFieldTarget;

export const fail = (code = 'INVALID_ARGUMENT'): never => {
  throw new SettingsTargetError(
    code,
    hostText(
      code === 'LOCAL_ACTION_REQUIRED'
        ? 'services.settingsTargets.localAction'
        : 'services.settingsTargets.invalid',
    ),
  );
};

export const object = (value: unknown): RecordValue =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as RecordValue) : {};

export const at = (value: unknown, path: string[]) =>
  path.reduce<unknown>((node, key) => object(node)[key], value);

export function assign(value: RecordValue, path: string[], next: unknown) {
  let node = value;
  for (const key of path.slice(0, -1)) {
    node[key] = { ...object(node[key]) };
    node = object(node[key]);
  }
  const key = path[path.length - 1];
  if (next === undefined) delete node[key];
  else node[key] = structuredClone(next);
}

export const options = (values: string[]) => values.map((value) => ({ value, label: value }));

export const project = (value: unknown, fields: Field[], prefix: string[] = []) =>
  Object.fromEntries(
    fields.flatMap((field) => {
      const saved = at(value, [...prefix, ...field.key.split('.')]);
      return saved === undefined ? [] : [[field.key, saved]];
    }),
  );

export function updateRecord(
  value: RecordValue,
  changes: RecordValue,
  reset: string[],
  fields: Field[],
) {
  for (const [key, next] of Object.entries(changes))
    assign(value, fields.find((field) => field.key === key)!.key.split('.'), next);
  for (const key of reset)
    assign(value, fields.find((field) => field.key === key)!.key.split('.'), undefined);
}

export function rethrowSettingsSaveError(error: unknown): never {
  if (error instanceof SettingsTargetError) throw error;
  if (error instanceof SettingsConflictError)
    throw new SettingsTargetError(
      'REVISION_CONFLICT',
      hostText('services.settingsCommands.refreshChanges'),
    );
  throw new SettingsTargetError('SAVE_FAILED', hostText('services.settingsCommands.saveFailed'));
}
