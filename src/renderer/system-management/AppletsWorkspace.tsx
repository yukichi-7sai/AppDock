import { useSettingsConnection, SettingsConnectionProviders } from '../settings/SettingsConnection';
import { getHostTranslator } from '../../shared/i18n';
import { SettingsStatusArea, SettingsStatusProvider } from '../settings-ui/SettingsStatus';
import { ManagedAppletsView } from './ManagedAppletsView';

export function AppletsWorkspace({
  ready,
  onReady,
  headerActions,
}: {
  ready: boolean;
  onReady?(): void;
  headerActions: HTMLDivElement | null;
}) {
  const { model, client, controls, loaded, error, showLoading } = useSettingsConnection(
    ready,
    'applet-management',
    'applets',
    undefined,
    onReady,
  );
  const connection = client.current;
  const t = getHostTranslator(model?.content.language);
  const auxiliary = model?.content.auxiliary;
  return (
    <SettingsConnectionProviders model={model} controls={controls}>
      <section
        className="settings-surface managed-applets"
        data-settings-connection={loaded ? model?.id : undefined}
      >
        <SettingsStatusProvider
          target={t('settings.settings-navigation.applets')}
          error={error || model?.content.editing.error}
        >
          {loaded && connection && auxiliary?.appletManagement ? (
            <ManagedAppletsView
              applets={auxiliary.applets ?? []}
              data={auxiliary.appletManagement}
              updates={auxiliary.updates}
              invoke={connection.invoke}
              selectView={(view, assignment) => connection.selectManagementView(view, assignment)}
              headerActions={headerActions}
            />
          ) : (
            <p role={error ? 'alert' : 'status'}>
              {error ? t('settings.loadFailed') : showLoading ? t('settings.loading') : ''}
            </p>
          )}
          <SettingsStatusArea collapseWhenEmpty showMessages />
        </SettingsStatusProvider>
      </section>
    </SettingsConnectionProviders>
  );
}
