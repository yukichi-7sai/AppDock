import { useId, useRef, useState, type MouseEvent } from 'react';
import { repositoryPage } from '../../shared/update-sources';
import type { ExtensionSnapshot } from '../../shared/contracts';
import { AdaptiveToolbar, AdaptiveToolbarLabel } from '../ui/page/AdaptiveToolbar';
import { Icon } from '../../shared/ui-icons';
import { AppletIcon } from './AppletIcon';
import { CommandText } from './CommandText';
import { appletSettingsPageId } from '../../shared/settings-catalog';
import { useHostTranslation } from '../HostTranslation';
import { ActionButton } from '../ui/controls/ActionButton';
import { SettingsActions } from './SettingsSections';
import { useSettingsFeedback } from './SettingsStatus';
import { useSettingsControls } from './api';
import { settingAnchor } from './setting-anchor';
import {
  UpdateCheckTime,
  VersionCheck,
  VersionDisplay,
  updateError,
  useUpdateState,
} from './VersionCheck';
import './applet-information.css';
import { SettingsAppIdentity } from './SettingsAppIdentity';
import { AppletPrivilegeBadge } from './ProcessPrivilegeBadge';
import { WindowsOnlyBadge } from './WindowsOnlyBadge';
import { PageNavigationLink } from './PageNavigationLink';
import { corePluginDefinition } from '../../shared/core-plugins/catalog';
import { appletStateLabel } from './applet-runtime-display';
import { SettingsStatistic } from './SettingsStatistic';
import type { SettingsPageAuxiliary } from '../../shared/settings-page';
import type { AppletPackagePlan } from '../../shared/applet-packages';
import { AppletUninstallDialog, type AppletActionInvoker } from './AppletPackageDialogs';

