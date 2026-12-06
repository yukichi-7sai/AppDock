import { useEffect, useState } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { useSettingsControls } from './api';
import { SettingsActions } from './SettingsSections';
import { SettingsTableControls, SettingsListLayout } from './SettingsListTable';
import { ActionButton } from '../ui/controls/ActionButton';
import { SettingsDialog } from './SettingsModal';
import { SettingsTextarea } from './SettingsInput';
import { useSettingsFeedback } from './SettingsStatus';
type Job = {
  jobId: string;
  toolName: string;
  state: string;
  retained: boolean;
  saveRequired: boolean;
  error?: { message: string };
};
/** Recovery belongs to the host and remains usable while the provider is stopped. */
export function ProviderRecovery({
  owner,
  invoke,
}: {
  owner: string;
  invoke(name: string, args?: unknown[]): Promise<unknown>;
}) {
  const { t } = useHostTranslation(),
    controls = useSettingsControls();
  const [jobs, setJobs] = useState<Job[]>([]),
    [result, setResult] = useState<{ id: string; value: unknown }>(),
    [remove, setRemove] = useState<Job>(),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const load = async () => {
    try {
      setJobs((await invoke('providerRecovery', ['list'])) as Job[]);
    } catch (reason) {
      setError((reason as Error).message);
    }
  };
  useEffect(() => {
    let current = true;
    const update = () => {
      if (current) void load();
    };
    update();
    const release = controls.onChanged(update);
    return () => {
      current = false;
      release();
    };
  }, [owner]);
  useSettingsFeedback({ error, message });
  const run = async (action: string, id: string) => {
    try {
      setError('');
      const value = (await invoke('providerRecovery', [action, id])) as
        | { saved?: boolean }
        | undefined;
      if (action === 'get') setResult({ id, value });
      if (action === 'export' && value?.saved) setMessage(t('services.providers.exported'));
      await load();
    } catch (reason) {
      setError((reason as Error).message);
      throw reason;
    }
  };
  return (
    <>
      <SettingsListLayout
        title={t('services.providers.recovery')}
        frame={{
          description: t('services.providers.recoveryHint'),
          count: (
            <span role="status">
              {t('settings.settingsListTable.unlimitedCount', { count: jobs.length })}
            </span>
          ),
        }}
        toolbar={
          <SettingsTableControls
            title={t('services.providers.recovery')}
            actions={
              <ActionButton onClick={() => void load()}>
                {t('services.providers.refresh')}
              </ActionButton>
            }
          />
        }
      >
        <thead>
          <tr>
            <th>{t('services.providers.job')}</th>
            <th>{t('services.providers.state')}</th>
            <th>{t('services.providers.actions')}</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => (
            <tr key={job.jobId}>
              <td>
                {job.toolName}
                <small>{job.jobId}</small>
              </td>
              <td>
                {t(('services.providers.state.' + job.state) as Parameters<typeof t>[0])}
                {job.saveRequired && ' / ' + t('services.providers.saveRequired')}
                {job.error && <p>{job.error.message}</p>}
              </td>
              <td>
                <SettingsActions>
                  <ActionButton
                    disabled={!job.retained && !job.saveRequired}
                    onClick={() => void run('get', job.jobId).catch(() => {})}
                  >
                    {t('services.providers.view')}
                  </ActionButton>
                  <ActionButton
                    disabled={!job.retained && !job.saveRequired}
                    onClick={() => void run('export', job.jobId).catch(() => {})}
                  >
                    {t('services.providers.export')}
                  </ActionButton>
                  {job.saveRequired && (
                    <ActionButton onClick={() => void run('retry', job.jobId).catch(() => {})}>
                      {t('services.providers.retry')}
                    </ActionButton>
                  )}
                  <ActionButton disabled={job.state === 'running'} onClick={() => setRemove(job)}>
                    {t('services.providers.delete')}
                  </ActionButton>
                </SettingsActions>
              </td>
            </tr>
          ))}
        </tbody>
      </SettingsListLayout>
      {result && (
        <SettingsDialog
          title={t('services.providers.view')}
          onClose={() => setResult(undefined)}
          onApply={async () => setResult(undefined)}
        >
          <SettingsTextarea
            readOnly
            value={JSON.stringify(result.value, null, 2)}
            aria-label={t('services.providers.view')}
          />
        </SettingsDialog>
      )}
      {remove && (
        <SettingsDialog
          title={t('services.providers.delete')}
          onClose={() => setRemove(undefined)}
          onApply={async () => {
            await run('delete', remove.jobId);
            setRemove(undefined);
          }}
          applyAppearance="destructive"
        >
          <p>{t('services.providers.deleteConfirm', { id: remove.jobId })}</p>
        </SettingsDialog>
      )}
    </>
  );
}
