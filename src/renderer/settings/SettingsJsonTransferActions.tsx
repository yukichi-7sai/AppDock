import { useRef, useState } from 'react';
import {
  settingsJsonTransferActions,
  type SettingsJsonImportChange,
  type SettingsJsonImportPreview,
} from '../../shared/settings-json-transfer';
import { useHostTranslation } from '../HostTranslation';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import type { SettingsViewClient } from './runtime';

function actionError(reason: unknown) {
  return (reason instanceof Error ? reason.message : String(reason)).replace(
    /^Error invoking remote method '[^']+': (?:Error: )?/,
    '',
  );
}

function SettingsJsonImportDetails({ change }: { change: SettingsJsonImportChange }) {
  const { t } = useHostTranslation();
  const [open, setOpen] = useState(false);
  const text = (value: unknown) =>
    value === undefined
      ? t('settings.jsonTransfer.unset')
      : typeof value === 'string'
        ? value
        : JSON.stringify(value, null, 2);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        {t(
          change.kind === 'add'
            ? 'settings.jsonTransfer.addItem'
            : 'settings.jsonTransfer.updateItem',
          { name: change.label },
        )}
        {change.id && <code>{change.id}</code>}
      </summary>
      {open && (
        <div className="settings-json-import-diff">
          {change.kind === 'update' && (
            <div>
              <p>{t('settings.jsonTransfer.before')}</p>
              <pre>{text(change.before)}</pre>
            </div>
          )}
          <div>
            <p>{t('settings.jsonTransfer.after')}</p>
            <pre>{text(change.after)}</pre>
          </div>
        </div>
      )}
    </details>
  );
}

export function SettingsJsonTransferActions({
  client,
  title,
  onError,
  pending,
}: {
  client: SettingsViewClient;
  title: string;
  onError(message: string): void;
  pending: boolean;
}) {
  const { t } = useHostTranslation();
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    preview: SettingsJsonImportPreview;
    opener: HTMLButtonElement;
  }>();

  async function run(action: 'export' | 'preview', opener: HTMLButtonElement) {
    if (running.current || pending) return;
    running.current = true;
    setBusy(true);
    try {
      if (action === 'preview') await client.preparePageChange();
      if (!opener.isConnected) return;
      const result = await client.invoke(settingsJsonTransferActions[action]);
      if (action === 'preview' && result && opener.isConnected)
        setConfirmation({ preview: result as SettingsJsonImportPreview, opener });
    } catch (error) {
      if (opener.isConnected) onError(actionError(error));
    } finally {
      running.current = false;
      if (opener.isConnected) setBusy(false);
    }
  }

  const preview = confirmation?.preview;
  return (
    <>
      <button
        type="button"
        className="settings-file-button"
        aria-disabled={busy || pending}
        onClick={(event) => void run('preview', event.currentTarget)}
      >
        {t('settings.jsonTransfer.import')}
      </button>
      <button
        type="button"
        className="settings-file-button"
        aria-disabled={busy || pending}
        onClick={(event) => void run('export', event.currentTarget)}
      >
        {t('settings.jsonTransfer.export')}
      </button>
      {confirmation && preview && (
        <SettingsDialog
          title={t('settings.jsonTransfer.confirm')}
          description={t('settings.jsonTransfer.reviewFile', {
            page: title,
            file: preview.fileName,
          })}
          applyLabel={t('settings.jsonTransfer.import')}
          valid={preview.changes.length > 0}
          focusCancel
          closeAfterApply={false}
          returnFocus={confirmation.opener}
          collapseStatusWhenEmpty
          onClose={() => {
            setConfirmation(undefined);
            if (preview.changes.length)
              void client
                .invoke(settingsJsonTransferActions.cancel, [preview.token])
                .catch(() => {});
          }}
          onApply={async () => {
            try {
              await client.invoke(settingsJsonTransferActions.apply, [preview.token]);
              setConfirmation(undefined);
            } catch (error) {
              throw Error(actionError(error));
            }
          }}
        >
          {preview.changes.length ? (
            <ul className="settings-json-import-changes">
              {preview.changes.map((change) => (
                <li key={change.id ?? ''}>
                  <SettingsJsonImportDetails change={change} />
                </li>
              ))}
            </ul>
          ) : (
            <p>{t('settings.jsonTransfer.noChanges')}</p>
          )}
        </SettingsDialog>
      )}
    </>
  );
}
