import { useId } from 'react';
import {
  type JobCenterRow,
  type JobCleanupCommand,
  jobCommandLabels,
} from '../../shared/job-center';
import { useHostTranslation } from '../HostTranslation';
import { SettingsModal } from '../settings-ui/SettingsModal';
import { ActionButton } from '../ui/controls/ActionButton';
import { buttonGroupProps } from '../ui/item-navigation/ButtonGroupNavigation';
import './job-cleanup-dialog.css';

type CleanupRow = Pick<JobCenterRow,
  'id' | 'title' | 'summary' | 'sourceTitle' | 'createdAt' | 'pending' | 'resumable'
>;

export interface JobCleanupSelection<Row extends CleanupRow = JobCenterRow> {
  confirmation: string;
  entries: { row: Row; command: JobCleanupCommand }[];
  bulk: boolean;
  opener: HTMLElement | null;
}

export function JobCleanupDialog({
  selection,
  busy,
  close,
  confirm,
  fallback,
}: {
  selection: JobCleanupSelection<CleanupRow>;
  busy: boolean;
  close(): void;
  confirm(): void;
  fallback(): HTMLElement | null;
}) {
  const { t } = useHostTranslation();
  const id = useId();
  const { entries, bulk, opener } = selection;
  const { row, command } = entries[0];
  const title = bulk ? t('jobs.bulk', { count: entries.length }) : t(jobCommandLabels[command]);
  const hidden = entries.filter((e) => e.command === 'hide').length;
  const message = bulk
    ? hidden === 0
      ? t('jobs.bulkSpaceHint', { count: entries.length })
      : hidden === entries.length
        ? t('jobs.bulkApiHint', { count: hidden })
        : t('jobs.bulkHint', { remove: entries.length - hidden, hide: hidden })
    : command === 'hide'
      ? t('jobs.hideHint')
      : command === 'discard'
        ? t('jobs.lossHint', { count: row.pending })
        : t('jobs.removeHint');
  return (
    <SettingsModal
      labelledBy={id}
      busy={busy}
      closeDisabled={busy}
      onClose={close}
      returnFocus={opener}
      resolveReturnFocus={() =>
        opener?.isConnected && !opener.matches(':disabled') ? opener : fallback()
      }
      header={<h2 id={id}>{title}</h2>}
      footer={
        <footer {...buttonGroupProps()}>
          <ActionButton data-initial-focus disabled={busy} onClick={close}>
            {t('common.cancel')}
          </ActionButton>
          <ActionButton
            appearance={hidden === entries.length ? 'filled' : 'destructive'}
            pending={busy}
            onClick={confirm}
          >
            {title}
          </ActionButton>
        </footer>
      }
    >
      <p>{message}</p>
      {!bulk && row.resumable && <p>{t('jobs.abandonHint')}</p>}
      <ul className="jobs-cleanup-list">
        {entries.map(({ row: entry }) => (
          <li key={entry.id}>
            <strong>{entry.title}</strong>
            <small>
              {entry.summary.join(' · ')} · {entry.sourceTitle} ·{' '}
              {new Date(entry.createdAt).toLocaleString()}
            </small>
          </li>
        ))}
      </ul>
    </SettingsModal>
  );
}
