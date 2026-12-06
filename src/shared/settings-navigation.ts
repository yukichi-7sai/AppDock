import { localizedMetadata } from './translation-metadata';
import { hostText } from './i18n';
import { hostOperationCategory } from './command-category';
import type { ExtensionSnapshot } from './contracts';

export const aiToolClients = ['codex', 'antigravity'] as const;
export type AiToolClient = (typeof aiToolClients)[number];
export const aiToolNames = { codex: 'Codex', antigravity: 'Antigravity' } as const;
export function aiToolForItem(itemId?: string): AiToolClient {
  return itemId === 'ai-tools/antigravity' || itemId?.startsWith('ai-tools/antigravity.')
    ? 'antigravity' : 'codex';
}
export function aiToolForCommand(id: string) {
  return aiToolClients.find((client) => id === `appdock.settings.${client}.open`);
}

/** The settings index and its commands share these stable page IDs and labels. */
export const hostSettingsPages = localizedMetadata(
  () =>
    [
      ['appearance', hostText('pages.appearance.title')],
      ['general', hostText('pages.general.title')],
      ['sound', hostText('sound.title')],
      ['notifications', hostText('settings.settings-navigation.notifications')],
      ['ribbon', hostText('settings.settings-navigation.ribbon')],
      ['titlebar', hostText('settings.settings-navigation.titlebar')],
      ['statusbar', hostText('settings.settings-navigation.statusbar')],
      ['tray', hostText('settings.settings-navigation.tray')],
      ['command-triggers', hostText('settings.commandTriggers.title')],
      ['shortcuts', hostText('settings.settings-navigation.shortcuts')],
      ['gestures', hostText('settings.settings-navigation.gestures')],
      ['touchpad-gestures', hostText('settings.settings-navigation.touchpad')],
      ['windows-desktop', hostText('corePlugins.windowsDesktop')],
      ['custom-commands', hostText('settings.settings-navigation.customCommands')],
      ['ai', hostText('pages.ai.title')],
      ['image-ai', hostText('imageAi.title')],
      ['tts', hostText('pages.tts.title')],
      ['ai-tools', hostText('settings.aiTools.title')],
      ['mcp-server', hostText('settings.mcpServerSettings.title')],
      ['mcp-tools', hostText('settings.mcpToolModules.title')],
      ['extension-enablement', hostText('settings.extensionEnablement.title')],
      ['about', hostText('settings.settings-navigation.about')],
      ['applets', hostText('settings.settings-navigation.applets')],
    ] as const,
);

export const appletSettingsPageId = (id: string) => `applet:${id}`;
const appletCommandPrefix = 'appdock.settings.applet.';
export const appletSettingsCommandId = (id: string) => `${appletCommandPrefix}${id}.open`;
function pageCommand(pageId: string, title: string, id: string) {
  return {
    id,
    title: hostText('settings.settings-navigation.openCommand', { title: title }),
    description: hostText('settings.settings-navigation.openDescription', { title: title }),
    pageId,
    category: hostOperationCategory('settings'),
    extension: 'AppDock',
    available: true,
  };
}
export const hostSettingsPageCommands = localizedMetadata(() => [
  ...hostSettingsPages.map(([pageId, title]) =>
    pageCommand(
      pageId,
      title,
      pageId === 'ribbon'
        ? 'appdock.ribbon.settings.open'
        : pageId === 'about'
          ? 'appdock.updates.open'
          : `appdock.settings.${pageId}.open`,
    ),
  ),
  ...aiToolClients.map((client) =>
    pageCommand('ai-tools', hostText(`settings.settings-navigation.${client}`), `appdock.settings.${client}.open`),
  ),
]);
/** Opening settings belongs to the host and never starts or enables the Applet. */
export function appletSettingsPageCommands(
  applets: Pick<ExtensionSnapshot, 'id' | 'displayName'>[],
) {
  return applets.map((a) =>
    pageCommand(appletSettingsPageId(a.id), a.displayName, appletSettingsCommandId(a.id)),
  );
}
export function settingsPageCommands(
  applets: Pick<ExtensionSnapshot, 'id' | 'displayName'>[] = [],
) {
  return [...hostSettingsPageCommands, ...appletSettingsPageCommands(applets)];
}

export function settingsPageForCommand(
  id: string,
  applets: () => readonly Pick<ExtensionSnapshot, 'id'>[],
): string | undefined {
  if (!id.startsWith(appletCommandPrefix))
    return hostSettingsPageCommands.find((command) => command.id === id)?.pageId;
  const applet = applets().find((item) => appletSettingsCommandId(item.id) === id);
  return applet && appletSettingsPageId(applet.id);
}
