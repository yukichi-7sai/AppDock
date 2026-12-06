import { hostText } from './i18n';
import { hostOperationCategory } from './command-category';
import type { ExtensionSnapshot } from './contracts';
import { orderApplets } from './applet-order';
import { platformRestriction } from './platform-support';

/** Package rows exclude generated pages; the WebApplet provider remains a normal package. */
export function managedApplets(applets: ExtensionSnapshot[], order: string[] = []) {
  return orderApplets(
    applets.filter((a) => a.sourceKind !== 'builtin' && !a.collection),
    order,
  );
}

export function reorderManagedApplets(
  applets: ExtensionSnapshot[],
  saved: string[],
  ordered: unknown,
  original: unknown,
) {
  const ids = new Set(managedApplets(applets).map((a) => a.id));
  const sequence = [...saved, ...applets.map((a) => a.id).filter((id) => !saved.includes(id))];
  const current = sequence.filter((id) => ids.has(id));
  if (
    !Array.isArray(ordered) ||
    !Array.isArray(original) ||
    JSON.stringify(current) !== JSON.stringify(original) ||
    ordered.length !== current.length ||
    new Set(ordered).size !== current.length ||
    ordered.some((id) => !ids.has(id))
  )
    throw Error(hostText('services.sharedAppletManagement.orderChanged'));
  let index = 0;
  return sequence.map((id) => (ids.has(id) ? (ordered[index++] as string) : id));
}

export type AppletOperation = 'enable' | 'disable' | 'restart';
export const appletManagementId = (id: string, operation: AppletOperation) =>
  `appdock.applets.${id}.${operation}`;

/** Host-owned commands; Applets cannot grant themselves lifecycle privileges. */
export function appletManagementOperations(
  applet: Pick<ExtensionSnapshot, 'id' | 'sourceKind' | 'state' | 'enabled'>,
) {
  return (['enable', 'disable', 'restart'] as const)
    .filter((operation) => applet.sourceKind !== 'builtin' || operation === 'restart')
    .map((operation) => ({
      id: appletManagementId(applet.id, operation),
      operation,
      extensionId: null,
      available:
        !['unsupported', 'starting', 'stopping'].includes(applet.state) &&
        (applet.state !== 'blocked' || operation === 'disable') &&
        (operation !== 'restart' || applet.enabled),
    }));
}

export function appletManagementCommands(applets: ExtensionSnapshot[]) {
  const category = hostOperationCategory('applets');
  return applets.flatMap((applet) =>
    appletManagementOperations(applet).map((command) => ({
      ...command,
      unavailableReason: applet.state === 'unsupported'
        ? platformRestriction(applet.platforms)
        : applet.state === 'blocked' && command.operation !== 'disable'
          ? hostText('settings.appletInformation.dependenciesBlocked') : undefined,
      category,
      title: hostText(`services.sharedAppletManagement.${command.operation}`, {
        name: applet.displayName,
      }),
      description: hostText(`commands.applet.${command.operation}Description`, {
        name: applet.displayName,
      }),
      extension: 'AppDock',
      appletId: applet.id,
    })),
  );
}
