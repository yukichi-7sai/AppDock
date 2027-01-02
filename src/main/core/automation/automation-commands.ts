import { desktopActionIds } from '../../../shared/core-plugins/windows-desktop';
import { isPlatformCommand, platformCommandIds } from '../../../shared/platform-commands';
import { hostText } from '../../../shared/i18n';
import type { ExtensionSnapshot } from '../../../shared/contracts';
import { hostCommandsForApplets } from '../../../shared/commands';
import { settingsPageCommands } from '../../../shared/settings-navigation';
import { updateCommands } from '../../../shared/update-commands';

export interface AutomationCommand {
  id: string;
  title: string;
  description?: string;
  category?: string;
  appletId: string | null;
  available: boolean;
  unavailableReason: string | null;
  completion: 'accepted' | 'handlerReturned' | 'settingsSaved' | 'lifecycleApplied';
  operation?: import('../../../shared/applet-management').AppletOperation;
  permission?:
    | 'customCommands.write'
    | 'settings.write'
    | 'applets.manage'
    | 'shortcuts.write'
    | 'touchpadGestures.write'
    | 'gestures.write'
    | 'ribbon.write'
    | 'tray.write';
  inputSchema?: Record<string, unknown>;
}
export interface AutomationApplet {
  id: string;
  name: string;
  version: string;
  state: string;
  enabled: boolean;
  description: string;
  runtime: string;
  errorSummary: string | null;
}
// Deliberate product policy: never infer permission from a suffix, alias, or title.
const hostIds = new Set([
  'appdock.noop',
  'appdock.open',
  'appdock.settings.open',
  'appdock.commands.search',
  'appdock.applets.open',
  'appdock.logs.open',
]);
const adapterCommands = new Set([...desktopActionIds.keys(), ...platformCommandIds]);
export function automationApplets(applets: ExtensionSnapshot[]): AutomationApplet[] {
  return applets.map((a) => ({
    id: a.id,
    name: a.displayName,
    version: a.version,
    state: a.state,
    enabled: a.enabled,
    description: (a.description ?? '').slice(0, 1000),
    runtime: a.runtime,
    // Raw startup errors can contain paths, URLs, and credentials.
    errorSummary:
      a.error || a.state === 'error'
        ? hostText('services.automationCommands.appletDisplayFailed')
        : null,
  }));
}
export function automationCommands(
  applets: ExtensionSnapshot[],
  available: (id: string) => boolean = () => true,
  inputAllowed = true,
): AutomationCommand[] {
  const pages = new Set(settingsPageCommands(applets).map((c) => c.id));
  const updates = new Set<string>(updateCommands.map((c) => c.id));
  return [
    ...hostCommandsForApplets(applets)
      .filter((c) => hostIds.has(c.id) || adapterCommands.has(c.id) || pages.has(c.id) || updates.has(c.id))
      .map((c): AutomationCommand => {
        let unavailableReason: string | null = null;
        if (!available(c.id)) unavailableReason = hostText('corePlugins.unavailable');
        else if (isPlatformCommand(c.id) && !inputAllowed)
          unavailableReason = hostText('services.index.inputPermission');
        return {
          id: c.id,
          title: c.title,
          ...('description' in c ? { description: c.description } : {}),
          ...('category' in c ? { category: c.category } : {}),
          appletId: null,
          available: unavailableReason === null,
          unavailableReason,
          completion: updates.has(c.id) || adapterCommands.has(c.id) ? 'handlerReturned' : 'accepted',
        };
      }),
    ...applets.flatMap((a) => {
      return a.commands
        .filter((c) => c.automation === true && !c.hidden && c.id.startsWith(a.id + '.'))
        .map((c) => {
          const available = a.enabled && a.state === 'running' && c.available;
          return {
            id: c.id,
            title: c.title,
            ...(c.description !== undefined ? { description: c.description } : {}),
            ...(c.category !== undefined ? { category: c.category } : {}),
            appletId: a.id,
            available,
            unavailableReason: available
              ? null
              : hostText('services.automationCommands.appletUnavailable'),
            completion: c.completion ?? ('handlerReturned' as const),
          };
        });
    }),
  ];
}
