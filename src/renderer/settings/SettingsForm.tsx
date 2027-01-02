import { useState } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { throwOperationIssue, type OperationIssueResponse } from '../../shared/operation-issue';
import { isHostLanguage, hostLanguages, hostLanguageName } from '../../shared/host-language';
import { displayZoomChoices, displayZoomLabel } from '../../shared/display-zoom';
import { displayFontKeys, type InstalledFontFamily } from '../../shared/display-fonts';
import { SettingsFontPicker } from '../settings-ui/SettingsFontPicker';
import { AccentColorPicker } from './AccentColorPicker';
import { hostSettingItem } from '../../shared/settings-catalog';
import type { Settings } from '../../shared/contracts';
import type { SettingsPageModel, SettingsPageNavigationAction } from '../../shared/settings-page';
import { SettingsSlider } from '../settings-ui/SettingsSlider';
import { Toggle } from '../settings-ui/Toggle';
import { DescriptionText } from '../settings-ui/DescriptionText';
import { PageNavigationLink } from '../settings-ui/PageNavigationLink';
import { ExternalLink } from '../settings-ui/ExternalLink';
import { SettingsInput, numberInput } from '../settings-ui/SettingsInput';
import { minimumInputPaletteWidth } from '../../shared/input-palette';
import { AboutSettings } from './AboutSettings';
import { ExtensionEnablementSettings } from './ExtensionEnablementSettings';
import { CacheSettings } from './CacheSettings';
import { useSettingsDefaults } from './settings-defaults-context';
import { SettingRow } from './SettingRow';
import { SettingsDescriptionIcon } from '../settings-ui/SettingsHintIcon';
import { standardThemeIds, themeKey, workspaceThemeRegions } from '../../shared/theme';
import { AppletUpdateSource } from './UpdateSettings';

import { ShortcutsEditor } from './ShortcutsEditor';
import { InputBrowserOptions } from '../settings-ui/InputBrowserOptions';
import { GesturesEditor } from './GesturesEditor';
import { RibbonSettings } from './RibbonSettings';
import { TitlebarSettings } from './TitlebarSettings';
import { TraySettings } from './TraySettings';
import { TtsSettingsForm } from './TtsSettings';
import { AiSettingsForm } from './AiSettings';
import { ImageAiSettingsForm } from './ImageAiSettings';
import { isCommandTriggerKind } from '../../shared/command-triggers';
import { assignmentMethodTitles } from '../../shared/system-management';
import { McpToolModulesSettings } from './McpToolModulesSettings';
import { aiToolForItem } from '../../shared/settings-navigation';
import { McpReceiverSettings } from './McpReceiverSettings';
import { NotificationSettings } from './NotificationSettings';
import { AppletSettingsForm } from '../settings-ui/AppletSettingsForm';
import { ProviderSettingsForm } from '../settings-ui/ProviderSettingsForm';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { SettingsSection, SettingsField, SettingsActions } from '../settings-ui/SettingsSections';
import { SettingsMcpScope } from '../settings-ui/SettingsMcpAccess';
import { settingsItemId } from '../../shared/settings-catalog';
export interface FormEditor {
  value: Settings;
  edit(value: Settings): void | Promise<boolean>;
  apply(value: Settings): Promise<void>;
}

const windowsDesktopSections = [
  { title: 'windowsDesktop.settings.commandBehavior', keys: ['desktopDisplayOffSeconds'] },
  {
    title: 'windowsDesktop.settings.security',
    keys: ['desktopAutoLockEnabled', 'desktopAutoLockMinutes'],
  },
] as const;