/** Manifest information shared by all installed Applet settings pages. */
export function AppletInformationPanel({
  applet,
  updateSource,
  busy = false,
  headingLevel = 2,
  management,
  stats,
  invoke,
}: {
  applet: ExtensionSnapshot;
  updateSource?: string;
  busy?: boolean;
  headingLevel?: 1 | 2;
  management: SettingsPageAuxiliary['appletManagement'];
  stats?: SettingsPageAuxiliary['appletStats'];
  invoke: AppletActionInvoker;
}) {
  const { t, language } = useHostTranslation();
  const headingId = useId();
  const controls = useSettingsControls();
  const updates = useUpdateState();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [errorTarget, setErrorTarget] = useState('');
  const pending = useRef(false);
  const openingRepository = useRef(false);
  const removalOpener = useRef<HTMLButtonElement | null>(null);
  type Operation = 'start' | 'stop' | 'restart' | 'uninstall' | 'commands';
  const [operation, setOperation] = useState<Operation>();
  const [removal, setRemoval] = useState<AppletPackagePlan>();
  const changing =
    busy ||
    checking ||
    !!operation ||
    !!management?.busy ||
    updates.busy ||
    ['starting', 'stopping'].includes(applet.state);
  const stop = operation === 'stop' || applet.state === 'running' || applet.state === 'stopping';
  const lifecycleLabel =
    operation === 'start' || applet.state === 'starting'
      ? t('settings.appletInformation.starting')
      : operation === 'stop' || applet.state === 'stopping'
        ? t('settings.appletInformation.stopping')
        : stop
          ? t('settings.appletInformation.stop')
          : applet.state === 'waiting'
            ? t('settings.appletManagementSettings.start')
            : t('settings.appletInformation.start');
  const commandsLabel = t('settings.appletInformation.openCommands');
  const run = async (kind: Operation) => {
    if (pending.current) return;
    pending.current = true;
    setOperation(kind);
    setError('');
    setErrorTarget(
      kind === 'commands'
        ? commandsLabel
        : kind === 'start' || kind === 'stop'
          ? lifecycleLabel
          : t(`settings.appletManagementSettings.${kind}`),
    );
    try {
      if (kind === 'restart') await invoke('manageApplet', [applet.id, 'restart']);
      else if (kind === 'start') await invoke('startAppletNow', [applet.id]);
      else if (kind === 'stop') await invoke('manageApplet', [applet.id, 'disable']);
      else if (kind === 'commands')
        await invoke('openAppletDestination', [applet.id, 'command-center']);
      else
        setRemoval(
          (await invoke('prepareAppletUninstall', [applet.id])) as AppletPackagePlan | undefined,
        );
    } catch (reason) {
      setError(updateError(reason));
    } finally {
      pending.current = false;
      setOperation(undefined);
    }
  };
  const result = updates.results.find((row) => row.id === applet.id);
  const source = updateSource ?? applet.updateRepository;
  const description = typeof applet.description === 'string' ? applet.description.trim() : '';
  const checkLabel = t('settings.appletInformation.checkUpdates');
  const repositoryLabel = t('settings.appletInformation.openRepository');
  const openRepository = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (openingRepository.current) return;
    openingRepository.current = true;
    setError('');
    setErrorTarget(repositoryLabel);
    void invoke('openAppletRepository', [applet.id])
      .catch((reason) => setError(updateError(reason)))
      .finally(() => {
        openingRepository.current = false;
      });
  };
  useSettingsFeedback({ error, busy: checking || !!operation, target: errorTarget || checkLabel });
  const descriptionText = description && (
    <p className="applet-information-description" data-testid="applet-description">
      <CommandText text={description} />
    </p>
  );
  const uninstall = (
    <ActionButton
      className="applet-information-uninstall"
      appearance="destructive"
      icon
      aria-label={t('settings.appletManagementSettings.uninstall')}
      title={
        !management?.mutableIds.includes(applet.id)
          ? t('settings.appletManagementSettings.fileOperationsUnavailable')
          : t('settings.appletManagementSettings.uninstall')
      }
      disabled={changing || !management?.mutableIds.includes(applet.id)}
      pending={operation === 'uninstall'}
      onClick={(event) => {
        removalOpener.current = event.currentTarget;
        void run('uninstall');
      }}
    >
      <Icon name="trash" size={16} />
      <AdaptiveToolbarLabel>
        {t('settings.appletManagementSettings.uninstall')}
      </AdaptiveToolbarLabel>
    </ActionButton>
  );
  return (
    <article
      className="applet-information"
      aria-labelledby={headingId}
      data-testid="applet-information"
      {...settingAnchor(appletSettingsPageId(applet.id), 'information')}
    >
      <div className="applet-information-top">
        <SettingsAppIdentity
          icon={
            <span
              className="about-app-icon applet-identity-icon"
              aria-hidden="true"
              data-testid="applet-identity-icon"
              data-icon={applet.icon ?? 'extensions'}
            >
              <AppletIcon applet={applet} size={48} />
            </span>
          }
          name={applet.displayName}
          tagline={applet.tagline?.trim()}
          headingId={headingId}
          headingLevel={headingLevel}
          status={
            <>
              <WindowsOnlyBadge platforms={applet.platforms} />
              <AppletPrivilegeBadge applet={applet} />
              <span className="applet-information-state" data-testid="applet-information-state">
                <span className={`state ${applet.state}`}>
                  {appletStateLabel(applet, t)}
                </span>
              </span>
            </>
          }
        >
          <VersionDisplay version={applet.version} result={result} />
          {updates.supported !== false && (
            <ActionButton
              icon
              className="about-update-check"
              title={checkLabel}
              aria-label={checkLabel}
              disabled={changing || !source}
              pending={checking}
              onClick={() => {
                if (pending.current) return;
                pending.current = true;
                setError('');
                setErrorTarget(checkLabel);
                setChecking(true);
                void controls
                  .checkUpdates(applet.id)
                  .then((checked) => {
                    if (checked.status === 'error')
                      setError(checked.message ?? t('settings.versionCheck.failed'));
                  })
                  .catch((reason) => setError(updateError(reason)))
                  .finally(() => {
                    pending.current = false;
                    setChecking(false);
                  });
              }}
            >
              <Icon name="refresh" size={16} />
            </ActionButton>
          )}
          {source && <UpdateCheckTime checkedAt={result?.checkedAt} />}
        </SettingsAppIdentity>
        {descriptionText}
        <SettingsStatistic
          label={t('settings.aboutSettings.commands')}
          count={stats?.commandCount}
          detail={t('settings.aboutSettings.available', {
            count: stats
              ? new Intl.NumberFormat(language).format(stats.availableCommandCount)
              : '—',
          })}
          testId="applet-command-count"
          title={commandsLabel}
          onClick={() => run('commands')}
        />
      </div>
      <div className="applet-information-details" data-testid="applet-information-details">
        <dl className="applet-information-metadata">
          <div>
            <dt>{t('settings.appletInformation.id')}</dt>
            <dd>{applet.id}</dd>
          </div>
          {applet.minimumHostVersion && (
            <div>
              <dt>{t('settings.appletInformation.minimumHostVersion')}</dt>
              <dd>{applet.minimumHostVersion}</dd>
            </div>
          )}
          {applet.updateRepository && (
            <div>
              <dt>{t('settings.appletInformation.repository')}</dt>
              <dd>
                <a
                  className="applet-information-repository"
                  href={repositoryPage(applet.updateRepository)}
                  title={repositoryLabel}
                  onClick={openRepository}
                  onAuxClick={(event) => {
                    if (event.button === 1) openRepository(event);
                  }}
                >
                  <span>{applet.updateRepository}</span>
                  <Icon name="external-link" size={13} />
                </a>
              </dd>
            </div>
          )}
          {!!applet.requiredCorePluginStates?.length && (
            <div className="applet-information-requirements">
              <dt>{t('settings.appletInformation.requiredCorePlugins')}</dt>
              {applet.requiredCorePluginStates.map((plugin) => {
                const definition = corePluginDefinition(plugin.id);
                return (
                  <dd key={plugin.id}>
                    <PageNavigationLink kind="page" icon={definition.icon} label={t(definition.titleKey)}
                      onOpen={() => invoke('openRequiredCorePlugin', [plugin.id])} />
                    <span>{t(`corePlugins.${plugin.status}`)}</span>
                    {plugin.restartPending && <span>{t(plugin.savedEnabled
                      ? 'settings.appletInformation.dependencyPendingOn' : 'settings.appletInformation.dependencyPendingOff')}</span>}
                  </dd>
                );
              })}
            </div>
          )}
        </dl>
        {result?.releaseUrl && (
          <SettingsActions>
            <ActionButton
              className="text-button"
              onClick={() => {
                void controls
                  .openReleases(applet.id)
                  .catch((reason) => setError(updateError(reason)));
              }}
            >
              {t('settings.versionCheck.openRelease')}
            </ActionButton>
          </SettingsActions>
        )}
      </div>
      <AdaptiveToolbar
        className="information-panel-actions"
        data-label-priority={2}
        aria-label={t('settings.appletInformation.actions')}
        end={updates.supported !== false && uninstall}
      >
        {updates.supported !== false && (
          <VersionCheck
            id={applet.id}
            inline
            labelPriority={1}
            disabled={changing || !source}
            disabledReason={!source ? t('settings.versionCheck.noRepository') : undefined}
          />
        )}
        <ActionButton
          data-testid="applet-lifecycle"
          icon
          aria-label={lifecycleLabel}
          title={t(
            stop ? 'settings.appletInformation.stopHint' : 'settings.appletInformation.startHint',
          )}
          disabled={changing || applet.state === 'unsupported' || applet.state === 'blocked'}
          pending={operation === 'start' || operation === 'stop'}
          onClick={() => void run(stop ? 'stop' : 'start')}
        >
          <Icon name={stop ? 'square' : 'play'} size={16} />
          <AdaptiveToolbarLabel>{lifecycleLabel}</AdaptiveToolbarLabel>
        </ActionButton>
        <ActionButton
          icon
          aria-label={t('settings.appletManagementSettings.restart')}
          title={t('settings.appletManagementSettings.restart')}
          disabled={changing || !applet.enabled || applet.state === 'unsupported' || applet.state === 'blocked'}
          pending={operation === 'restart'}
          onClick={() => void run('restart')}
        >
          <Icon name="power" size={16} />
          <AdaptiveToolbarLabel>
            {t('settings.appletManagementSettings.restart')}
          </AdaptiveToolbarLabel>
        </ActionButton>
      </AdaptiveToolbar>
      {removal && (
        <AppletUninstallDialog
          plan={removal}
          invoke={invoke}
          returnFocus={removalOpener.current}
          onClose={() => setRemoval(undefined)}
        />
      )}
    </article>
  );
}
