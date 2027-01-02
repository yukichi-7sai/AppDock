import { useHostTranslation } from '../HostTranslation';
import type { Settings } from '../../shared/contracts';
import type { SettingsPageAuxiliary } from '../../shared/settings-page';
import { hostSettingItem } from '../../shared/settings-catalog';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { SettingsSection, SettingsField, SettingsActions } from '../settings-ui/SettingsSections';
import { SettingsStatusLabels } from '../settings-ui/SettingsStatusLabels';
import { SettingsInput, numberInput } from '../settings-ui/SettingsInput';
import { Toggle } from '../settings-ui/Toggle';
import { SettingRow } from './SettingRow';
import { DataFolderSettings } from './DataFolderSettings';
import { useSettingsDefaults } from './settings-defaults-context';
import { graphicsBackends, type GraphicsBackend } from '../../shared/graphics';

export function AboutSystemSettings({
  settings,
  edit,
  auxiliary: aux,
  busy,
  invoke,
}: {
  settings: Settings;
  edit(value: Settings): void | Promise<boolean>;
  auxiliary: SettingsPageAuxiliary;
  busy: boolean;
  invoke(name: string, args?: unknown[]): Promise<unknown>;
}) {
  const { t, language } = useHostTranslation();
  const defaults = useSettingsDefaults().host;
  const category = 'about';
  const launch = aux.launch!;
  const windows = aux.runtime?.platform === 'win32';
  const needsOperationsSetup =
    settings.host.runAsAdministrator && (!launch.operationsRegistered || launch.taskElevated);
  const needsOperationsRestart =
    (launch.operationsRequested !== undefined &&
      launch.operationsRequested !== settings.host.runAsAdministrator) ||
    (settings.host.runAsAdministrator && launch.operationsRegistered && !launch.operationsRunning);
  const run = async (work: () => Promise<unknown>) => {
    try {
      await work();
    } catch {
      /* The page controller publishes operation errors. */
    }
  };
  return (
    <>
      <SettingsSection
        title={t('general.startup.section')}
        data-testid="about-startup-settings"
        hint={windows ? t('general.startup.hint') : undefined}
      >
        {windows && (
          <>
            <SettingsField
              title={t('general.launch.statusTitle')}
              {...settingAnchor(category, 'launch')}
              error={launch.error}
              refreshable={{
                disabled: !launch.supported || busy,
                onRefresh: async () => {
                  const state = (await invoke(
                    'refreshLaunchState',
                  )) as SettingsPageAuxiliary['launch'];
                  if (state?.error) throw Error(state.error);
                },
              }}
            >
              <SettingsStatusLabels
                labels={
                  launch.supported
                    ? [
                        t('general.launch.hostStatus', {
                          value: t(
                            launch.elevated ? 'general.launch.elevated' : 'general.launch.normal',
                          ),
                        }),
                        t('general.launch.operationsStatus', {
                          value: t(
                            launch.operationsRunning
                              ? 'general.launch.operationsRunning'
                              : 'general.launch.operationsStopped',
                          ),
                        }),
                        t('general.launch.registrationStatus', {
                          value: t(
                            launch.registered
                              ? launch.taskElevated
                                ? 'general.launch.registeredElevated'
                                : 'general.launch.registeredNormal'
                              : 'general.launch.notRegistered',
                          ),
                        }),
                      ]
                    : [t('general.launch.unsupported')]
                }
              />
              {aux.settingsHealth?.launchRecovery && (
                <SettingsActions>
                  <button
                    type="button"
                    disabled={busy || aux.settingsHealth.busy}
                    onClick={() => void run(() => invoke('recoverLaunchSettings'))}
                  >
                    {t('general.files.recoverLaunch')}
                  </button>
                </SettingsActions>
              )}
            </SettingsField>
            <SettingRow pageId={category} itemKey="startAtLogon">
              <Toggle
                label={t('general.startAtLogon.label')}
                checked={settings.host.startAtLogon}
                disabled={!launch.supported}
                onChange={(v) => edit({ ...settings, host: { ...settings.host, startAtLogon: v } })}
              />
            </SettingRow>
            <SettingRow pageId={category} itemKey="runAsAdministrator">
              <Toggle
                label={t('general.runAsAdministrator.label')}
                checked={settings.host.runAsAdministrator}
                disabled={!launch.supported}
                onChange={(v) =>
                  edit({ ...settings, host: { ...settings.host, runAsAdministrator: v } })
                }
              />
            </SettingRow>
          </>
        )}
        <SettingRow pageId={category} itemKey="hardwareAcceleration">
          <Toggle
            label={hostSettingItem(category, 'hardwareAcceleration', language).title}
            checked={settings.host.hardwareAcceleration}
            onChange={(hardwareAcceleration) =>
              edit({ ...settings, host: { ...settings.host, hardwareAcceleration } })
            }
          />
        </SettingRow>
        <SettingRow
          pageId={category}
          itemKey="graphicsBackend"
          resettable={{
            value: settings.host.graphicsBackend,
            defaultValue: defaults.graphicsBackend,
            disabled: busy || !settings.host.hardwareAcceleration,
            onReset: () =>
              edit({
                ...settings,
                host: { ...settings.host, graphicsBackend: defaults.graphicsBackend },
              }),
          }}
        >
          <select
            aria-label={t('graphics.backend.label')}
            value={settings.host.graphicsBackend}
            disabled={!settings.host.hardwareAcceleration || busy}
            onChange={(event) =>
              edit({
                ...settings,
                host: { ...settings.host, graphicsBackend: event.target.value as GraphicsBackend },
              })
            }
          >
            {graphicsBackends.map((value) => (
              <option key={value} value={value}>
                {t(`graphics.backend.${value}`)}
              </option>
            ))}
          </select>
        </SettingRow>
        {windows && (needsOperationsSetup || launch.elevated || needsOperationsRestart) && (
          <SettingsField title={t('general.launch.label')}>
            {needsOperationsSetup && (
              <SettingsActions>
                <button
                  disabled={!launch.supported || busy}
                  onClick={() => void run(() => invoke('configureAdministratorOperations'))}
                >
                  {t('general.launch.configureOperations')}
                </button>
              </SettingsActions>
            )}
            {launch.elevated && <p>{t('general.launch.normalRestartRequired')}</p>}
            {needsOperationsRestart && <p>{t('general.launch.operationsRestartRequired')}</p>}
          </SettingsField>
        )}
      </SettingsSection>
      <DataFolderSettings auxiliary={aux} busy={busy} invoke={invoke} />
    </>
  );
}

