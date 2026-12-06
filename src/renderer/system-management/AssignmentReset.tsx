import { useRef, useState } from 'react';
import type { GestureResetFolder, SettingsPageModel } from '../../shared/settings-page';
import { assignmentMethodTitles } from '../../shared/system-management';
import type { TriggerStackKind } from '../../shared/trigger-stacks';
import type { GestureAssignmentMethod } from '../../shared/gesture-assignment-layout';
import { useHostTranslation } from '../HostTranslation';
import type { SettingsViewClient } from '../settings/runtime';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { SettingsField } from '../settings-ui/SettingsSections';
import { useSettingsFeedback } from '../settings-ui/SettingsStatus';
import { ActionButton } from '../ui/controls/ActionButton';
import { GestureMethodMenu } from './GestureMethodMenu';

export function AssignmentReset({
  client,
  kind,
  disabled,
}: {
  client: SettingsViewClient;
  kind: GestureAssignmentMethod;
  disabled: boolean;
}) {
  const { t } = useHostTranslation();
  const [preview, setPreview] = useState<{
    kind: TriggerStackKind;
    model: SettingsPageModel;
    folders: GestureResetFolder[];
  }>();
  const [opener, setOpener] = useState<HTMLButtonElement>();
  const resetButton = useRef<HTMLButtonElement>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  useSettingsFeedback({ error });
  const targetTitle = (target: TriggerStackKind) =>
    t('management.resetAssignmentTarget', { target: t(assignmentMethodTitles[target]) });
  const title = kind === 'all' ? t('management.resetAssignments') : targetTitle(kind);
  const prepare = async (target: TriggerStackKind) => {
    setPreparing(true);
    try {
      setError('');
      const model = await client.preparePageChange();
      const folders = (await client.invoke('previewAssignmentReset', [
        target,
        model.content.auxiliary.storage?.revision,
      ])) as NonNullable<typeof preview>['folders'];
      setPreview({ kind: target, model, folders });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setPreparing(false);
    }
  };
  return (
    <>
      <ActionButton
        ref={resetButton}
        appearance="destructive"
        disabled={disabled || preparing}
        title={title}
        aria-label={title}
        aria-haspopup={kind === 'all' ? 'menu' : 'dialog'}
        aria-expanded={kind === 'all' ? !!opener : undefined}
        onClick={(event) => {
          if (kind === 'all') setOpener(event.currentTarget);
          else void prepare(kind);
        }}
      >
        {t('management.resetAssignments')}
      </ActionButton>
      {opener && !disabled && (
        <GestureMethodMenu opener={opener} close={() => setOpener(undefined)} select={prepare} />
      )}
      {preview && (
        <SettingsDialog
          title={targetTitle(preview.kind)}
          description={t('management.resetAssignmentHint')}
          focusCancel
          applyAppearance="destructive"
          applyLabel={t('settings.resetApply')}
          resolveReturnFocus={() => resetButton.current}
          onClose={() => setPreview(undefined)}
          onApply={async () => {
            const { content } = preview.model;
            await client.act({
              kind: 'edit',
              action: {
                type: 'reset-page',
                pageId: content.page.id,
                scope: preview.kind,
                revision: content.auxiliary.storage?.revision ?? -1,
                storageScope: content.auxiliary.storage?.signature,
                before: content.jsonValues ?? content.values,
              },
            });
          }}
        >
          {preview.folders.map((folder) => (
            <SettingsField
              key={folder.kind}
              title={t(assignmentMethodTitles[folder.kind])}
              description={
                <>
                  <span>
                    {t('gestureAssignments.resetCounts', {
                      created: folder.created,
                      updated: folder.updated,
                      removed: folder.removed,
                    })}
                  </span>
                  <code className="settings-reset-directory">{folder.directory}</code>
                </>
              }
            />
          ))}
          <SettingsField
            title={t('settings.shared.effect')}
            description={t('settings.shared.effectDescription')}
          />
        </SettingsDialog>
      )}
    </>
  );
}
