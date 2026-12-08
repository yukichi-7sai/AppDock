import { legacyWindowSettings, startupWindowDisplays, windowCloseActions } from './window-behavior';
import { localizedMetadata } from './translation-metadata';
import type { HostSettings, SettingDefinition } from './contracts';
import { hostText } from './i18n';
import { standardThemeIds, type WorkspaceThemeRegion } from './theme';
import { graphicsBackends } from './graphics';
import { compactRibbonWidth, defaultRibbonExpandedWidth, ribbonButtonSpacings } from './ribbon';
import { notificationBannerPositions } from './notifications';
import { defaultHostLanguage, hostLanguages, hostLanguageName } from './host-language';
import { defaultZoomFactor, minimumZoomFactor, maximumZoomFactor } from './display-zoom';
import type { DisplayFontKey } from './display-fonts';
import { builtinStartPageOptions } from './navigation';
import {
  defaultFileWatchAssistanceOptions,
  minimumFileWatchAssistanceIntervalSeconds,
} from './file-watch-assistance';
import {
  accentChoices,
  allAccentPalettes,
  defaultAccentColor,
  defaultCustomAccent,
} from './appearance';

// These fields belong to services with their own validation and application lifecycle.
export const specializedHostDefaults = {
  startAtLogon: false,
  runAsAdministrator: false,
  trayClickCommand: 'appdock.open',
} satisfies Partial<HostSettings>;
type OrdinaryHostKey = Exclude<keyof HostSettings, keyof typeof specializedHostDefaults>;
export type HostSettingDefinition = SettingDefinition & {
  key: OrdinaryHostKey;
  pageId:
    | 'appearance'
    | 'general'
    | 'windows-desktop'
    | 'sound'
    | 'about'
    | 'titlebar'
    | 'statusbar'
    | 'notifications'
    | 'ribbon';
  catalogKey?: string;
  applies?: string;
};
type HostField = Omit<HostSettingDefinition, 'key'>;
const switches = ['on', 'off', 'toggle'] as const;
function workspaceThemeSetting(region: WorkspaceThemeRegion): HostField {
  return {
    pageId: 'appearance',
    title: hostText(`appearance.theme.${region}`),
    type: 'select',
    default: '',
    automation: true,
    options: [
      { value: '', label: hostText('appearance.theme.inherit') },
      { value: 'dark', label: hostText('appearance.theme.dark') },
      { value: 'light', label: hostText('appearance.theme.light') },
    ],
  };
}
function displayFontSetting(key: DisplayFontKey): HostField {
  return {
    pageId: 'appearance',
    title: hostText(`appearance.fonts.${key}.label`),
    description: hostText(`appearance.fonts.${key}.description`),
    type: 'string',
    default: '',
    automation: true,
  };
}
const definitions = localizedMetadata(
  () =>
    ({
      desktopDisplayOffSeconds: {
        pageId: 'windows-desktop', type: 'number', default: 5, minimum: 1, maximum: 3600, step: 1,
        title: hostText('windowsDesktop.settings.displayOffSeconds.title'),
        description: hostText('windowsDesktop.settings.displayOffSeconds.description'),
        automation: false,
      },
      desktopAutoLockEnabled: {
        pageId: 'windows-desktop', type: 'boolean', default: false,
        title: hostText('windowsDesktop.settings.autoLockEnabled.title'),
        description: hostText('windowsDesktop.settings.autoLockEnabled.description'),
        automation: false,
      },
      desktopAutoLockMinutes: {
        pageId: 'windows-desktop', type: 'number', default: 360, minimum: 1, maximum: 1440, step: 1,
        title: hostText('windowsDesktop.settings.autoLockMinutes.title'),
        description: hostText('windowsDesktop.settings.autoLockMinutes.description'),
        automation: false,
      },
      logFileRetentionCount: {
        pageId: 'general',
        title: hostText('logs.retention.label'),
        description: hostText('logs.retention.description'),
        type: 'number',
        default: 30,
        minimum: 0,
        maximum: Number.MAX_SAFE_INTEGER,
        step: 1,
        automation: true,
      },
      debugLogging: {
        pageId: 'about',
        title: hostText('logs.debugLogging.label'),
        description: hostText('logs.debugLogging.description'),
        type: 'boolean',
        default: false,
        automation: true,
        generateCommands: [...switches],
      },
      auditLogMasking: {
        pageId: 'about',
        title: hostText('logs.auditMasking.label'),
        description: hostText('logs.auditMasking.description'),
        type: 'boolean',
        default: true,
        automation: false,
      },
      recordSpeechText: {
        pageId: 'sound',
        title: hostText('sound.audit.recordText'),
        description: hostText('sound.audit.recordTextDescription'),
        type: 'boolean',
        default: false,
        automation: false,
      },
      httpErrorLogMasking: {
        pageId: 'about',
        title: hostText('logs.httpErrorMasking.label'),
        description: hostText('logs.httpErrorMasking.description'),
        type: 'boolean',
        default: true,
        automation: false,
      },
      ribbonDisplayMode: {
        pageId: 'ribbon',
        title: hostText('settings.ribbonSettings.manualSize'),
        description: hostText('settings.ribbonSettings.manualSizeDescription'),
        type: 'select',
        default: 'expanded',
        options: [
          { value: 'compact', label: hostText('settings.ribbonSettings.manualSizeSmall') },
          { value: 'expanded', label: hostText('settings.ribbonSettings.manualSizeLarge') },
        ],
        automation: true,
      },
      ribbonExpandOnHover: {
        pageId: 'ribbon',
        title: hostText('settings.ribbonSettings.expandOnHover'),
        description: hostText('settings.ribbonSettings.expandOnHoverDescription'),
        type: 'boolean',
        default: false,
        automation: true,
        generateCommands: [...switches],
      },
      ribbonExpandedWidth: {
        pageId: 'ribbon',
        title: hostText('settings.ribbonSettings.expandedWidth'),
        description: hostText('settings.ribbonSettings.expandedWidthDescription'),
        type: 'number',
        default: defaultRibbonExpandedWidth,
        minimum: compactRibbonWidth,
        maximum: Number.MAX_SAFE_INTEGER,
        step: 1,
        automation: true,
      },
      ribbonHoverCollapseDelayMs: {
        pageId: 'ribbon',
        title: hostText('settings.ribbonSettings.collapseDelay'),
        description: hostText('settings.ribbonSettings.collapseDelayDescription'),
        type: 'number',
        default: 200,
        minimum: 0,
        maximum: Number.MAX_SAFE_INTEGER,
        step: 1,
        automation: true,
      },
      ribbonButtonSpacing: {
        pageId: 'ribbon',
        title: hostText('settings.ribbonSettings.buttonSpacing'),
        description: hostText('settings.ribbonSettings.buttonSpacingDescription'),
        type: 'select',
        default: 'standard',
        options: ribbonButtonSpacings.map((value) => ({
          value,
          label: hostText(`settings.ribbonSettings.buttonSpacing.${value}`),
        })),
        automation: true,
      },
      language: {
        pageId: 'appearance',
        title: hostText('language.label'),
        description: hostText('language.description'),
        type: 'select',
        default: defaultHostLanguage,
        automation: true,
        options: hostLanguages.map((value) => ({ value, label: hostLanguageName(value) })),
      },
      zoomFactor: {
        pageId: 'appearance',
        title: hostText('appearance.zoom.label'),
        description: hostText('appearance.zoom.description'),
        type: 'number',
        default: defaultZoomFactor,
        minimum: minimumZoomFactor,
        maximum: maximumZoomFactor,
        automation: true,
      },
      uiFontFamily: displayFontSetting('uiFontFamily'),
      monospaceFontFamily: displayFontSetting('monospaceFontFamily'),
      accentColor: {
        pageId: 'appearance',
        title: hostText('appearance.accent.label'),
        description: hostText('appearance.accent.description'),
        type: 'select',
        default: defaultAccentColor,
        automation: true,
        options: [...allAccentPalettes, accentChoices[accentChoices.length - 1]].map(
          ({ id, title }) => ({
            value: id,
            label: title,
          }),
        ),
      },
      customAccentDark: {
        pageId: 'appearance',
        catalogKey: 'accentColor',
        title: hostText('appearance.accent.dark'),
        type: 'string',
        default: defaultCustomAccent.dark,
        automation: true,
      },
      customAccentLight: {
        pageId: 'appearance',
        catalogKey: 'accentColor',
        title: hostText('appearance.accent.light'),
        type: 'string',
        default: defaultCustomAccent.light,
        automation: true,
      },
      theme: {
        pageId: 'appearance',
        title: hostText('appearance.theme.label'),
        description: hostText('appearance.theme.description'),
        type: 'select',
        default: 'system',
        automation: true,
        options: standardThemeIds.map((value) => ({
          value,
          label: hostText(`appearance.theme.${value}`),
        })),
      },
      ribbonTheme: workspaceThemeSetting('ribbon'),
      titlebarTheme: workspaceThemeSetting('titlebar'),
      statusbarTheme: workspaceThemeSetting('statusbar'),
      showHints: {
        pageId: 'appearance',
        title: hostText('appearance.hints.label'),
        description: hostText('appearance.hints.description'),
        type: 'boolean',
        default: true,
        automation: true,
        generateCommands: [...switches],
      },
      overlayBackground: {
        pageId: 'appearance',
        title: hostText('appearance.overlayBackground.label'),
        description: hostText('appearance.overlayBackground.description'),
        type: 'select',
        default: 'transparent',
        automation: true,
        options: (['transparent', 'translucent', 'blur'] as const).map((value) => ({
          value,
          label: hostText(`appearance.overlayBackground.${value}`),
        })),
      },
      overlayShadow: {
        pageId: 'appearance',
        title: hostText('appearance.overlayShadow.label'),
        description: hostText('appearance.overlayShadow.description'),
        type: 'boolean',
        default: true,
        automation: true,
        generateCommands: [...switches],
      },
      speechPlaybackEnabled: {
        pageId: 'sound',
        title: hostText('sound.speech.enabled'),
        description: hostText('sound.speech.enabledHint'),
        type: 'boolean',
        default: true,
        automation: true,
        generateCommands: [...switches],
      },
      speechPlaybackVolume: {
        pageId: 'sound',
        title: hostText('sound.speech.volume'),
        description: hostText('sound.speech.volumeHint'),
        type: 'number',
        default: 100,
        automation: true,
        minimum: 0,
        maximum: 100,
        step: 1,
        integer: true,
      },
      notificationSoundEnabled: {
        pageId: 'sound',
        title: hostText('sound.notification.enabled'),
        description: hostText('sound.notification.enabledHint'),
        type: 'boolean',
        default: true,
        automation: true,
        generateCommands: [...switches],
      },
      notificationSoundVolume: {
        pageId: 'sound',
        title: hostText('sound.notification.volume'),
        description: hostText('sound.notification.volumeHint'),
        type: 'number',
        default: 100,
        automation: true,
        minimum: 0,
        maximum: 100,
        step: 1,
        integer: true,
      },
      notificationSoundMode: {
        pageId: 'sound',
        title: hostText('sound.notification.mode'),
        description: hostText('sound.notification.modeHint'),
        type: 'select',
        default: 'queued',
        automation: true,
        options: (['queued', 'overlay'] as const).map((value) => ({
          value,
          label: hostText(`sound.notification.${value}`),
        })),
      },
      notificationBannerPosition: {
        pageId: 'notifications',
        title: hostText('settings.notificationSettings.bannerPosition'),
        description: hostText('settings.notificationSettings.bannerPositionHint'),
        type: 'select',
        default: 'top-center',
        automation: true,
        options: notificationBannerPositions.map((value) => ({
          value,
          label: hostText(`settings.notificationSettings.position.${value}`),
        })),
      },
      notificationBannerShadow: {
        pageId: 'notifications',
        title: hostText('settings.notificationSettings.bannerShadow'),
        description: hostText('settings.notificationSettings.bannerShadowHint'),
        type: 'boolean',
        default: true,
        automation: true,
        generateCommands: [...switches],
      },
      notificationDesktopShadow: {
        pageId: 'notifications',
        title: hostText('settings.notificationSettings.desktopShadow'),
        description: hostText('settings.notificationSettings.desktopShadowHint'),
        type: 'boolean',
        default: true,
        automation: true,
        generateCommands: [...switches],
      },
      titlebarShowName: {
        pageId: 'titlebar',
        title: hostText('titlebar.showName'),
        description: hostText('titlebar.showNameHint'),
        type: 'boolean',
        default: true,
        automation: true,
        generateCommands: [...switches],
      },
      titlebarShowMark: {
        pageId: 'titlebar',
        title: hostText('titlebar.showMark'),
        description: hostText('titlebar.showMarkHint'),
        type: 'boolean',
        default: true,
        automation: true,
        generateCommands: [...switches],
      },
      showStatusBar: {
        pageId: 'statusbar',
        title: hostText('statusbar.visible.label'),
        description: hostText('statusbar.visible.description'),
        type: 'boolean',
        default: true,
        automation: true,
        generateCommands: [...switches],
      },
      cacheEnabled: {
        pageId: 'general',
        title: hostText('cache.enabled'),
        description: hostText('cache.enabledHint'),
        type: 'boolean',
        default: true,
        automation: true,
        generateCommands: [...switches],
      },
      cacheRetentionDays: {
        pageId: 'general',
        title: hostText('cache.retention'),
        description: hostText('cache.retentionHint'),
        type: 'number',
        default: 0,
        integer: true,
        minimum: 0,
        automation: true,
      },
      windowCloseAction: {
        pageId: 'general',
        title: hostText('general.windowCloseAction.label'),
        description: hostText('general.windowCloseAction.description'),
        type: 'select',
        default: 'tray',
        options: windowCloseActions.map((value) => ({
          value,
          label: hostText(`general.windowCloseAction.${value}`),
        })),
        automation: true,
        applies: 'nextClose',
      },
      startupWindowDisplay: {
        pageId: 'general',
        title: hostText('general.startupWindowDisplay.label'),
        description: hostText('general.startupWindowDisplay.description'),
        type: 'select',
        default: 'show',
        options: startupWindowDisplays.map((value) => ({
          value,
          label: hostText(`general.startupWindowDisplay.${value}`),
        })),
        automation: true,
        applies: 'nextStart',
      },
      startPage: {
        pageId: 'general',
        title: hostText('general.startPage.label'),
        description: hostText('general.startPage.description'),
        type: 'select',
        dynamic: true,
        default: 'about',
        automation: true,
        options: builtinStartPageOptions(),
        applies: 'nextStart',
      },
      hardwareAcceleration: {
        pageId: 'about',
        title: hostText('general.hardwareAcceleration.label'),
        description: hostText('general.hardwareAcceleration.description'),
        type: 'boolean',
        default: true,
        applies: 'nextStart',
        generateCommands: [...switches],
      },
      graphicsBackend: {
        pageId: 'about',
        title: hostText('graphics.backend.label'),
        description: hostText('graphics.backend.description'),
        type: 'select',
        default: 'auto',
        options: graphicsBackends.map((value) => ({
          value,
          label: hostText(`graphics.backend.${value}`),
        })),
        applies: 'nextStart',
      },
      fileWatchAssistanceEnabled: {
        pageId: 'about',
        title: hostText('general.fileWatch.enabled'),
        description: hostText('general.fileWatch.description'),
        type: 'boolean',
        default: defaultFileWatchAssistanceOptions.enabled,
        automation: true,
        generateCommands: [...switches],
      },
      fileWatchAssistanceIntervalSeconds: {
        pageId: 'about',
        title: hostText('general.fileWatch.interval'),
        description: hostText('general.fileWatch.intervalDescription'),
        type: 'number',
        default: defaultFileWatchAssistanceOptions.intervalSeconds,
        minimum: minimumFileWatchAssistanceIntervalSeconds,
        automation: true,
      },
    }) satisfies Record<OrdinaryHostKey, HostField>,
);

/** Defaults, ordinary validation, UI metadata and MCP publication share this registration. */
export const hostSettingDefinitions = localizedMetadata<HostSettingDefinition[]>(() =>
  Object.entries(definitions).map(([key, definition]) => ({
    key: key as OrdinaryHostKey,
    ...definition,
  })),
);
export function legacyWindowSettingDefinitions(defaults?: HostSettings) {
  return legacyWindowSettings.map(({ key, setting, applies }): SettingDefinition & Pick<
    HostSettingDefinition, 'pageId' | 'catalogKey' | 'applies'
  > => ({
    key,
    pageId: 'general',
    catalogKey: setting,
    applies,
    title: hostText(`general.${key}.label`),
    description: hostText(`general.${key}.description`),
    type: 'boolean',
    default: defaults?.[setting] === 'tray',
    automation: true,
    generateCommands: [...switches],
  }));
}
export function hostSettingsDefaults(): HostSettings {
  return structuredClone({
    ...specializedHostDefaults,
    ...Object.fromEntries(hostSettingDefinitions.map((field) => [field.key, field.default])),
  }) as HostSettings;
}