export function AboutAdvancedSettings({
  settings,
  edit,
  busy,
}: {
  settings: Settings;
  edit(value: Settings): void | Promise<boolean>;
  busy: boolean;
}) {
  const { t } = useHostTranslation();
  const defaults = useSettingsDefaults().host;
  const category = 'about';
  return (
    <SettingsSection title={t('about.advanced.section')} data-testid="file-watch-settings">
      {(
        [
          ['auditLogMasking', 'logs.auditMasking'],
          ['httpErrorLogMasking', 'logs.httpErrorMasking'],
        ] as const
      ).map(([key, textKey]) => (
        <SettingRow key={key} pageId={category} itemKey={key} warning={t(`${textKey}.warning`)}>
          <Toggle
            label={t(`${textKey}.label`)}
            checked={settings.host[key]}
            disabled={busy}
            onChange={(checked) =>
              edit({ ...settings, host: { ...settings.host, [key]: checked } })
            }
          />
        </SettingRow>
      ))}
      <SettingRow pageId={category} itemKey="fileWatchAssistanceEnabled">
        <Toggle
          label={t('general.fileWatch.enabled')}
          checked={settings.host.fileWatchAssistanceEnabled}
          onChange={(checked) =>
            edit({
              ...settings,
              host: { ...settings.host, fileWatchAssistanceEnabled: checked },
            })
          }
        />
      </SettingRow>
      <SettingRow
        pageId={category}
        itemKey="fileWatchAssistanceIntervalSeconds"
        resettable={{
          value: settings.host.fileWatchAssistanceIntervalSeconds,
          defaultValue: defaults.fileWatchAssistanceIntervalSeconds,
          onReset: () =>
            edit({
              ...settings,
              host: {
                ...settings.host,
                fileWatchAssistanceIntervalSeconds: defaults.fileWatchAssistanceIntervalSeconds,
              },
            }),
        }}
      >
        <SettingsInput
          aria-label={t('general.fileWatch.interval')}
          type="number"
          min={2}
          step="any"
          disabled={busy || !settings.host.fileWatchAssistanceEnabled}
          value={settings.host.fileWatchAssistanceIntervalSeconds}
          onChange={(event) =>
            edit({
              ...settings,
              host: {
                ...settings.host,
                fileWatchAssistanceIntervalSeconds: numberInput(event.target.value),
              },
            })
          }
        />
      </SettingRow>
    </SettingsSection>
  );
}
