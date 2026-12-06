import { localizedMetadata } from '../../shared/translation-metadata';
import { hostText, type HostTranslator } from '../../shared/i18n';
import type { ExtensionSnapshot } from '../../shared/contracts';
import { platformRestriction } from '../../shared/platform-support';

export const appletStates = localizedMetadata(() => ({
  running: hostText('settings.appletManagementSettings.running'),
  stopped: hostText('settings.appletManagementSettings.stopped'),
  waiting: hostText('settings.appletManagementSettings.waiting'),
  starting: hostText('settings.appletManagementSettings.starting'),
  stopping: hostText('settings.appletManagementSettings.stopping'),
  error: hostText('settings.appletManagementSettings.error'),
  blocked: hostText('settings.appletInformation.blockedState'),
  unsupported: hostText('corePlugins.unsupported'),
}));
export function appletStateLabel(applet: Pick<ExtensionSnapshot, 'state' | 'platforms'>, t: HostTranslator) {
  return applet.state === 'unsupported' ? platformRestriction(applet.platforms, t) : appletStates[applet.state];
}
export const startupPhaseLabels = {
  prepare: 'settings.appletManagementSettings.startupPrepare',
  process: 'settings.appletManagementSettings.startupProcess',
  activate: 'settings.appletManagementSettings.startupActivate',
  validate: 'settings.appletManagementSettings.startupValidate',
} as const;
export function formatAppletStartupDuration(ms: number, t: HostTranslator, precise = false) {
  return t(
    ms < 1000
      ? 'settings.appletManagementSettings.startupMilliseconds'
      : 'settings.appletManagementSettings.startupSeconds',
    { duration: ms < 1000 ? (precise ? ms.toFixed(1) : Math.round(ms)) : (ms / 1000).toFixed(2) },
  );
}
