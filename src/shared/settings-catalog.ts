import { localizedMetadata } from './translation-metadata';
import { hostText } from './i18n';
import { commandTextPlain, type CommandReference } from './command-text';
import { pageReferences } from './page-links';
import { migrateWindowSettings } from './window-behavior';
import { hostSettingDefinitions } from './host-settings';
import {
  hostPageSettingsPaths,
  deviceOnlyHostKeys,
  updateSettingKeys,
  isHostPageSettingsId,
} from './host-page-settings';
import { appletCommonDefinitions, appletCommonKeys } from './applet-common-settings';
import { commandTriggerSettingDefinitions } from './command-trigger-options';
import { getHostTranslator } from './i18n';
import {
  defaultHostLanguage,
  hostLanguages,
  hostLanguageName,
  isHostLanguage,
  type HostLanguage,
} from './host-language';
import { collectionRecord } from './page-collections';
import { touchpadConnectionTypes } from './touchpad-gestures';
import { accentChoices } from './appearance';
import { workspaceThemeRegions } from './theme';
import { defaultAppletEnabled } from './applet-state';
import { sectionOnAppletTab, appletSettingsTabs } from './setting-tabs';
import { resolveSettingSections } from './setting-sections';
import { notificationCatalog, notificationSettingKey } from './notification-types';
import type { ExtensionSnapshot, Settings, SettingDefinition } from './contracts';
import { createDefaultSettings, parseSettings } from './settings-schema';
import { validateSettingValue, validateAppletSettings } from './setting-definitions';
import { orderApplets } from './applet-order';
import { isCommandTriggerKind } from './command-triggers';
import { assignmentMethodTitles } from './system-management';
import { getKeybindings } from './keybindings';
import { fillSettingDefaults, omitSettingDefaults } from './settings-defaults';
import { generationSettingKeys, generationSettingKind } from './generation-setting-keys';
import { aiToolClients, aiToolNames, hostSettingsPages, appletSettingsPageId } from './settings-navigation';
export { hostSettingsPages, appletSettingsPageId } from './settings-navigation';
import {
  appletConfigurationDefaults,
  compactAppletConfiguration,
  settingsStorageDefaults,
} from './settings-storage';

export type SettingsPath = string[];
export type SettingsResetScope =
  'page' | import('./trigger-stacks').TriggerStackKind | `applet-tab:${string}`;
export interface SettingsItem {
  id: string;
  pageId: string;
  key: string;
  title: string;
  description: string;
  /** Original metadata used to collect links. Plain-text search projections must not be parsed again. */
  referenceTexts?: string[];
  definition?: SettingDefinition;
  keywords?: string[];
  unavailableReason?: string;
}
export interface SettingsPageDefinition {
  appletIcon?: Pick<ExtensionSnapshot, 'icon' | 'iconImageUrl'>;
  id: string;
  title: string;
  owner?: string;
  kind: 'host' | 'applet';
  /** The host still shows Applet metadata and its unavailable module switches. */
  informationOnly?: true;
  /** Only the private management editing session owns assignment paths. */
  assignmentWorkspace?: true;
  collection?: import('./page-collections').CollectionBinding;
  json: boolean;
  items: SettingsItem[];
  unavailableReason?: string;
}
export const settingsItemId = (pageId: string, key: string) =>
  `${encodeURIComponent(pageId)}/${encodeURIComponent(key)}`;
const generationConnectionTerms = () =>
  [
    hostText('settings.generation.serverId'),
    hostText('settings.aiConnectionDialog.kind'),
    hostText('settings.aiConnectionDialog.url'),
    hostText('settings.generation.mcp'),
    hostText('settings.generation.mcpPublication'),
  ].join(' ');
