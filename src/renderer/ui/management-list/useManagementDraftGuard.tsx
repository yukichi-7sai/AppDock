import { useId, useState } from 'react';
import { useHostTranslation } from '../../HostTranslation';
import { SettingsModal } from '../../settings-ui/SettingsModal';
import { ActionButton } from '../controls/ActionButton';

interface Destination {
  proceed(saved: boolean): void;
  stay?(): void;
}

/** Resolve a row change and a host navigation request through the same draft decision. */
export function useManagementDraftGuard(options: {
  dirty: boolean;
  valid: boolean;
  busy: boolean;
  error?: string;
  save(): Promise<boolean>;
  discard(): void;
}) {
  const { t } = useHostTranslation();
  const title = useId();
  const [pending, setPending] = useState<Destination>();
  const leave = (destination: Destination) => {
    if (options.dirty) setPending(destination);
    else destination.proceed(false);
  };
  const stay = () => {
    setPending(undefined);
    pending?.stay?.();
  };
  const proceed = async (save: boolean) => {
    if (!pending || options.busy) return;
    if (save && !(await options.save())) return;
    if (!save) options.discard();
    setPending(undefined);
    pending.proceed(save);
  };
  const dialog = pending && (
    <SettingsModal
      labelledBy={title}
      onClose={stay}
      closeDisabled={options.busy}
      busy={options.busy}
      error={options.error}
      collapseStatusWhenEmpty
      header={
        <header>
          <h2 id={title}>{t('management.edit.unsaved')}</h2>
        </header>
      }
      footer={
        <div className="management-draft-actions">
          <ActionButton disabled={options.busy} onClick={stay} data-initial-focus="">
            {t('management.edit.continue')}
          </ActionButton>
          <ActionButton disabled={options.busy} onClick={() => void proceed(false)}>
            {t('management.edit.discard')}
          </ActionButton>
          <ActionButton
            appearance="filled"
            disabled={!options.valid}
            pending={options.busy}
            onClick={() => void proceed(true)}
          >
            {t('management.edit.save')}
          </ActionButton>
        </div>
      }
    >
      {null}
    </SettingsModal>
  );
  return { leave, pending: !!pending, dialog };
}
