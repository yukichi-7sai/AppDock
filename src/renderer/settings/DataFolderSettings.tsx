import { useId, useState } from 'react';
import {
  dataFolderModes,
  type DataFolderInfo,
  type DataFolderMode,
  type DataFolderPlan,
} from '../../shared/data-folder';
import type { SettingsPageAuxiliary } from '../../shared/settings-page';
import { useHostTranslation } from '../HostTranslation';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { SettingsActions, SettingsField, SettingsSection } from '../settings-ui/SettingsSections';
import { settingAnchor } from '../settings-ui/setting-anchor';
import './data-folder-settings.css';

type Invoke = (name: string, args?: unknown[]) => Promise<unknown>;

function folderModeKey(mode: DataFolderMode, platform: string) {
  return platform !== 'win32' && mode !== 'custom'
    ? 'dataFolder.mode.default'
    : `dataFolder.mode.${mode}` as const;
}

function DataFolderDialog({
  current,
  platform,
  invoke,
  close,
}: {
  current: DataFolderInfo;
  platform: string;
  invoke: Invoke;
  close(): void;
}) {
  const { t } = useHostTranslation();
  const group = useId();
  const [mode, setMode] = useState(current.mode);
  const [plan, setPlan] = useState<DataFolderPlan | null>(null);
  const [existingChoice, setExistingChoice] = useState<'use' | 'overwrite' | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const prepare = async (selected: DataFolderMode) => {
    setPlan(null);
    setExistingChoice(null);
    setError('');
    setChecking(true);
    try {
      setPlan((await invoke('prepareDataFolder', [selected])) as DataFolderPlan | null);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('dataFolder.unavailable'));
    } finally {
      setChecking(false);
    }
  };
  const select = (selected: DataFolderMode) => {
    setMode(selected);
    setPlan(null);
    setExistingChoice(null);
    setError('');
    if (selected !== 'custom' && selected !== current.mode) void prepare(selected);
  };
  const action = plan?.action === 'use' ? existingChoice : plan?.action;
  return (
    <SettingsDialog
      title={t('dataFolder.change')}
      className="data-folder-dialog"
      onClose={close}
      error={error}
      valid={!!action && !checking && !(action === 'same' && current.mode === mode)}
      applyLabel={t(`dataFolder.apply.${action ?? 'same'}`)}
      applyAppearance={action === 'overwrite' ? 'destructive' : 'primary'}
      closeAfterApply={false}
      onApply={async () => {
        if (!plan || !action) return;
        const args = existingChoice ? [plan.id, existingChoice] : [plan.id];
        if (await invoke('switchDataFolder', args)) close();
      }}
    >
      <fieldset className="data-folder-options" disabled={checking}>
        <legend>{t('dataFolder.location')}</legend>
        {dataFolderModes(platform).map((option) => (
          <label key={option}>
            <input
              type="radio"
              name={group}
              checked={mode === option}
              value={option}
              data-initial-focus={option === current.mode || undefined}
              onChange={() => select(option)}
            />
            {t(folderModeKey(option, platform))}
          </label>
        ))}
        {mode === 'custom' && (
          <button type="button" onClick={() => void prepare('custom')}>
            {t('dataFolder.choose')}
          </button>
        )}
      </fieldset>
      <div className="data-folder-preview" aria-live="polite">
        <strong>{t('dataFolder.current')}</strong>
        <span>{current.path}</span>
        {plan && (
          <>
            <strong>{t('dataFolder.destination')}</strong>
            <span>{plan.path}</span>
            {plan.action !== 'use' && <p>{t(`dataFolder.explain.${plan.action}`)}</p>}
          </>
        )}
      </div>
      {plan?.action === 'use' && (
        <fieldset className="data-folder-options">
          <legend>{t('dataFolder.existing')}</legend>
          {(['use', 'overwrite'] as const).map((option) => (
            <label key={option}>
              <input
                type="radio"
                name={group + '-existing'}
                checked={existingChoice === option}
                onChange={() => setExistingChoice(option)}
              />
              {t(`dataFolder.choice.${option}`)}
            </label>
          ))}
          <div className="data-folder-preview" aria-live="polite">
            {existingChoice && <p>{t(`dataFolder.explain.${existingChoice}`)}</p>}
            {existingChoice === 'overwrite' && (
              <>
                <strong>{t('dataFolder.backup')}</strong>
                <span>{plan.backupPath}</span>
              </>
            )}
          </div>
        </fieldset>
      )}
    </SettingsDialog>
  );
}

export function DataFolderSettings({
  auxiliary,
  busy,
  invoke,
}: {
  auxiliary: SettingsPageAuxiliary;
  busy: boolean;
  invoke: Invoke;
}) {
  const { t } = useHostTranslation();
  const platform = auxiliary.runtime?.platform ?? 'win32';
  const [changing, setChanging] = useState(false);
  const { dataFolder, settingsHealth: health, settingsFiles: files = [] } = auxiliary;
  const blocked = busy || health?.busy;
  const affectedFiles = files.filter((file) => file.recovered || file.errors.length > 0);
  const errors = health?.errors.length
    ? health.errors
    : affectedFiles.flatMap((file) => file.errors);
  const run = (action: string, args?: unknown[]) =>
    void invoke(action, args).catch(() => {
      // The settings page controller presents operation errors.
    });
  return (
    <SettingsSection title={t('general.files.title')} {...settingAnchor('about', 'settingsFile')}>
      <div role="status" className={errors.length ? undefined : 'sr-only'}>
        {errors.join(' ')}
      </div>
      {dataFolder && (
        <SettingsField
          title={t('dataFolder.title')}
          description={t('dataFolder.scope')}
          hint={t(platform === 'win32' ? 'dataFolder.hint' : 'dataFolder.userHint')}
        >
          <span>{t(folderModeKey(dataFolder.mode, platform))}</span>
          <span className="data-folder-path">{dataFolder.path}</span>
          <SettingsActions>
            <button
              type="button"
              disabled={blocked || !dataFolder.canChange}
              onClick={() => setChanging(true)}
            >
              {t('dataFolder.change')}
            </button>
            <button type="button" onClick={() => run('openSettingsDirectory')}>
              {t('general.files.open')}
            </button>
          </SettingsActions>
        </SettingsField>
      )}
      {affectedFiles.map((file) => (
        <SettingsField
          key={file.scope}
          title={t(`general.files.${file.scope}`)}
          description={t(`dataFolder.scope.${file.scope}`)}
        >
          <span className="data-folder-path">{file.path}</span>
          {file.recovered && (
            <>
              <span>{t('general.files.continuing')}</span>
              <SettingsActions>
                {file.canRestore && (
                  <button
                    type="button"
                    disabled={blocked}
                    onClick={() => run('restoreScopedSettings', [file.scope])}
                  >
                    {t('general.files.restore')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={blocked}
                  onClick={() => run('initializeScopedSettings', [file.scope])}
                >
                  {t('recovery.initialize')}
                </button>
              </SettingsActions>
            </>
          )}
        </SettingsField>
      ))}
      {changing && dataFolder && (
        <DataFolderDialog
          platform={platform}
          current={dataFolder}
          invoke={invoke}
          close={() => setChanging(false)}
        />
      )}
    </SettingsSection>
  );
}
