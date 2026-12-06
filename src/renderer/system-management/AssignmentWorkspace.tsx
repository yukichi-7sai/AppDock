import { AssignmentReset } from './AssignmentReset';
import { getHostTranslator } from '../../shared/i18n';
import { SettingsStatusArea, SettingsStatusProvider } from '../settings-ui/SettingsStatus';
import { useSettingsConnection, SettingsConnectionProviders } from '../settings/SettingsConnection';
import { CustomCommandsView } from './CustomCommandsView';
import { CommandsView } from './CommandsView';
import { GestureAssignmentsView } from './GestureAssignmentsView';

export function AssignmentWorkspace({
  context,
  ready,
  headerActions,
  onReady,
}: {
  context: 'command-center' | 'gesture-assignments' | 'custom-commands';
  ready: boolean;
  headerActions: HTMLDivElement | null;
  onReady?(): void;
}) {
  const { client, model, controls, error, loaded, showLoading } = useSettingsConnection(
    ready,
    context,
    context === 'custom-commands' ? context : 'command-triggers',
    undefined,
    onReady,
  );
  const t = getHostTranslator(model?.content.language);
  const c = client.current;
  const editor = c && model && loaded ? c.editor(model) : undefined;
  const props = c &&
    model &&
    editor && {
      invoke: c.invoke,
      selectManagementView: c.selectManagementView.bind(c),
      settings: editor.value,
      onChange: editor.apply,
      auxiliary: model.content.auxiliary,
      busy: model.content.editing.pending,
    };
  return (
    <SettingsConnectionProviders model={model} controls={controls}>
      <div
        className={`settings-surface ${context}`}
        data-settings-connection={loaded ? model?.id : undefined}
      >
        <SettingsStatusProvider
          error={error || model?.content.editing.error}
          busy={props?.busy}
          target={t(
            context === 'command-center'
              ? 'commandCenter.title'
              : context === 'custom-commands'
                ? 'settings.settings-navigation.customCommands'
                : 'gestureAssignments.title',
          )}
        >
          {props && c && model ? (
            context === 'custom-commands' ? (
              props.auxiliary.customCommands ? (
                <CustomCommandsView {...props} headerActions={headerActions} />
              ) : (
                <p role="alert">
                  {model.content.page.unavailableReason || t('settings.loadFailed')}
                </p>
              )
            ) : context === 'command-center' ? (
              <CommandsView {...props} headerActions={headerActions} />
            ) : (
              <GestureAssignmentsView
                {...props}
                resetAction={(kind, disabled) => (
                  <AssignmentReset client={c} kind={kind} disabled={disabled} />
                )}
                headerActions={headerActions}
                onSaveLayout={(layout) =>
                  c.act({
                    kind: 'invoke',
                    actionId: model.content.actions.saveGestureAssignmentLayout,
                    args: [layout],
                  })
                }
              />
            )
          ) : (
            <>
              {error ? (
                <p role="alert">{t('settings.loadFailed')}</p>
              ) : (
                showLoading && <p role="status">{t('settings.loading')}</p>
              )}
              <SettingsStatusArea />
            </>
          )}
        </SettingsStatusProvider>
      </div>
    </SettingsConnectionProviders>
  );
}
