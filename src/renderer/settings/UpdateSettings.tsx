import { useHostTranslation } from '../HostTranslation';
import { useSettingsFeedback } from '../settings-ui/SettingsStatus';
import { hostSettingItem } from '../../shared/settings-catalog';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { SettingsInput, SettingsUrlInput, numberInput } from '../settings-ui/SettingsInput';
import { useSettingsControls } from '../settings-ui/api';
import { useEffect, useState } from 'react';
import type { Settings, ExtensionSnapshot, UpdateState } from '../../shared/contracts';
import { useSettingsDefaults } from './settings-defaults-context';
import { UpdateCheckTime } from '../settings-ui/VersionCheck';
import {
  SettingsSection,
  SettingsField,
  SettingsActions,
  SettingsContent,
} from '../settings-ui/SettingsSections';
import { AdaptiveToolbarLabel } from '../ui/page/AdaptiveToolbar';
import { Icon } from '../Icon';
import { ActionButton } from '../ui/controls/ActionButton';
import { Toggle } from '../settings-ui/Toggle';

export function UpdateActions({
  appletCount,
  embedded = false,
  disabled = false,
}: {
  appletCount: number;
  embedded?: boolean;
  disabled?: boolean;
}) {
  const { t: translate } = useHostTranslation();
  const settingsControls = useSettingsControls();
  const [state, setState] = useState<UpdateState>({ busy: false, phase: '', results: [] });
  const [error, setError] = useState('');
  const checkedAt = state.results
    .map((result) => result.checkedAt)
    .sort()
    .at(-1);
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void settingsControls.snapshot().then((snapshot) => {
        if (alive) setState(snapshot.updates);
      });
    };
    refresh();
    const unsubscribe = settingsControls.onChanged(refresh);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);
  const action = (callback: () => Promise<unknown>) => {
    setError('');
    void callback()
      .then(() => settingsControls.snapshot())
      .then((snapshot) => setState(snapshot.updates))
      .catch((error) => setError(String(error).replace(/^Error: /, '')));
  };
  useSettingsFeedback({ error });
  const allLabel = translate('settings.updateSettings.updateAll');
  const installAll = () =>
    action(() => settingsControls.executeCommand('appdock.updates.installAll'));
  if (embedded) {
    return (
      <div {...settingAnchor('about', 'updateActions')}>
        <ActionButton
          className="update-primary"
          icon
          disabled={state.busy || disabled}
          aria-label={allLabel}
          title={allLabel}
          onClick={installAll}
        >
          <Icon name="download-all" size={16} />
          <AdaptiveToolbarLabel priority={1}>{allLabel}</AdaptiveToolbarLabel>
        </ActionButton>
      </div>
    );
  }
  return (
    <SettingsSection
      {...settingAnchor('about', 'updateActions')}
      title={translate('settings.updateSettings.batch')}
      hint={translate('settings.updateSettings.batchHint')}
    >
      <SettingsActions className="update-actions">
        <button className="update-primary" disabled={state.busy || disabled} onClick={installAll}>
          {allLabel}
        </button>
        <button
          className="text-button"
          disabled={state.busy || disabled || appletCount === 0}
          onClick={() => action(() => settingsControls.installUpdates('applets'))}
        >
          {translate('settings.updateSettings.updateApplets')}
        </button>
      </SettingsActions>
      <SettingsContent className="update-last-checked">
        <UpdateCheckTime checkedAt={checkedAt} />
      </SettingsContent>
    </SettingsSection>
  );
}

export function UpdateSettings({
  settings,
  edit: onChange,
}: {
  settings: Settings;
  edit(next: Settings): void | Promise<boolean>;
}) {
  const { t: translate } = useHostTranslation();
  const defaults = useSettingsDefaults().updates;
  const edit = (change: (next: Settings) => void) => {
    const next = structuredClone(settings);
    change(next);
    return onChange(next);
  };
  return (
    <SettingsSection
      title={translate('settings.updateSettings.settings')}
      hint={translate('settings.updateSettings.settingsHint')}
      {...settingAnchor('about', 'updates')}
      data-testid="update-settings"
    >
      {(
        [
          'checkHostOnAboutOpen',
          'checkHostOnStartup',
          'checkAppletsOnStartup',
          'notifyOnStartup',
        ] as const
      ).map((key) => (
        <SettingsField
          key={key}
          title={hostSettingItem('about', key).title}
          hint={
            key === 'checkHostOnAboutOpen' ? hostSettingItem('about', key).description : undefined
          }
          {...settingAnchor('about', key)}
          data-testid={'update-setting-' + key}
        >
          <Toggle
            label={hostSettingItem('about', key).title}
            checked={settings.updates[key]}
            onChange={(checked) =>
              edit((next) => {
                next.updates[key] = checked;
              })
            }
          />
        </SettingsField>
      ))}
      <SettingsField
        title={hostSettingItem('about', 'startupDelaySeconds').title}
        resettable={{
          value: settings.updates.startupDelaySeconds,
          defaultValue: defaults.startupDelaySeconds,
          onReset: () =>
            edit((next) => {
              next.updates.startupDelaySeconds = defaults.startupDelaySeconds;
            }),
        }}
        hint={translate('settings.updateSettings.delayHint')}
        {...settingAnchor('about', 'startupDelaySeconds')}
        data-testid="update-setting-startupDelaySeconds"
      >
        <SettingsInput
          aria-label={translate('settings.updateSettings.delay')}
          type="number"
          min={0}
          max={3600}
          value={settings.updates.startupDelaySeconds}
          onChange={(event) =>
            edit((next) => {
              next.updates.startupDelaySeconds = numberInput(event.target.value);
            })
          }
        />
      </SettingsField>
    </SettingsSection>
  );
}

