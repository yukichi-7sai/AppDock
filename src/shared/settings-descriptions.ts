import { hostText, type HostTextKey } from './i18n';
import type { SettingsPageDefinition } from './settings-catalog';

const descriptions: Record<string, HostTextKey> = {
  'command-triggers': 'settings.commandTriggers.description',
  applets: 'settings.settingsPageLayout.applets',
  sound: 'settings.settingsPageLayout.sound',
  notifications: 'settings.settingsPageLayout.notifications',
  tts: 'settings.settingsPageLayout.tts',
  ribbon: 'settings.settingsPageLayout.ribbon',
  titlebar: 'settings.settingsPageLayout.titlebar',
  statusbar: 'settings.settingsPageLayout.statusbar',
  tray: 'settings.settingsPageLayout.tray',
  shortcuts: 'settings.settingsPageLayout.shortcuts',
  gestures: 'settings.settingsPageLayout.gestures',
  'touchpad-gestures': 'settings.settingsPageLayout.touchpad',
  'windows-desktop': 'settings.settingsPageLayout.windowsDesktop',
  'custom-commands': 'settings.settingsPageLayout.customCommands',
  ai: 'settings.settingsPageLayout.ai',
  'image-ai': 'imageAi.description',
  'mcp-tools': 'settings.settingsPageLayout.mcpTools',
  'mcp-server': 'settings.settingsPageLayout.mcpServer',
  'ai-tools': 'settings.aiTools.description',
  about: 'settings.settingsPageLayout.about',
  'extension-enablement': 'settings.extensionEnablement.description',
};
export function settingsDescriptionKey(
  page: Pick<SettingsPageDefinition, 'id' | 'kind' | 'collection'>,
): HostTextKey {
  if (page.kind !== 'host')
    return page.collection ? 'settings.collectionDescription' : 'settings.appletDescription';
  if (page.id === 'appearance' || page.id === 'general') return `pages.${page.id}.description`;
  return descriptions[page.id] ?? 'settings.defaultDescription';
}
export function hostDescriptionTexts(page: SettingsPageDefinition): string[] {
  return [hostText(settingsDescriptionKey(page))];
}