const hostItems = localizedMetadata<Record<string, [string, string, string?][]>>(() => ({
  'command-triggers': [
    [
      'commonOptions',
      hostText('settings.commandTriggerOptions.title'),
      hostText('settings.commandTriggerOptions.description'),
    ],
    ['bindings', hostText('management.commands'), hostText('settings.commandTriggers.keywords')],
  ],
  applets: [
    [
      'management',
      hostText('settings.settings-catalog.applets'),
      hostText('settings.settings-catalog.appletsKeywords'),
    ],
  ],
  'custom-commands': [
    [
      'definitions',
      hostText('settings.settings-catalog.customCommands'),
      hostText('settings.settings-catalog.customCommandsHint'),
    ],
  ],
  'image-ai': [
    ['connections', hostText('settings.generation.registeredServers'), generationConnectionTerms()],
    ['defaultConnectionId', hostText('settings.aiSettings.defaultConnection')],
    ['preview', hostText('imageAi.test'), hostText('imageAi.prompt')],
  ],
  ai: [
    [
      'defaultConnectionId',
      hostText('settings.settings-catalog.aiDefault'),
      hostText('settings.settings-catalog.aiDefaultHint'),
    ],
    [
      'connections',
      hostText('settings.generation.registeredServers'),
      hostText('settings.settings-catalog.aiKeywords') + ' ' + generationConnectionTerms(),
    ],
    [
      'preview',
      hostText('settings.settings-catalog.aiPreview'),
      hostText('settings.settings-catalog.aiPreviewKeywords'),
    ],
  ],

  tts: [
    ['timeoutSeconds', hostText('settings.generationTimeout.title')],
    ['authentication', hostText('settings.aiConnectionDialog.auth')],
    ['connections', hostText('settings.generation.registeredServers'), generationConnectionTerms()],
    ['defaultConnectionId', hostText('settings.ttsServers.defaultServer')],
    ['preset', hostText('settings.ttsSettings.preset')],
    ['speechPath', hostText('settings.ttsSettings.speechPath')],
    ['defaultInstructions', hostText('settings.ttsSettings.defaultInstructions')],
    ['alwaysInstructions', hostText('settings.ttsSettings.alwaysInstructions')],
    ['instructionsMode', hostText('settings.ttsSettings.instructionsMode')],
    ['instructionsParameter', hostText('settings.ttsSettings.instructionsParameter')],
    ['extraBody', hostText('settings.ttsSettings.extraBody')],
    [
      'baseUrl',
      hostText('settings.settings-catalog.ttsUrl'),
      hostText('settings.settings-catalog.ttsUrlHint'),
    ],
    [
      'apiKey',
      hostText('settings.settings-catalog.ttsKey'),
      hostText('settings.settings-catalog.ttsKeyHint'),
    ],
    [
      'model',
      hostText('settings.settings-catalog.ttsModel'),
      hostText('settings.settings-catalog.ttsModelKeywords'),
    ],
    ['defaultVoice', hostText('settings.settings-catalog.ttsVoice')],
    ['voicesSource', hostText('settings.settings-catalog.ttsVoiceSource')],
    ['voicesPath', hostText('settings.settings-catalog.ttsVoicePath')],
    ['manualVoices', hostText('settings.settings-catalog.ttsManualVoices')],
    [
      'preview',
      hostText('settings.settings-catalog.ttsPreview'),
      hostText('settings.settings-catalog.ttsPreviewHint'),
    ],
  ],
  notifications: [
    [
      'sound',
      hostText('settings.notificationSettings.sound'),
      hostText('settings.notificationSettings.soundHint'),
    ],
    [
      'speech.connectionId',
      hostText('settings.notificationSettings.connection'),
      hostText('settings.settings-catalog.notificationInherit'),
    ],
    [
      'speech.instructions',
      hostText('settings.notificationSettings.instructions'),
      hostText('settings.settings-catalog.notificationInherit'),
    ],
    [
      'speech.preview',
      hostText('settings.settings-catalog.notificationPreview'),
      hostText('settings.settings-catalog.ttsPreview'),
    ],
  ],
  titlebar: [
    ['left', hostText('titlebar.left'), hostText('titlebar.layoutHint')],
    ['right', hostText('titlebar.right'), hostText('titlebar.layoutHint')],
  ],
  ribbon: [
    [
      'rightClickCommand',
      hostText('settings.settings-catalog.ribbonRightClick'),
      hostText('settings.settings-catalog.ribbonRightClickKeywords'),
    ],
    [
      'ribbon',
      hostText('settings.settings-catalog.ribbon'),
      hostText('settings.settings-catalog.ribbonKeywords'),
    ],
  ],
  tray: [
    [
      'trayClickCommand',
      hostText('settings.settings-catalog.trayClick'),
      hostText('settings.settings-catalog.trayClickKeywords'),
    ],
    [
      'trayMenu',
      hostText('settings.settings-catalog.trayMenu'),
      hostText('settings.settings-catalog.trayMenuKeywords'),
    ],
  ],
  shortcuts: [
    [
      'executionMode',
      hostText('settings.settings-catalog.executionMode'),
      hostText('settings.settings-catalog.executionModeKeywords'),
    ],
    ['excludedProcesses', hostText('settings.settings-catalog.gesturesExcluded')],
  ],
  'touchpad-gestures': [
    ['excludeRemoteDesktop', hostText('settings.gestureExclusions.remoteDesktop')],
    [
      'executionMode',
      hostText('settings.settings-catalog.executionMode'),
      hostText('settings.settings-catalog.executionModeKeywords'),
    ],
    ['excludedProcesses', hostText('settings.settings-catalog.gesturesExcluded')],
    [
      'inputs',
      hostText('settings.touchpadRaw.inputs'),
      hostText('settings.touchpadRaw.inputsHint'),
    ],
    ...touchpadConnectionTypes.map(([id, title]): [string, string, string] => [
      `input.${id}`,
      title,
      hostText('settings.touchpadRaw.inputsHint'),
    ]),
    ...(['moveMm', 'preMoveMm', 'tapMs', 'swipeTiming'] as const).map(
      (key) =>
        [
          `recognition.${key}`,
          hostText(`settings.touchpadRaw.${key}`),
          hostText(`settings.touchpadRaw.${key}Hint`),
        ] as [string, string, string],
    ),
    [
      'indicatorPosition',
      hostText('settings.settings-catalog.gesturesPosition'),
      hostText('settings.settings-catalog.gesturesPositionKeywords'),
    ],
    [
      'indicatorStyle',
      hostText('settings.settings-catalog.gesturesStyle'),
      hostText('settings.settings-catalog.gesturesStyleKeywords'),
    ],
    ['indicatorHtml', hostText('gestureHtml.setting'), hostText('gestureHtml.hint')],
    [
      'indicatorTheme',
      hostText('settings.gestureOptions.theme'),
      hostText('settings.gestureOptions.themeHint'),
    ],
    [
      'indicatorOpacity',
      hostText('settings.settings-catalog.gesturesOpacity'),
      hostText('settings.settings-catalog.gesturesIndicatorKeyword'),
    ],
    [
      'indicatorShowNoAction',
      hostText('settings.settings-catalog.gesturesNoAction'),
      hostText('settings.settings-catalog.gesturesNoActionKeywords'),
    ],
  ],
  gestures: [
    ['excludeExplorerItems', hostText('settings.gestureExclusions.explorerItems')],
    ['excludeRemoteDesktop', hostText('settings.gestureExclusions.remoteDesktop')],
    [
      'activateOnStart',
      hostText('settings.settings-catalog.gesturesInactive'),
      hostText('settings.settings-catalog.gesturesInactiveKeywords'),
    ],
    [
      'executionMode',
      hostText('settings.settings-catalog.executionMode'),
      hostText('settings.settings-catalog.executionModeKeywords'),
    ],
    ['excludedProcesses', hostText('settings.settings-catalog.gesturesExcluded')],
    ['distance', hostText('settings.settings-catalog.gesturesDistance')],
    ['wheelDelayMs', hostText('settings.settings-catalog.gesturesWheelDelay')],
    [
      'indicatorPosition',
      hostText('settings.settings-catalog.gesturesPosition'),
      hostText('settings.settings-catalog.gesturesPositionKeywords'),
    ],
    [
      'indicatorStyle',
      hostText('settings.settings-catalog.gesturesStyle'),
      hostText('settings.settings-catalog.gesturesStyleKeywords'),
    ],
    ['indicatorHtml', hostText('gestureHtml.setting'), hostText('gestureHtml.hint')],
    [
      'indicatorTheme',
      hostText('settings.gestureOptions.theme'),
      hostText('settings.gestureOptions.themeHint'),
    ],
    [
      'indicatorOpacity',
      hostText('settings.settings-catalog.gesturesOpacity'),
      hostText('settings.settings-catalog.gesturesIndicatorKeyword'),
    ],
    [
      'indicatorShowNoAction',
      hostText('settings.settings-catalog.gesturesNoAction'),
      hostText('settings.settings-catalog.gesturesNoActionKeywords'),
    ],
  ],
  'mcp-server': [
    [
      'authentication',
      hostText('settings.mcpServerSettings.authentication'),
      hostText('settings.mcpServerSettings.authenticationKeywords'),
    ],
    [
      'connectionScope',
      hostText('settings.settings-catalog.connectionScope'),
      hostText('settings.settings-catalog.connectionScopeKeywords'),
    ],
    [
      'network',
      hostText('settings.settings-catalog.network'),
      hostText('settings.settings-catalog.networkKeywords'),
    ],
    [
      'automation',
      hostText('settings.settings-catalog.automation'),
      hostText('settings.settings-catalog.automationHint'),
    ],
    ['mcp-tools', hostText('settings.mcpToolModules.title')],
    [
      'connection',
      hostText('settings.codexSettings.port'),
      hostText('settings.codexSettings.portHint'),
    ],
  ],
  codex: [
    [
      'automation',
      hostText('settings.codexSettings.enableLabel'),
      hostText('settings.codexSettings.connectionHint'),
    ],
    ['mcp-tools', hostText('settings.mcpToolModules.title')],
    [
      'registration',
      hostText('settings.settings-catalog.register'),
      hostText('settings.settings-catalog.registerKeywords'),
    ],
    [
      'connection',
      hostText('settings.codexSettings.port'),
      hostText('settings.settings-catalog.registrationKeywords'),
    ],
  ],
  antigravity: [
    [
      'automation',
      hostText('settings.antigravitySettings.enableLabel'),
      hostText('settings.antigravitySettings.connectionHint'),
    ],
    ['mcp-tools', hostText('settings.mcpToolModules.title')],
    [
      'registration',
      hostText('settings.settings-catalog.registerAntigravity'),
      hostText('settings.settings-catalog.registerAntigravityKeywords'),
    ],
    [
      'connection',
      hostText('settings.codexSettings.port'),
      hostText('settings.settings-catalog.registrationKeywords'),
    ],
  ],
  'extension-enablement': [
    ['corePlugins', hostText('settings.extensionEnablement.corePlugins'), hostText('settings.extensionEnablement.corePluginsHint')],
    ['applets', hostText('settings.extensionEnablement.applets'), hostText('settings.extensionEnablement.appletsHint')],
  ],
  about: [
    [
      'startAtLogon',
      hostText('general.startAtLogon.label'),
      hostText('general.startAtLogon.description'),
    ],
    [
      'runAsAdministrator',
      hostText('general.runAsAdministrator.label'),
      hostText('general.runAsAdministrator.description'),
    ],
    ['launch', hostText('general.launch.statusTitle'), hostText('general.launch.keywords')],
    ['settingsFile', hostText('general.files.title'), hostText('general.files.keywords')],
    [
      'updateActions',
      hostText('settings.settings-catalog.updates'),
      hostText('settings.settings-catalog.updatesKeywords'),
    ],
    [
      'versions',
      hostText('settings.settings-catalog.versions'),
      hostText('settings.settings-catalog.versionsKeywords'),
    ],
    [
      'runtime',
      hostText('settings.settings-catalog.runtime'),
      hostText('settings.settings-catalog.runtimeKeywords'),
    ],
    [
      'updates',
      hostText('settings.settings-catalog.updateSettings'),
      hostText('settings.settings-catalog.updateSettingsHint'),
    ],
    [
      'hostSource',
      hostText('settings.settings-catalog.updateSource'),
      hostText('settings.settings-catalog.updateSourceHint'),
    ],
    [
      'checkHostOnAboutOpen',
      hostText('settings.updateSettings.autoCheckHost'),
      hostText('settings.updateSettings.autoCheckHostHint'),
    ],
    ['checkHostOnStartup', hostText('settings.settings-catalog.checkHost')],
    ['checkAppletsOnStartup', hostText('settings.settings-catalog.checkApplets')],
    ['notifyOnStartup', hostText('settings.settings-catalog.notifyStartup')],
    ['allowSameVersion', hostText('settings.settings-catalog.allowSameVersion')],
    ['startupDelaySeconds', hostText('settings.settings-catalog.updateDelay')],
  ],
  'mcp-tools': [],
}));
const localizedHostFields = {
  statusbar: [['showStatusBar', 'statusbar.visible.label', 'statusbar.visible.description']],
  appearance: [
    ['language', 'language.label', 'language.description'],
    ['theme', 'appearance.theme.label', 'appearance.theme.description'],
    ...workspaceThemeRegions.map(
      (region) => [`${region}Theme`, `appearance.theme.${region}`, undefined] as const,
    ),
    ['zoomFactor', 'appearance.zoom.label', 'appearance.zoom.description'],
    ['uiFontFamily', 'appearance.fonts.uiFontFamily.label', 'appearance.fonts.uiFontFamily.description'],
    [
      'monospaceFontFamily',
      'appearance.fonts.monospaceFontFamily.label',
      'appearance.fonts.monospaceFontFamily.description',
    ],
    ['accentColor', 'appearance.accent.label', 'appearance.accent.description'],
    ['showHints', 'appearance.hints.label', 'appearance.hints.description'],
    [
      'overlayBackground',
      'appearance.overlayBackground.label',
      'appearance.overlayBackground.description',
    ],
    ['overlayShadow', 'appearance.overlayShadow.label', 'appearance.overlayShadow.description'],
  ],
  general: [
    ['cacheSize', 'cache.size', 'cache.sizeHint'],
    ['clearCache', 'cache.clear', 'cache.clearHint'],
    ['startPage', 'general.startPage.label', 'general.startPage.description'],
    ['windowCloseAction', 'general.windowCloseAction.label', 'general.windowCloseAction.description'],
    ['startupWindowDisplay', 'general.startupWindowDisplay.label', 'general.startupWindowDisplay.description'],
  ],
} as const;
function hostRows(
  pageId: string,
  language: HostLanguage = defaultHostLanguage,
): [string, string, string?][] {
  const t = getHostTranslator(language);
  if (pageId === 'ai-tools')
    return aiToolClients.flatMap((client): [string, string, string?][] => [
      [client, aiToolNames[client]],
      ...hostItems[client].map(([key, title, description]): [string, string, string?] => [
        `${client}.${key}`, `${aiToolNames[client]} · ${title}`, description,
      ]),
    ]);
  if (pageId !== 'appearance' && pageId !== 'general' && pageId !== 'statusbar')
    return [
      ...(hostItems[pageId] ?? []),
      ...(isCommandTriggerKind(pageId)
        ? [
            [
              'bindings',
              t('gestureAssignments.title'),
              t('management.assignmentSearch', { method: t(assignmentMethodTitles[pageId]) }),
            ] as [string, string, string],
          ]
        : []),
      ...hostSettingDefinitions
        .filter((field) => field.pageId === pageId && !field.catalogKey)
        .map((field): [string, string, string?] => [field.key, field.title, field.description]),
      ...(pageId === 'command-triggers'
        ? commandTriggerSettingDefinitions().map((field): [string, string, string?] => [
            field.key,
            field.title,
            field.description,
          ])
        : []),
    ];
  const rows: [string, string, string?][] = [
    ...localizedHostFields[pageId].map(([key, title, description]): [string, string, string?] => [
      key,
      t(title),
      description === undefined ? undefined : t(description),
    ]),
  ];
  for (const field of hostSettingDefinitions.filter((field) => field.pageId === pageId))
    if (!field.catalogKey && !rows.some((row) => row[0] === field.key))
      rows.push([field.key, field.title, field.description]);
  return rows;
}
export function hostSettingItem(
  pageId: string,
  key: string,
  language: HostLanguage = defaultHostLanguage,
): SettingsItem {
  const row = hostRows(pageId, language).find((row) => row[0] === key);
  if (!row) throw Error('Unknown settings item: ' + pageId + '/' + key);
  return item(
    pageId,
    row[0],
    row[1],
    row[2],
    hostSettingDefinitions.find((field) => field.pageId === pageId && field.key === key),
  );
}
export const appletCommonDescriptions = localizedMetadata(() => ({
  display: hostText('settings.settings-catalog.appletDisplay'),
  startupDelaySeconds: hostText('settings.settings-catalog.appletDelay'),
}));

