import type { ExecutionPrivilege } from './contracts';
import type { CorePluginDefinition, CorePluginState } from './core-plugins/catalog';
import type { CorePluginExtension } from './core-plugins/space-extensions';
import type { ManagementCenterPresentation } from './system-management';

export interface CorePluginManagementRequest {
  id: string;
  route: 'system-management';
  kind: 'core-plugins';
}

export type CorePluginManagementRow = CorePluginState &
  Pick<CorePluginDefinition, 'titleKey' | 'descriptionKey' | 'platforms' | 'disableMessageKey'> & {
    settingsPage?: string;
    searchExtensions?: Pick<CorePluginExtension, 'id' | 'nameKey'>[];
  };

export interface CorePluginManagementModel {
  id: string;
  kind: 'core-plugins';
  revision: number;
  management: ManagementCenterPresentation;
  settingsRevision: number;
  settingsError?: string;
  inputHostPrivilege?: ExecutionPrivilege;
  rows: CorePluginManagementRow[];
}

export type CorePluginManagementOperation =
  | { command: 'set-plugin'; pluginId: string; enabled: boolean; expectedRevision: number }
  | { command: 'open-settings'; pluginId: string; target?: 'connections' }
  | { command: 'open-space-extensions' }
  | { command: 'restart' }
  | { command: 'open-administrator-setting' };

export type CorePluginManagementAction = {
  id: string;
  type: 'core-plugins';
} & CorePluginManagementOperation;

export type CorePluginManagementResult = { ok: true } | { ok: false; error: string };
