import type { ExecutionPrivilege, ExtensionSnapshot } from '../../shared/contracts';
import { useHostTranslation } from '../HostTranslation';
import { SettingsDescriptionIcon } from './SettingsHintIcon';
import { PageReferencesProvider } from './PageLink';
import './applet-privilege.css';

export function AppletPrivilegeBadge({ applet }: { applet: ExtensionSnapshot }) {
  return (
    <ProcessPrivilegeBadge
      requested={!!applet.requestAdministrator}
      privilege={applet.executionPrivilege}
      target="applet"
    />
  );
}

export function ProcessPrivilegeBadge({
  requested, privilege, target, openAdministratorSetting,
}: {
  requested: boolean;
  privilege?: ExecutionPrivilege;
} & (
  | { target: 'applet'; openAdministratorSetting?: never }
  | { target: 'inputHost'; openAdministratorSetting(): Promise<void> }
)) {
  const { t } = useHostTranslation();
  if (!requested && privilege !== 'administrator') return null;
  const state = privilege ?? 'unknown';
  const inputHost = target === 'inputHost';
  const description = [
    t(
      inputHost
        ? 'corePlugins.inputHostAdministratorRequested'
        : requested
          ? 'general.applet.administratorRequested'
          : 'general.applet.administratorNotRequested',
    ),
    t(
      state === 'administrator'
        ? 'general.applet.privilegeAdministrator'
        : state === 'normal'
          ? 'general.applet.privilegeNormal'
          : 'general.applet.privilegeUnknown',
    ),
  ];
  const showSetting = inputHost && state !== 'administrator';
  const setting = { kind: 'setting' as const, id: 'about:item:runAsAdministrator' };
  if (showSetting)
    description.push(
      t('corePlugins.inputHostAdministratorHint', {
        page: t('settings.settings-navigation.about'),
        setting: `[${setting.kind}:${setting.id}]`,
      }),
    );
  const badge = (
    <span className={`status-help-icon applet-privilege-${state}`} data-privilege={state}>
      <SettingsDescriptionIcon
        title={t(inputHost ? 'corePlugins.inputHostPrivilege' : 'general.applet.privilege')}
        description={description.join('\n')}
        textMode={showSetting ? 'links' : 'literal'}
        icon="shield"
        testId={inputHost ? 'input-host-privilege' : 'applet-privilege'}
      />
    </span>
  );
  if (!showSetting) return badge;
  return (
    <PageReferencesProvider references={[{
      ...setting,
      title: t('general.runAsAdministrator.label'),
      available: true,
      open: openAdministratorSetting,
    }]}>
      {badge}
    </PageReferencesProvider>
  );
}
