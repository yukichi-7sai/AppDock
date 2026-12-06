import { hostText } from '../i18n';
import { localizedMetadata } from '../translation-metadata';
import type { CustomCommandType } from '../custom-commands';

const categories = {
  'rdp-minimize': 'remoteDesktop',
  'rdp-restore': 'remoteDesktop',
  'rdp-toggle': 'remoteDesktop',
  'open-folder': 'apps',
  'display-off': 'display',
  'cancel-display-off': 'display',
  'toggle-auto-lock': 'security',
  left: 'windows',
  right: 'windows',
  'full-height': 'windows',
  center: 'windows',
  minimize: 'windows',
  maximize: 'windows',
  restore: 'windows',
  'toggle-maximize': 'windows',
  close: 'windows',
  'lock-windows': 'security',
  'launch-terminal': 'apps',
  'shutdown-windows': 'power',
  'restart-windows': 'power',
  'sign-out-windows': 'power',
  'show-shutdown-dialog': 'power',
} as const;

export type DesktopAction = keyof typeof categories;
export const desktopActionIds = new Map(
  (Object.keys(categories) as DesktopAction[]).map(
    (action) => [`appdock.windows-desktop.${action}`, action] as [string, DesktopAction],
  ),
);
export const windowsDesktopCommands = localizedMetadata(() =>
  [...desktopActionIds].map(([id, action]) => ({
    id,
    title: hostText(`windowsDesktop.commands.${action}.title`),
    description: hostText(`windowsDesktop.commands.${action}.description`),
    category: hostText(`windowsDesktop.commands.category.${categories[action]}`),
    extension: hostText('corePlugins.windowsDesktop'),
    available: true,
  })),
);
const processActions = ['minimize', 'restore', 'toggle'] as const;
export const processWindowType = localizedMetadata<CustomCommandType>(() => ({
  id: 'appdock.windows-desktop.process-window',
  title: hostText('windowsDesktop.custom.processWindow.title'),
  description: hostText('windowsDesktop.custom.processWindow.description'),
  configVersion: 1,
  automation: true,
  configSchema: {
    type: 'object',
    properties: {
      processName: { type: 'string', minLength: 1 },
      action: { enum: [...processActions], type: 'string' },
    },
    required: ['processName', 'action'],
    additionalProperties: false,
  },
  fields: [
    {
      key: 'processName',
      type: 'string',
      title: hostText('windowsDesktop.custom.processWindow.processName'),
    },
    {
      key: 'action',
      type: 'select',
      title: hostText('windowsDesktop.custom.processWindow.action'),
      default: 'toggle',
      options: processActions.map((value) => ({
        value,
        label: hostText(`windowsDesktop.custom.processWindow.action.${value}`),
      })),
    },
  ],
}));
export function processWindowProblem(config: Record<string, unknown>): string | null {
  const name =
    typeof config.processName === 'string' ? config.processName.trim().replace(/\.exe$/i, '') : '';
  if (!name.trim() || name === '.' || name === '..' || /[\\/:*?"<>|\x00-\x1f\x7f]/.test(name))
    return hostText('native.windowsDesktop.invalidProcessName');
  if (!processActions.some((action) => action === config.action))
    return hostText('native.windowsDesktop.invalidProcessAction');
  return null;
}