export function UpdateDeveloperSettings({
  settings,
  edit: onChange,
}: {
  settings: Settings;
  edit(next: Settings): void | Promise<boolean>;
}) {
  const { t: translate } = useHostTranslation();
  const defaults = useSettingsDefaults().updates;
  const edit = (change: (next: Settings) => void) => {
    const next = structuredClone(settings);
    change(next);
    return onChange(next);
  };
  return (
    <SettingsSection
      title={translate('about.developer.section')}
      collapsible
      data-testid="developer-settings"
    >
      <SettingsField
        title={translate('settings.updateSettings.hostSource')}
        resettable={{
          value: settings.updates.hostSource,
          defaultValue: defaults.hostSource,
          onReset: () =>
            edit((next) => {
              next.updates.hostSource = defaults.hostSource;
            }),
        }}
        hint={hostSettingItem('about', 'hostSource').description}
        {...settingAnchor('about', 'hostSource')}
        data-testid="update-setting-hostSource"
      >
        <SettingsUrlInput
          aria-label={translate('settings.updateSettings.hostSource')}
          value={settings.updates.hostSource}
          onChange={(event) =>
            edit((next) => {
              next.updates.hostSource = event.target.value;
            })
          }
          placeholder={translate('settings.updateSettings.sourcePlaceholder')}
        />
      </SettingsField>
      <SettingsField
        title={hostSettingItem('about', 'allowSameVersion').title}
        {...settingAnchor('about', 'allowSameVersion')}
        data-testid="update-setting-allowSameVersion"
      >
        <Toggle
          label={hostSettingItem('about', 'allowSameVersion').title}
          checked={settings.updates.allowSameVersion}
          onChange={(checked) =>
            edit((next) => {
              next.updates.allowSameVersion = checked;
            })
          }
        />
      </SettingsField>
      <SettingsField
        title={hostSettingItem('about', 'debugLogging').title}
        hint={hostSettingItem('about', 'debugLogging').description}
        {...settingAnchor('about', 'debugLogging')}
      >
        <Toggle
          label={hostSettingItem('about', 'debugLogging').title}
          checked={settings.host.debugLogging}
          onChange={(checked) =>
            edit((next) => {
              next.host.debugLogging = checked;
            })
          }
        />
      </SettingsField>
    </SettingsSection>
  );
}

export function AppletUpdateSource({
  extension,
  settings,
  edit,
}: {
  extension: ExtensionSnapshot;
  settings: Settings;
  edit(next: Settings): void | Promise<boolean>;
}) {
  const { t: translate } = useHostTranslation();
  const settingsControls = useSettingsControls();
  const source = settings.extensions[extension.id]?.updateSource;
  const configuredSource = useSettingsDefaults().extensions[extension.id]?.updateSource;
  const defaultSource =
    configuredSource ?? (extension.updateRepository ? `github:${extension.updateRepository}` : '');
  const sourceOverride =
    configuredSource !== undefined && source === configuredSource ? undefined : source;
  const change = (value: string | undefined) => {
    const next = structuredClone(settings);
    const entry = next.extensions[extension.id] ?? { enabled: extension.enabled, settings: {} };
    if (value === undefined) delete entry.updateSource;
    else entry.updateSource = value;
    next.extensions[extension.id] = entry;
    return edit(next);
  };
  return (
    <SettingsField
      title={translate('settings.updateSettings.sources')}
      resettable={{
        value: sourceOverride,
        defaultValue: undefined,
        defaultLabel: defaultSource || translate('settings.updateSettings.noDefaultSource'),
        onReset: () => change(undefined),
      }}
      className="applet-update-source"
      description={[
        sourceOverride === undefined
          ? translate('settings.updateSettings.default')
          : source === ''
            ? translate('settings.updateSettings.disabled')
            : translate('settings.updateSettings.custom'),
        defaultSource
          ? translate('settings.updateSettings.defaultSource', { defaultSource })
          : translate('settings.updateSettings.noDefaultSource'),
        translate('settings.updateSettings.disableHint'),
      ].join(' ')}
      {...settingAnchor(`applet:${extension.id}`, 'updateSource')}
      data-testid={'applet-update-source-' + extension.id}
    >
      <SettingsUrlInput
        aria-label={translate('settings.updateSettings.sourceLabel', {
          displayName: extension.displayName,
        })}
        value={source ?? defaultSource}
        placeholder={translate('settings.updateSettings.sourcePlaceholder')}
        onChange={(event) => change(event.target.value)}
      />
    </SettingsField>
  );
}
