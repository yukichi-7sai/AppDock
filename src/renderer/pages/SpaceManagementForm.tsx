import type { ReactNode, Ref } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { PagePaneHeading } from '../page-panes/PagePaneLayout';
import { DetailAction, DetailToolbar } from '../ui/page/DetailToolbar';

export function SpaceManagementForm({
  title,
  label,
  busy,
  canSave,
  canCancel,
  onSave,
  onCancel,
  remove,
  formRef,
  renderBody,
  children,
}: {
  title: string;
  label: string;
  busy: boolean;
  canSave: boolean;
  canCancel: boolean;
  onSave(): Promise<boolean>;
  onCancel(): void;
  remove?: { label: string; disabled: boolean; run(): void };
  formRef?: Ref<HTMLFormElement>;
  renderBody?(fields: ReactNode): ReactNode;
  children: ReactNode;
}) {
  const { t } = useHostTranslation();
  const fields = (
    <>
      <PagePaneHeading title={title} />
      <div className="space-management-fields">
        <fieldset disabled={busy}>{children}</fieldset>
      </div>
    </>
  );
  return (
    <form
      ref={formRef}
      className="space-management-editor"
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSave && !busy) void onSave();
      }}
    >
      <DetailToolbar
        aria-label={label}
        data-settings-control-size=""
        end={
          remove && (
            <DetailAction
              icon="trash"
              label={remove.label}
              priority={3}
              appearance="destructive"
              disabled={busy || remove.disabled}
              onClick={remove.run}
            />
          )
        }
      >
        <DetailAction
          icon="check"
          label={t('management.edit.save')}
          type="submit"
          appearance="filled"
          disabled={!canSave}
          pending={busy}
        />
        <DetailAction
          icon="close"
          label={t('common.cancel')}
          priority={2}
          disabled={busy || !canCancel}
          onClick={onCancel}
        />
      </DetailToolbar>
      {renderBody ? renderBody(fields) : fields}
    </form>
  );
}
