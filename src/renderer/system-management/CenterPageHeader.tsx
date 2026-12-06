import type { ComponentProps } from 'react';
import type { LogPageModel } from '../../shared/host-pages';
import type { NotificationCenterModel } from '../../shared/notification-center';
import type { ManagementView } from '../../shared/system-management';
import { useHostTranslation } from '../HostTranslation';
import { Icon } from '../Icon';
import { SettingsDescriptionButton } from '../settings-ui/SettingsHintIcon';
import { ActionButton } from '../ui/controls/ActionButton';
import { ManagementPageHeader } from '../ui/management-list/ManagementPageHeader';
import { PageHeader } from '../ui/page/PageHeader';

export const centers = {
  'core-plugins': { title: 'corePlugins.management', icon: 'puzzle' },
  'applet-management': { title: 'settings.settings-navigation.applets', icon: 'extensions' },
  jobs: { title: 'jobs.title', icon: 'clock' },
  notifications: { title: 'notifications.title', icon: 'bell' },
  logs: { title: 'logs.title', icon: 'logs' },
  commands: { title: 'management.commands', icon: 'command-center' },
  'gesture-assignments': { title: 'gestureAssignments.title', icon: 'gesture-assignments' },
  'custom-commands': {
    title: 'settings.settings-navigation.customCommands',
    icon: 'command-center',
  },
  'command-sets': { title: 'commandSets.title', icon: 'keyboard' },
} as const;

export function CenterPageHeader({
  view,
  managed = false,
  ...slots
}: Pick<
  ComponentProps<typeof PageHeader>,
  'actionsRef' | 'actionsInert' | 'titleAside' | 'children'
> & {
  view: ManagementView;
  managed?: boolean;
}) {
  const { t } = useHostTranslation();
  const center = centers[view];
  const title = t(center.title);
  return managed ? (
    <ManagementPageHeader
      {...slots}
      managementTitle={t('management.title')}
      sectionTitle={title}
      icon={center.icon}
    />
  ) : (
    <PageHeader {...slots} className="center-page-header" title={title} icon={center.icon} />
  );
}

export function NotificationHeaderContext({ model }: { model?: NotificationCenterModel }) {
  const { t } = useHostTranslation();
  return (
    <>
      <SettingsDescriptionButton
        title={t('notifications.about')}
        label={t('notifications.about')}
        icon="info"
        description={t('notifications.sessionHint')}
        textMode="literal"
      />
      {model && (
        <span>
          {t(
            model.content.filters.tab === 'history'
              ? 'notifications.historyList'
              : 'notifications.activeList',
          )}
        </span>
      )}
    </>
  );
}

export function LogHeaderFile({ model }: { model?: LogPageModel }) {
  const { t } = useHostTranslation();
  const file = model?.content.files.find((entry) => entry.id === model.content.fileId);
  if (!file) return <span>{t('logs.files')}</span>;
  const name = `${file.device} / ${file.name}`;
  const modified = new Date(file.modified);
  return (
    <div className="center-header-file">
      <strong title={name}>{name}</strong>
      <time dateTime={modified.toISOString()}>
        {t('logs.modified', { time: modified.toLocaleString() })}
      </time>
    </div>
  );
}

export function OpenStorageButton({
  title,
  ...props
}: Pick<ComponentProps<typeof ActionButton>, 'title' | 'disabled' | 'onClick'>) {
  const { t } = useHostTranslation();
  const label = t('general.files.open');
  return (
    <ActionButton {...props} title={title ?? label}>
      <Icon name="folder-external" size={15} />
      {label}
    </ActionButton>
  );
}

export function LogHeaderActions({
  model,
  onError,
}: {
  model?: LogPageModel;
  onError(message: string): void;
}) {
  const { t } = useHostTranslation();
  const content = model?.content;
  const run = (type: 'open-directory' | 'log-refresh') => {
    if (!model) return;
    onError('');
    void window.dock.pages.act({ id: model.id, type }).catch((e) => onError(String(e)));
  };
  return (
    <>
      <OpenStorageButton
        onClick={() => run('open-directory')}
        disabled={
          !content?.active ||
          !!content.pendingFileId ||
          !content.files.some((file) => file.id === content.fileId)
        }
      />
      <ActionButton
        title={t('logs.refresh')}
        aria-label={t('logs.refresh')}
        onClick={() => run('log-refresh')}
        disabled={!content?.active}
      >
        <Icon name="refresh" size={16} />
        {t('logs.refresh')}
      </ActionButton>
    </>
  );
}