const item = (
  pageId: string,
  key: string,
  title: string,
  description = '',
  definition?: SettingDefinition,
): SettingsItem => ({
  id: settingsItemId(pageId, key),
  pageId,
  key,
  title,
  description,
  definition,
});
function definitionTerms(definition: SettingDefinition): string[] {
  return [
    ...(definition.aliases ?? []),
    ...(definition.options ?? []).map((o) => o.label),
    ...(definition.fields ?? []).flatMap((f) => [
      f.title,
      f.description ?? '',
      f.key,
      ...definitionTerms(f),
    ]),
  ];
}
const windowsAboutItems = new Set<string>([
  'launch', 'startAtLogon', 'runAsAdministrator', 'updateActions', 'updates', ...updateSettingKeys,
]);
export function settingsCatalog(
  applets: ExtensionSnapshot[],
  current: Settings,
  references: readonly CommandReference[] = [],
  platform: string = 'win32',
): SettingsPageDefinition[] {
  const t = getHostTranslator(current.host.language);
  const ttsPageKeys = ['connections', 'defaultConnectionId', 'preview'];
  const pages: SettingsPageDefinition[] = [
    ...hostSettingsPages.map(([id, title]) => ({
      id,
      title: id === 'appearance' || id === 'general' ? t(`pages.${id}.title`) : title,
      kind: 'host' as const,
      json: !['applets', 'extension-enablement', 'mcp-tools', 'mcp-server', 'ai-tools'].includes(id),
      items: [
        ...(id === 'mcp-tools'
          ? orderApplets(applets, current.appletOrder).flatMap((applet) =>
              (applet.mcpToolModules ?? []).map((module) =>
                item(id, module.id, module.title, module.description),
              ),
            )
          : []),
        ...hostRows(id, current.host.language)
          .filter(([key]) => platform === 'win32' || id !== 'about' || !windowsAboutItems.has(key))
          .filter(([key]) => id !== 'tts' || ttsPageKeys.includes(key))
          .map(([key, title, description]) => ({
            ...item(
              id,
              key,
              title,
              description,
              hostSettingDefinitions.find((field) => field.pageId === id && field.key === key),
            ),
            keywords:
              id === 'tts' && key === 'connections'
                ? hostRows('tts', current.host.language)
                    .filter(([field]) => !ttsPageKeys.includes(field))
                    .flatMap(([field, label, hint]) => [field, label, hint ?? ''])
                : id === 'appearance' && key === 'language'
                  ? hostLanguages.flatMap((code) => [code, hostLanguageName(code)])
                  : id === 'appearance' && key === 'theme'
                    ? [
                        t('appearance.theme.dark'),
                        t('appearance.theme.light'),
                        t('appearance.theme.system'),
                      ]
                    : id === 'appearance' && key === 'accentColor'
                      ? [
                          ...accentChoices.flatMap((p) => [p.id, p.title]),
                          t('appearance.accent.dark'),
                          t('appearance.accent.light'),
                          'HEX',
                          'customAccentDark',
                          'customAccentLight',
                        ]
                      : undefined,
          })),
        ...(id === 'notifications'
          ? notificationCatalog(orderApplets(applets, current.appletOrder)).map((t) =>
              item(id, notificationSettingKey(t), t.title, t.ownerTitle + ' ' + t.description),
            )
          : []),
      ],
    })),
    ...orderApplets(applets, current.appletOrder).map((a) => {
      const id = appletSettingsPageId(a.id);
      if (a.state === 'blocked') return {
        id, title: a.displayName, owner: a.id, kind: 'applet' as const, collection: a.collection,
        appletIcon: { icon: a.icon, iconImageUrl: a.iconImageUrl },
        informationOnly: true as const, json: false,
        items: [
          item(id, 'information', hostText('settings.appletInformation.title'), a.description ?? ''),
          ...(a.mcpToolModules ?? []).map((module) =>
            item(id, `mcp-module:${module.id}`, module.title, module.description)),
        ],
      };
      return {
        id,
        title: a.displayName,
        owner: a.id,
        appletIcon: { icon: a.icon, iconImageUrl: a.iconImageUrl },
        kind: 'applet' as const,
        collection: a.collection,
        json: true,
        items: [
          ...(platform === 'win32' && !a.collection
            ? [
                item(
                  id,
                  'updateSource',
                  hostText('settings.settings-catalog.appletSource'),
                  hostText('settings.settings-catalog.appletSourceKeywords'),
                ),
              ]
            : []),
          ...(!a.collection
            ? [
                item(
                  id,
                  'information',
                  hostText('settings.appletInformation.title'),
                  [a.tagline, a.description].filter(Boolean).join(' '),
                ),
                item(
                  id,
                  'startupTiming',
                  hostText('settings.appletStartup.title'),
                  hostText('settings.appletManagementSettings.startupTimeHint'),
                ),
              ]
            : []),
          ...(!a.collection ? (a.pages ?? []) : []).map((p) => ({
            ...item(
              id,
              `page:${p.id}`,
              hostText('settings.settings-catalog.appletPageDisplay', { title: p.title }),
              appletCommonDescriptions.display,
            ),
            keywords: (a.settingSections ?? [])
              .filter((section) => section.pages?.includes(p.id))
              .flatMap((section) => [section.title, section.description ?? '']),
          })),
          ...(!a.collection
            ? appletCommonDefinitions(a).map((field) =>
                item(id, field.key, field.title, field.description),
              )
            : []),
          ...(a.mcpToolModules ?? []).map((module) =>
            item(id, `mcp-module:${module.id}`, module.title, module.description),
          ),
          ...(a.settingActions ?? []).map((s) => ({
            ...item(id, `action:${s.command}`, s.title, s.description),
            keywords: (a.settingSections ?? [])
              .filter((section) =>
                s.settingKey !== undefined
                  ? section.settings?.includes(s.settingKey)
                  : section.actions?.includes(s.command),
              )
              .flatMap((section) => [section.title, section.description ?? '']),
            unavailableReason:
              !a.enabled || a.state !== 'running'
                ? hostText('settings.settings-catalog.appletStartRequired')
                : undefined,
          })),
          ...(a.settings ?? []).map((s) => ({
            ...item(id, `setting:${s.key}`, s.title, s.description, s),
            keywords: [
              ...definitionTerms(s),
              ...(a.settingSections ?? [])
                .filter((section) => section.settings?.includes(s.key))
                .flatMap((section) => [section.title, section.description ?? '']),
            ],
          })),
          ...(a.settingsProviders ?? []).flatMap((provider) =>
            provider.tabs.map((tab) =>
              item(id, `provider:${provider.id}:${tab.id}`, tab.title, tab.description),
            ),
          ),
        ],
      };
    }),
  ];
  const byId = new Map(references.map((c) => [c.id, c]));
  let links: ReturnType<typeof pageReferences> | undefined;
  return pages.map((page) => ({
    ...page,
    items: page.items.map((field) =>
      !/\[(command|page|setting):/.test(field.description) &&
      !field.keywords?.some((text) => /\[(command|page|setting):/.test(text))
        ? field
        : {
            ...field,
            referenceTexts: [field.description, ...(field.keywords ?? [])],
            description: commandTextPlain(
              field.description,
              byId,
              (links ??= pageReferences(applets, current)),
            ),
            keywords: [
              ...(field.keywords ?? []).map((text) => commandTextPlain(text, byId, links)),
              field.description,
            ],
          },
    ),
  }));
}
export function settingsPaths(
  page: SettingsPageDefinition,
  applets: ExtensionSnapshot[],
): SettingsPath[] {
  if (!page.json) return [];
  if (page.kind === 'applet') {
    const a = applets.find((a) => a.id === page.owner);
    if (!a) throw Error(hostText('settings.settings-catalog.missingTarget'));
    return [
      ['extensions', a.id, 'settings'],
      ...appletCommonKeys().map((key) => ['extensions', a.id, key]),
      ...(!a.collection ? [['extensions', a.id, 'updateSource']] : []),
      ...(!a.collection ? (a.pages ?? []) : []).map((p) => [
        'extensions',
        a.id,
        'pages',
        p.id,
        'display',
      ]),
    ];
  }
  if (isHostPageSettingsId(page.id))
    return [
      ...hostPageSettingsPaths(page.id),
      ...(page.id === 'about' ? deviceOnlyHostKeys.map((key) => ['host', key]) : []),
    ];
  switch (page.id) {
    case 'custom-commands':
      return [['customCommands']];
    case 'tts':
      return [['tts']];
    case 'ai':
      return [['ai']];
    case 'image-ai':
      return [['imageAi']];
    case 'shortcuts':
      return [
        ['keybindingOptions', 'executionMode'],
        ['keybindingOptions', 'excludedProcesses'],
      ];
    case 'command-triggers':
      return page.assignmentWorkspace
        ? [
            ['keybindings'],
            ['gestures', 'bindings'],
            ['touchpadGestures', 'bindings'],
            ['keybindingOptions', 'inputEnabled'],
            ['gestures', 'inputEnabled'],
            ['touchpadGestures', 'inputEnabled'],
            ['keybindingOptions', 'inputExecutionModes'],
            ['keybindingOptions', 'inputBlockOriginalInput'],
            ['gestures', 'inputExecutionModes'],
            ['touchpadGestures', 'inputExecutionModes'],
          ]
        : [['commandTriggerOptions']];
    case 'touchpad-gestures':
      return [
        ['touchpadGestures', 'inputs'],
        ['touchpadGestures', 'recognition'],
        ['touchpadGestures', 'executionMode'],
        ['touchpadGestures', 'excludedProcesses'],
        ['touchpadGestures', 'excludeRemoteDesktop'],
        ...[
          'indicatorPosition',
          'indicatorStyle',
          'indicatorHtml',
          'indicatorTheme',
          'indicatorOpacity',
          'indicatorShowNoAction',
        ].map((key) => ['touchpadGestures', key]),
      ];
    case 'gestures':
      return [
        ...[
          'activateOnStart',
          'excludeExplorerItems',
          'excludeRemoteDesktop',
          'excludedProcesses',
          'distance',
          'wheelDelayMs',
          'executionMode',
          'indicatorOpacity',
          'indicatorPosition',
          'indicatorStyle',
          'indicatorHtml',
          'indicatorTheme',
          'indicatorShowNoAction',
        ].map((key) => ['gestures', key]),
      ];
    default:
      return [];
  }
}
export const readSettingsPath = (value: unknown, path: SettingsPath): unknown =>
  path.reduce<unknown>(
    (v, key) =>
      v != null && typeof v === 'object' && Object.hasOwn(v, key)
        ? (v as Record<string, unknown>)[key]
        : undefined,
    value,
  );

export function gestureAssignmentKind(
  path: SettingsPath,
): import('./trigger-stacks').TriggerStackKind | undefined {
  const [group, field] = path;
  if (
    group === 'keybindings' ||
    (group === 'keybindingOptions' &&
      (field === 'inputEnabled' || field === 'inputExecutionModes' || field === 'inputBlockOriginalInput'))
  )
    return 'shortcuts';
  if (field === 'bindings' || field === 'inputEnabled' || field === 'inputExecutionModes') {
    if (group === 'gestures') return 'gestures';
    if (group === 'touchpadGestures') return 'touchpad-gestures';
  }
}

/** Resolve a named view on the host; callers cannot supply arbitrary reset paths. */
export function settingsResetPaths(
  page: SettingsPageDefinition,
  applets: ExtensionSnapshot[],
  scope: SettingsResetScope = 'page',
): SettingsPath[] {
  const paths = settingsPaths(page, applets);
  if (scope === 'page') return paths;
  if (page.assignmentWorkspace && isCommandTriggerKind(scope))
    return paths.filter((path) => gestureAssignmentKind(path) === scope);
  if (page.kind === 'applet' && scope.startsWith('applet-tab:')) {
    const applet = applets.find((a) => a.id === page.owner);
    const tabId = scope.slice('applet-tab:'.length);
    if (!applet?.settingsTabs?.length || !appletSettingsTabs(applet).some((t) => t.id === tabId))
      throw Error(hostText('settings.inputError.resetScope'));
    const sections = resolveSettingSections(
      applet.settings ?? [],
      applet.settingActions ?? [],
      applet.settingSections,
      applet.collection ? [] : applet.pages,
      applet.mcpToolModules?.map((m) => m.id),
    );
    const visible = sections.filter((s) => sectionOnAppletTab(applet, tabId, s.id));
    const fieldPaths = visible.flatMap((s) =>
      s.settings.map((field) => ['extensions', applet.id, 'settings', field.key]),
    );
    const pagePaths = visible.flatMap((s) =>
      s.pages.map((p) => ['extensions', applet.id, 'pages', p.id, 'display']),
    );
    // Publication switches are host-owned and never reset with ordinary Applet settings.
    return [
      ...fieldPaths,
      ...pagePaths,
      ...(tabId === applet.settingsTabs[0].id && !page.collection
        ? paths.filter(
            (p) =>
              p[2] !== 'settings' &&
              (p[2] !== 'pages' || !sections.some((s) => s.pages.some((page) => page.id === p[3]))),
          )
        : []),
    ];
  }
  throw Error(hostText('settings.inputError.resetScope'));
}

export function resetSettingsPage(
  current: Settings,
  page: SettingsPageDefinition,
  applets: ExtensionSnapshot[],
  scope: SettingsResetScope = 'page',
): Settings {
  const paths = settingsResetPaths(page, applets, scope);
  if (scope === 'page') return applySettingsJson(current, page, applets, '{}');
  const defaults = settingsPageDefaults(page, applets);
  const next = structuredClone(current);
  if (page.collection) {
    const row = collectionRecord(next, page.collection);
    for (const path of paths) {
      if (
        path[0] !== 'extensions' ||
        path[1] !== page.owner ||
        path[2] !== 'settings' ||
        path.length !== 4
      )
        continue;
      const value = readSettingsPath(defaults, path);
      if (value === undefined) delete row[path[3]];
      else row[path[3]] = structuredClone(value);
    }
    return next;
  }
  for (const path of paths) {
    const value = readSettingsPath(defaults, path);
    if (path[0] === 'extensions' && value !== undefined)
      next.extensions[path[1]] ??= { enabled: defaultAppletEnabled, settings: {} };
    writePath(next, path, value);
  }
  return next;
}
function writePath(value: object, path: SettingsPath, next: unknown) {
  let parent = value as Record<string, unknown>;
  const ancestors: { parent: Record<string, unknown>; key: string }[] = [];
  for (const key of path.slice(0, -1)) {
    if (!Object.hasOwn(parent, key)) {
      if (next === undefined) return;
      parent[key] = {};
    }
    ancestors.push({ parent, key });
    parent = parent[key] as Record<string, unknown>;
  }
  const key = path.at(-1)!;
  if (next === undefined) {
    delete parent[key];
    // Removing a display override must not leave an invalid pages[id]: {} behind,
    // while required containers such as extensions[id].settings must remain objects.
    if (path[0] === 'extensions' && path[2] === 'pages') {
      for (let i = ancestors.length - 1; i >= 2; i--) {
        const ancestor = ancestors[i];
        const child = ancestor.parent[ancestor.key];
        if (
          !child ||
          typeof child !== 'object' ||
          Array.isArray(child) ||
          Object.keys(child).length
        )
          break;
        delete ancestor.parent[ancestor.key];
      }
    }
  } else parent[key] = structuredClone(next);
}
export function settingsProjection(
  value: Settings,
  page: SettingsPageDefinition,
  applets: ExtensionSnapshot[],
): Record<string, unknown> {
  if (!page.json) throw Error(hostText('settings.settings-catalog.jsonUnsupported'));
  if (page.collection) {
    const applet = applets.find((a) => a.id === page.owner);
    const fields = applet?.settings ?? [];
    const source = value.extensions[page.collection.owner]?.settings[page.collection.key];
    const row = Array.isArray(source)
      ? collectionRecord(value, page.collection)
      : (value.extensions[page.owner!]?.settings ?? {});
    return {
      extensions: {
        [page.owner!]: {
          settings: Object.fromEntries(
            fields.map((field) => [field.key, row[field.key] ?? field.default]),
          ),
        },
      },
    };
  }
  const result = {};
  if (page.kind === 'applet') writePath(result, ['extensions', page.owner!, 'settings'], {});
  for (const path of settingsPaths(page, applets)) {
    const part = path[0] === 'keybindings' ? getKeybindings(value) : readSettingsPath(value, path);
    if (part !== undefined) writePath(result, path, part);
  }
  return result;
}
export function settingsPageDefaults(page: SettingsPageDefinition, applets: ExtensionSnapshot[]) {
  const defaults = settingsStorageDefaults();
  for (const applet of applets) {
    defaults.extensions[applet.id] = {
      enabled: defaults.extensions[applet.id]?.enabled ?? defaultAppletEnabled,
      ...appletConfigurationDefaults(applet),
      updateSource:
        defaults.extensions[applet.id]?.updateSource ??
        (applet.updateRepository ? `github:${applet.updateRepository}` : undefined),
    };
  }
  if (page.collection) {
    const applet = applets.find((a) => a.id === page.owner);
    return {
      extensions: {
        [page.owner!]: {
          settings: Object.fromEntries(
            (applet?.settings ?? [])
              .filter((field) => field.default !== undefined)
              .map((field) => [field.key, field.default]),
          ),
        },
      },
    };
  }
  return settingsProjection(defaults, page, applets);
}
export function settingsJsonProjection(
  value: Settings,
  page: SettingsPageDefinition,
  applets: ExtensionSnapshot[],
) {
  const values =
    omitSettingDefaults(
      settingsProjection(value, page, applets),
      settingsPageDefaults(page, applets),
    ) ?? {};
  const kind = page.kind === 'host' ? generationSettingKind(page.id) : undefined;
  if (!kind) return values;
  const settings = values[generationSettingKeys[kind]];
  return settings === undefined ? {} : { [kind]: settings };
}
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
function assertScope(value: unknown, paths: SettingsPath[], prefix: string[] = []) {
  if (paths.some((p) => p.length === prefix.length)) return;
  if (!object(value)) throw Error(hostText('settings.settings-catalog.parentObject'));
  for (const [key, child] of Object.entries(value)) {
    const matching = paths.filter((p) => p[prefix.length] === key);
    if (!matching.length || ['__proto__', 'prototype', 'constructor'].includes(key))
      throw Error(hostText('settings.settings-catalog.forbiddenKey', { key: key }));
    assertScope(child, matching, [...prefix, key]);
  }
}
/** Validate an isolated page, then merge only its allowed leaves into persisted settings. */
export function applySettingsJson(
  current: Settings,
  page: SettingsPageDefinition,
  applets: ExtensionSnapshot[],
  text: string,
  source: 'form' | 'json' = 'json',
): Settings {
  const parsed: unknown = JSON.parse(text);
  const input = page.id === 'general' && page.kind === 'host' ? migrateWindowSettings(parsed) : parsed;
  if (!object(input) || !page.json) throw Error(hostText('settings.settings-catalog.jsonObject'));
  const kind =
    source === 'json' && page.kind === 'host' ? generationSettingKind(page.id) : undefined;
  if (kind) assertScope(input, [[kind]]);
  const value = kind ? { [generationSettingKeys[kind]]: input[kind] } : input;
  const hostInput = object(value.host) ? value.host : undefined;
  if (
    hostInput?.language !== undefined &&
    hostInput.language !== current.host.language &&
    !isHostLanguage(hostInput.language)
  )
    throw Error(hostText('language.invalid'));
  const next = structuredClone(current);
  if (page.collection) {
    const applet = applets.find((a) => a.id === page.owner);
    const fields = applet?.settings ?? [];
    assertScope(
      value,
      fields.map((field) => ['extensions', page.owner!, 'settings', field.key]),
    );
    const extMap = object(value.extensions) ? value.extensions : undefined;
    const rawOwner = extMap?.[page.owner!];
    const ownerEntry = object(rawOwner) ? rawOwner : undefined;
    const input = ownerEntry?.settings;
    if (input !== undefined && !object(input))
      throw Error(hostText('settings.settings-catalog.pageRequired'));
    const inputMap = object(input) ? input : undefined;
    const row = collectionRecord(next, page.collection);
    for (const field of fields) {
      const part = inputMap?.[field.key] === undefined ? field.default : inputMap[field.key];
      if (part !== undefined) validateSettingValue(field, part);
      if (part === undefined) delete row[field.key];
      else row[field.key] = structuredClone(part);
    }
    return next;
  }
  const paths = settingsPaths(page, applets);
  assertScope(value, paths);
  const check = createDefaultSettings();
  const defaults = settingsPageDefaults(page, applets);
  for (const p of paths)
    if (p[0] === 'extensions')
      check.extensions[p[1]] ??= { enabled: defaultAppletEnabled, settings: {} };
  for (const p of paths)
    writePath(
      check,
      p,
      fillSettingDefaults(readSettingsPath(value, p), readSettingsPath(defaults, p)),
    );
  const normalized = parseSettings(check);
  validateAppletSettings(
    normalized,
    page.kind === 'applet' ? applets.filter((a) => a.id === page.owner) : [],
  );
  for (const p of paths) {
    if (p[0] === 'extensions')
      next.extensions[p[1]] ??= { enabled: defaultAppletEnabled, settings: {} };
    writePath(next, p, readSettingsPath(normalized, p));
  }
  if (page.id === 'tray') next.trayCommands = normalized.trayCommands;
  if (page.kind === 'applet') {
    const compact = compactAppletConfiguration(
      next.extensions[page.owner!],
      applets.find((a) => a.id === page.owner),
    );
    const targetRecord = next.extensions[page.owner!] as unknown as Record<string, unknown>;
    const compactRecord = compact as unknown as Record<string, unknown>;
    for (const key of ['settings', ...appletCommonKeys(), 'pages'] as const) {
      delete targetRecord[key];
      if (compactRecord[key] !== undefined) targetRecord[key] = compactRecord[key];
    }
  }
  return next;
}
const normalize = (text: string) => text.normalize('NFKC').toLowerCase();
export function searchSettings(pages: SettingsPageDefinition[], query: string): SettingsItem[] {
  const words = normalize(query).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return pages
    .flatMap((page) => page.items.map((field) => ({ field, page })))
    .map(({ field, page }, order) => ({
      field,
      order,
      name: normalize(field.title),
      text: normalize(
        [
          field.title,
          field.description,
          field.key,
          page.title,
          page.owner,
          ...(field.keywords ?? []),
          ...(field.definition?.options?.map((o) => o.label) ?? []),
        ].join(' '),
      ),
    }))
    .filter((row) => words.every((w) => row.text.includes(w)))
    .map((row) => ({
      ...row,
      rank:
        row.name === normalize(query).trim() ? 0 : words.every((w) => row.name.includes(w)) ? 1 : 2,
    }))
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map((row) => row.field);
}