export function SettingsForm({
  model,
  editor,
  select,
  invoke,
  onOpenNotificationCenter,
  navigateAction,
  providerTab,
  providerReset,
  appletTab,
  providerToolbar,
}: {
  model: SettingsPageModel;
  editor: FormEditor;
  select(id: string): void;
  invoke(name: string, args?: unknown[]): Promise<unknown>;
  onOpenNotificationCenter(): Promise<unknown>;
  navigateAction(destination: SettingsPageNavigationAction): Promise<void>;
  providerTab: string;
  providerReset: number;
  appletTab?: string;
  providerToolbar?: HTMLElement | null;
}) {
  const { t, language } = useHostTranslation();
  const defaults = useSettingsDefaults();
  const [sectionToolbar, setSectionToolbar] = useState<HTMLSpanElement | null>(null);
  const { page, auxiliary: aux, editing } = model.content;
  const category = page.id,
    settings = editor.value,
    edit = editor.edit,
    busy = editing.pending;
  const extensions = aux.applets ?? [],
    commands = aux.commands ?? [];
  const run = async (work: () => Promise<unknown>) => {
    try {
      await work();
    } catch {
      /* The page controller publishes the operation error. */
    }
  };
  const themeOptions = [
    ...standardThemeIds.map((value) => ({ value, label: t(`appearance.theme.${value}`) })),
    ...(aux.customThemes ?? []),
  ];
  const workspaceThemeOptions = [
    { value: '', label: t('appearance.theme.inherit') },
    ...themeOptions.filter(({ value }) => value !== 'system'),
  ];
  const themeFields = [
    { key: 'theme', label: t('appearance.theme.label') },
    ...workspaceThemeRegions.map((region) => ({
      key: `${region}Theme` as const,
      label: t(`appearance.theme.${region}`),
    })),
  ] as const;
  if (category === 'extension-enablement' && aux.extensionEnablement)
    return (
      <ExtensionEnablementSettings model={aux.extensionEnablement} busy={busy} invoke={invoke} />
    );
  if (page.kind === 'applet')
    return (
      <div
        className="settings-form settings-sections"
        {...(providerTab
          ? settingAnchor(page.id, 'provider:' + providerTab.replace('/', ':'))
          : {})}
      >
        <ProviderSettingsForm
          applet={extensions.find((a) => a.id === page.owner)!}
          invoke={invoke}
          tab={providerTab}
          reset={providerReset}
          toolbarTarget={
            sectionToolbar?.dataset.providerTab === providerTab ? sectionToolbar : providerToolbar
          }
        />
        <AppletSettingsForm
          defaultStartupDelaySeconds={defaults.extensions[page.owner!]?.startupDelaySeconds}
          tab={appletTab}
          onSectionToolbar={setSectionToolbar}
          mcpModules={aux.appletMcpModules}
          mcpNotice={aux.mcpIntegrationNotice}
          openMcpIntegration={() => invoke('openMcpIntegration')}
          applet={extensions.find((a) => a.id === page.owner)!}
          settings={settings}
          onChange={edit}
          commonFields={
            !page.collection && aux.updates?.supported !== false && (
              <AppletUpdateSource
                extension={extensions.find((a) => a.id === page.owner)!}
                settings={settings}
                edit={edit}
              />
            )
          }
          onListCommit={async (key, value, before) =>
            throwOperationIssue(
              (await invoke('replaceAppletList', [
                key,
                value,
                before,
              ])) as void | OperationIssueResponse,
            )
          }
          onListOpen={(key, id) => invoke('openAppletListItem', [key, id])}
        />
      </div>
    );
  if (category === 'about')
    return (
      <AboutSettings settings={settings} edit={edit} auxiliary={aux} busy={busy} invoke={invoke} />
    );
  if (category === 'tray')
    return (
      <SettingsMcpScope itemId={settingsItemId('tray', 'trayMenu')}>
        <TraySettings
          settings={settings}
          extensions={extensions}
          commands={commands}
          onChange={edit}
        />
      </SettingsMcpScope>
    );
  if (category === 'tts')
    return (
      <TtsSettingsForm
        generationUnavailable={!!aux.generationAiNotice}
        editor={editor}
        auxiliary={aux.tts}
        requestJson={aux.generationPreviewJson}
        invoke={invoke}
        busy={busy}
      />
    );
  if (category === 'image-ai')
    return (
      <ImageAiSettingsForm
        generationUnavailable={!!aux.generationAiNotice}
        editor={editor}
        auxiliary={aux.imageAi}
        requestJson={aux.generationPreviewJson}
        invoke={invoke}
        busy={busy}
      />
    );
  if (category === 'ai')
    return (
      <AiSettingsForm
        generationUnavailable={!!aux.generationAiNotice}
        editor={editor}
        auxiliary={aux.ai}
        requestJson={aux.generationPreviewJson}
        invoke={invoke}
        busy={busy}
      />
    );
  if (category === 'titlebar')
    return <TitlebarSettings editor={editor} commands={commands} busy={busy} />;
  if (category === 'ribbon')
    return (
      <SettingsMcpScope itemId={settingsItemId('ribbon', 'ribbon')}>
        <RibbonSettings
          settings={settings}
          extensions={extensions}
          commands={commands}
          onEdit={(operation, before) => invoke('editRibbon', [operation, before])}
          onChange={edit}
          busy={busy}
        />
      </SettingsMcpScope>
    );
  if (category === 'notifications')
    return (
      <NotificationSettings
        generationNotice={aux.generationAiNotice}
        showSpeechSettings={model.content.navigation.some((entry) => entry.id === 'tts')}
        onOpenGenerationAi={() => navigateAction({ action: 'openGenerationAi' })}
        editor={editor}
        types={aux.notificationTypes ?? []}
        auxiliary={aux.notificationSpeech}
        soundState={aux.notificationSound}
        invoke={invoke}
        busy={busy}
        select={select}
        onOpenCenter={onOpenNotificationCenter}
      />
    );
  const notice = aux.mcpIntegrationNotice && <p role="status">{t(aux.mcpIntegrationNotice)}</p>;
  if (category === 'ai-tools') {
    const client = aiToolForItem(model.content.move?.itemId);
    return (
      <div role="tabpanel" id={`ai-tools-panel-${client}`} aria-labelledby={`ai-tools-tab-${client}`}>
        {notice || <McpReceiverSettings key={client} receiver={client} state={aux.automation}
          onOpenTools={() => select('mcp-tools')} />}
      </div>
    );
  }
  if (category === 'mcp-server')
    return notice || <McpReceiverSettings receiver="mcp" state={aux.automation}
      onOpenTools={() => select('mcp-tools')} />;
  if (category === 'mcp-tools')
    return notice || (
      <McpToolModulesSettings
        state={aux.automation}
        error={aux.mcpToolModules?.error}
        busy={busy}
      />
    );
  return (
    <div className="settings-layout">
      <div className="settings-form settings-sections">
        {category === 'statusbar' && (
          <SettingsSection title={t('settings.sections.behavior')}>
            <SettingRow pageId={category} itemKey="showStatusBar">
              <Toggle
                label={t('statusbar.visible.label')}
                checked={settings.host.showStatusBar}
                disabled={busy}
                onChange={(showStatusBar) =>
                  edit({ ...settings, host: { ...settings.host, showStatusBar } })
                }
              />
            </SettingRow>
          </SettingsSection>
        )}
        {(category === 'command-triggers' || isCommandTriggerKind(category)) && (
          <SettingsActions {...settingAnchor(category, 'bindings')}>
            <PageNavigationLink
              kind="page"
              icon={category === 'command-triggers' ? 'command-center' : 'gesture-assignments'}
              label={
                isCommandTriggerKind(category)
                  ? t('management.assignmentSearch', {
                      method: t(assignmentMethodTitles[category]),
                    })
                  : t('management.openCommands')
              }
              onOpen={() => navigateAction({ action: 'openAssignments', destinationPageId: category })}
            >
              {t(
                category === 'command-triggers'
                  ? 'management.openCommands'
                  : 'management.openAssignments',
              )}
            </PageNavigationLink>
          </SettingsActions>
        )}
        {category === 'command-triggers' && (
          <InputBrowserOptions
            settings={settings}
            defaultBrowsers={defaults.commandTriggerOptions?.browsers}
            onChange={edit}
          />
        )}
        {(category === 'gestures' || category === 'touchpad-gestures') && (
          <GesturesEditor
            touchpad={
              category === 'touchpad-gestures' ? { snapshot: aux.touchpad, invoke } : undefined
            }
            settings={settings}
            onChange={edit}
          />
        )}
        {category === 'shortcuts' && <ShortcutsEditor settings={settings} onChange={edit} />}
        {category === 'appearance' && (
          <>
            <SettingsSection
              title={t('appearance.section')}
              data-testid="appearance-common-settings"
            >
              <SettingRow pageId={category} itemKey="language">
                <select
                  data-testid="host-language"
                  aria-label={t('language.label')}
                  value={settings.host.language}
                  onChange={(e) =>
                    edit({
                      ...settings,
                      host: {
                        ...settings.host,
                        language: e.target.value as Settings['host']['language'],
                      },
                    })
                  }
                >
                  {!isHostLanguage(settings.host.language) && (
                    <option value={settings.host.language} disabled>
                      {t('language.unavailable', {
                        language: hostLanguageName(settings.host.language),
                      })}
                    </option>
                  )}
                  {hostLanguages.map((value) => (
                    <option key={value} value={value}>
                      {hostLanguageName(value)}
                    </option>
                  ))}
                </select>
              </SettingRow>
              {themeFields.map(({ key, label }) => {
                const global = key === 'theme';
                const options = global ? themeOptions : workspaceThemeOptions;
                const saved = settings.host[key];
                const selected = options.find(({ value }) => themeKey(value) === themeKey(saved));
                return (
                  <SettingRow
                    key={key}
                    pageId={category}
                    itemKey={key}
                    information={
                      global ? (
                        <SettingsDescriptionIcon
                          title={label}
                          description={t('appearance.theme.description')}
                          action={{
                            label: t('appearance.theme.openFolder'),
                            onClick: () => void run(() => invoke('openThemeDirectory')),
                          }}
                        />
                      ) : undefined
                    }
                  >
                    <select
                      aria-label={label}
                      value={selected?.value ?? saved}
                      onChange={(e) =>
                        edit({ ...settings, host: { ...settings.host, [key]: e.target.value } })
                      }
                    >
                      {!selected && (
                        <option value={saved} disabled>
                          {t(
                            global
                              ? 'appearance.theme.unavailable'
                              : 'appearance.theme.unavailableWorkspace',
                            { name: saved },
                          )}
                        </option>
                      )}
                      {options.map(({ value, label }) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </SettingRow>
                );
              })}
              <SettingRow pageId={category} itemKey="zoomFactor">
                <select
                  aria-label={t('appearance.zoom.label')}
                  value={settings.host.zoomFactor}
                  onChange={(e) =>
                    edit({
                      ...settings,
                      host: { ...settings.host, zoomFactor: Number(e.target.value) },
                    })
                  }
                >
                  {!displayZoomChoices.includes(settings.host.zoomFactor) && (
                    <option value={settings.host.zoomFactor}>
                      {displayZoomLabel(settings.host.zoomFactor)}
                    </option>
                  )}
                  {displayZoomChoices.map((factor) => (
                    <option key={factor} value={factor}>
                      {displayZoomLabel(factor)}
                    </option>
                  ))}
                </select>
              </SettingRow>
              {displayFontKeys.map((key) => {
                const withFont = (value: string) => ({
                  ...settings,
                  host: { ...settings.host, [key]: value },
                });
                return (
                  <SettingRow
                    key={key}
                    pageId={category}
                    itemKey={key}
                    resettable={{
                      value: settings.host[key],
                      defaultValue: defaults.host[key],
                      defaultLabel: t('appearance.fonts.default'),
                      onReset: () => edit(withFont(defaults.host[key])),
                    }}
                  >
                    <SettingsFontPicker
                      title={t(`appearance.fonts.${key}.label`)}
                      value={settings.host[key]}
                      monospace={key === 'monospaceFontFamily'}
                      disabled={busy}
                      listFonts={() => invoke('listFonts') as Promise<InstalledFontFamily[]>}
                      onSelect={(value) => editor.apply(withFont(value))}
                    />
                  </SettingRow>
                );
              })}
              <SettingRow pageId={category} itemKey="accentColor">
                <AccentColorPicker
                  value={settings.host.accentColor}
                  custom={{
                    dark: settings.host.customAccentDark,
                    light: settings.host.customAccentLight,
                  }}
                  onChange={(accentColor) =>
                    edit({ ...settings, host: { ...settings.host, accentColor } })
                  }
                  onCustomChange={(tone, color) =>
                    edit({
                      ...settings,
                      host: {
                        ...settings.host,
                        [tone === 'dark' ? 'customAccentDark' : 'customAccentLight']: color,
                      },
                    })
                  }
                />
              </SettingRow>
              <SettingRow pageId={category} itemKey="showHints">
                <Toggle
                  label={t('appearance.hints.label')}
                  checked={settings.host.showHints}
                  onChange={(showHints) =>
                    edit({ ...settings, host: { ...settings.host, showHints } })
                  }
                />
              </SettingRow>
              <SettingRow pageId={category} itemKey="overlayBackground">
                <select
                  aria-label={t('appearance.overlayBackground.label')}
                  value={settings.host.overlayBackground}
                  onChange={(event) =>
                    edit({
                      ...settings,
                      host: {
                        ...settings.host,
                        overlayBackground: event.target.value as
                          'blur' | 'transparent' | 'translucent',
                      },
                    })
                  }
                >
                  <option value="transparent">
                    {t('appearance.overlayBackground.transparent')}
                  </option>
                  <option value="translucent">
                    {t('appearance.overlayBackground.translucent')}
                  </option>
                  <option value="blur">{t('appearance.overlayBackground.blur')}</option>
                </select>
              </SettingRow>
              <SettingRow pageId={category} itemKey="overlayShadow">
                <Toggle
                  label={t('appearance.overlayShadow.label')}
                  checked={settings.host.overlayShadow}
                  onChange={(overlayShadow) =>
                    edit({ ...settings, host: { ...settings.host, overlayShadow } })
                  }
                />
              </SettingRow>
            </SettingsSection>
          </>
        )}

        {category === 'sound' && (
          <>
            {(['speech', 'notification'] as const).map((kind) => {
              const enabled =
                kind === 'speech' ? 'speechPlaybackEnabled' : 'notificationSoundEnabled';
              const volume = kind === 'speech' ? 'speechPlaybackVolume' : 'notificationSoundVolume';
              return (
                <SettingsSection key={kind} title={t(`sound.${kind}.section`)}>
                  <SettingRow pageId={category} itemKey={enabled}>
                    <Toggle
                      label={t(`sound.${kind}.enabled`)}
                      checked={settings.host[enabled]}
                      onChange={(value) =>
                        edit({ ...settings, host: { ...settings.host, [enabled]: value } })
                      }
                    />
                  </SettingRow>
                  <SettingRow pageId={category} itemKey={volume}>
                    <SettingsSlider
                      label={t(`sound.${kind}.volume`)}
                      min={0}
                      max={100}
                      value={settings.host[volume]}
                      formatValue={(value) => t('sound.volumeValue', { value })}
                      onCommit={(value) =>
                        edit({ ...settings, host: { ...settings.host, [volume]: value } })
                      }
                    />
                  </SettingRow>
                  {kind === 'notification' && (
                    <SettingRow pageId={category} itemKey="notificationSoundMode">
                      <select
                        aria-label={t('sound.notification.mode')}
                        value={settings.host.notificationSoundMode}
                        onChange={(event) =>
                          edit({
                            ...settings,
                            host: {
                              ...settings.host,
                              notificationSoundMode: event.currentTarget
                                .value as Settings['host']['notificationSoundMode'],
                            },
                          })
                        }
                      >
                        <option value="queued">{t('sound.notification.queued')}</option>
                        <option value="overlay">{t('sound.notification.overlay')}</option>
                      </select>
                    </SettingRow>
                  )}
                </SettingsSection>
              );
            })}
            <SettingsSection title={t('sound.audit.section')}>
              <SettingRow
                pageId={category}
                itemKey="recordSpeechText"
                description={<DescriptionText text={t('sound.audit.recordTextDescription')} />}
              >
                <Toggle
                  label={t('sound.audit.recordText')}
                  checked={settings.host.recordSpeechText}
                  onChange={(recordSpeechText) =>
                    edit({ ...settings, host: { ...settings.host, recordSpeechText } })
                  }
                />
              </SettingRow>
            </SettingsSection>
          </>
        )}

        {category === 'windows-desktop' && windowsDesktopSections.map(({ title, keys }) => (
          <SettingsSection key={title} title={t(title)}>
            {keys.map((key) => {
              const { title: label, description } = hostSettingItem(category, key, language);
              return (
                <SettingRow
                  key={key}
                  pageId={category}
                  itemKey={key}
                  description={description && <DescriptionText text={description} />}
                >
                  {key === 'desktopAutoLockEnabled' ? (
                    <Toggle
                      label={label}
                      checked={settings.host[key]}
                      disabled={busy}
                      onChange={(value) =>
                        edit({ ...settings, host: { ...settings.host, [key]: value } })
                      }
                    />
                  ) : (
                    <SettingsInput
                      type="number"
                      min={1}
                      max={key === 'desktopDisplayOffSeconds' ? 3600 : 1440}
                      step={1}
                      disabled={busy}
                      aria-label={label}
                      value={settings.host[key]}
                      onChange={(e) =>
                        edit({
                          ...settings,
                          host: { ...settings.host, [key]: numberInput(e.target.value) },
                        })
                      }
                    />
                  )}
                </SettingRow>
              );
            })}
          </SettingsSection>
        ))}
        {category === 'general' && (
          <>
            <SettingsSection title={t('general.window.section')}>
              <SettingRow
                pageId={category}
                itemKey="startPage"
                description={
                  aux.startPages?.some((option) => option.value === settings.host.startPage)
                    ? undefined
                    : t('general.startPage.unavailableDescription')
                }
              >
                <select
                  aria-label={t('general.startPage.label')}
                  value={settings.host.startPage}
                  disabled={busy}
                  onChange={(event) =>
                    edit({
                      ...settings,
                      host: {
                        ...settings.host,
                        startPage: event.target.value as Settings['host']['startPage'],
                      },
                    })
                  }
                >
                  {!aux.startPages?.some((option) => option.value === settings.host.startPage) && (
                    <option value={settings.host.startPage} disabled>
                      {t('general.startPage.unavailable', { page: settings.host.startPage })}
                    </option>
                  )}
                  {(aux.startPages ?? []).map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </SettingRow>
              {(['windowCloseAction', 'startupWindowDisplay'] as const).map((key) => {
                const item = hostSettingItem(category, key, language);
                return (
                  <SettingRow key={key} pageId={category} itemKey={key}>
                    <select
                      aria-label={item.title}
                      value={settings.host[key]}
                      disabled={busy}
                      onChange={(event) =>
                        edit({ ...settings, host: { ...settings.host, [key]: event.target.value } })
                      }
                    >
                      {item.definition?.options?.map(({ value, label }) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </SettingRow>
                );
              })}
              <SettingRow pageId={category} itemKey="logFileRetentionCount">
                <SettingsInput
                  type="number"
                  min={0}
                  step={1}
                  disabled={busy}
                  aria-label={t('logs.retention.label')}
                  value={settings.host.logFileRetentionCount}
                  onChange={(event) =>
                    edit({
                      ...settings,
                      host: {
                        ...settings.host,
                        logFileRetentionCount: numberInput(event.target.value),
                      },
                    })
                  }
                />
              </SettingRow>
            </SettingsSection>
            <CacheSettings settings={settings} edit={edit} busy={busy} invoke={invoke} />
          </>
        )}
      </div>
    </div>
  );
}
