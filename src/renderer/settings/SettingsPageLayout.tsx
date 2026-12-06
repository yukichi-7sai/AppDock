import { AdaptiveToolbar, AdaptiveToolbarLabel } from '../ui/page/AdaptiveToolbar';
import { Icon, type IconName } from '../../shared/ui-icons';
import { buttonGroupProps } from '../ui/item-navigation/ButtonGroupNavigation';
import { ActionButton } from '../ui/controls/ActionButton';
import { settingsDescriptionKey } from '../../shared/settings-descriptions';
import { DescriptionText } from '../settings-ui/DescriptionText';
import { useHostTranslation } from '../HostTranslation';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ContextMenu } from '../ui/context-menu/ContextMenu';
import { SettingsSection } from '../settings-ui/SettingsSections';
import { SettingsHintIcon } from '../settings-ui/SettingsHintIcon';
import { SettingsStorageBadge } from '../settings-ui/SettingsStorageBadge';
import { SettingsStatusProvider, SettingsStatusArea } from '../settings-ui/SettingsStatus';
import type { SettingsPageDefinition } from '../../shared/settings-catalog';
import type { SettingsPageAuxiliary } from '../../shared/settings-page';
import {
  CommandListScrollProvider,
  CommandListScrollbar,
} from '../settings-ui/CommandListScroll';

const storageBadgeTestIds = {
  shared: 'settings-storage-shared-only',
  device: 'settings-storage-device-only',
  local: 'settings-storage-local-app-data',
} as const;

function SettingsFileMenu({
  files,
  onOpenFile,
}: {
  files: NonNullable<SettingsPageAuxiliary['storage']>['files'];
  onOpenFile(scope: 'shared' | 'device' | 'local'): void;
}) {
  const { t } = useHostTranslation();
  const [opener, setOpener] = useState<HTMLButtonElement | null>(null);
  return (
    <>
      <button
        type="button"
        className="settings-file-button"
        aria-haspopup="menu"
        aria-expanded={!!opener}
        onPointerDown={(event) => {
          if (opener) event.preventDefault();
        }}
        onClick={(event) => setOpener(opener ? null : event.currentTarget)}
      >
        {t('settings.openFile')}
      </button>
      {opener && (
        <ContextMenu
          title={t('settings.openFile')}
          opener={opener}
          close={() => setOpener(null)}
          items={files.map((file) => ({
            label: `${t(file.scope === 'local' ? 'settings.storage.local' : file.scope === 'device' ? 'settings.storage.device' : 'settings.storage.shared')}: ${file.name}`,
            run: () => onOpenFile(file.scope),
          }))}
        />
      )}
    </>
  );
}

/** One frame for host settings, Applets, and both form / JSON views. */
export function SettingsPageLayout({
  page,
  mode,
  pending,
  error,
  onMode,
  formTabs,
  viewTabs,
  formTabsId = 'provider-settings',
  onFormToolbar,
  onOpenFile,
  storage,
  onLocalSettings,
  onReload,
  onReset,
  resetLabel,
  jsonDescription,
  jsonFileActions,
  heading,
  children,
  announcement,
}: {
  page: SettingsPageDefinition;
  mode: 'form' | 'json';
  pending: boolean;
  error: string;
  onMode(mode: 'form' | 'json'): void;
  viewTabs?: ReactNode;
  formTabs?: { id: string; title: string; icon?: IconName; selected: boolean; select(): void }[];
  formTabsId?: string;
  onFormToolbar?(element: HTMLSpanElement | null): void;
  onOpenFile(scope?: 'shared' | 'device' | 'local'): void;
  storage?: SettingsPageAuxiliary['storage'];
  onLocalSettings?(enabled: boolean): void;
  onReload(): void;
  onReset?(): void;
  resetLabel?: string;
  jsonDescription?: string;
  jsonFileActions?: ReactNode;
  heading?: ReactNode;
  children: ReactNode;
  announcement: ReactNode;
}) {
  const { t } = useHostTranslation();
  const toolsRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = toolsRef.current;
    const body = element?.closest<HTMLElement>('.settings-body');
    if (!element || !body) return;
    const measure = () =>
      body.style.setProperty('--settings-toolbar-height', `${element.offsetHeight}px`);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => {
      observer.disconnect();
      body.style.removeProperty('--settings-toolbar-height');
    };
  }, [page.id, mode]);
  const tabs = formTabs ?? [
    {
      id: 'form',
      title: t('settings.form'),
      icon: 'settings' as const,
      selected: true,
      select: () => onMode('form'),
    },
  ];
  const jsonFileAction =
    mode === 'json' &&
    page.json &&
    (storage && storage.files.length > 1 ? (
      <SettingsFileMenu key={page.id} files={storage.files} onOpenFile={onOpenFile} />
    ) : (
      <button
        type="button"
        className="settings-file-button"
        onClick={() => onOpenFile(storage?.files[0]?.scope)}
      >
        {t('settings.openFile')}
      </button>
    ));
  const storageBadge = storage?.badge && (
    <SettingsStorageBadge scope={storage.badge} testId={storageBadgeTestIds[storage.badge]} />
  );
  const description = t(settingsDescriptionKey(page));
  return (
    <SettingsStatusProvider key={page.id + mode} error={error} target={page.title} busy={pending}>
      <CommandListScrollProvider>
        <section
          className="settings-page-layout"
          data-testid={`settings-page:${page.id}`}
          data-operation-feedback-scope={page.id}
          aria-label={t('settings.body')}
        >
          <div
            className={`settings-body settings-page-scroll${mode === 'json' ? ' settings-page-json' : ''}`}
          >
              <header
                className={heading ? 'settings-page-overview' : 'settings-page-heading'}
                data-testid={heading ? 'settings-page-overview' : undefined}
              >
                {heading ?? (
                  <>
                    <h1>{page.title}</h1>
                    <p>
                      <DescriptionText
                        text={mode === 'json' && jsonDescription ? jsonDescription : description}
                      />
                    </p>
                  </>
                )}
              </header>
              {!page.informationOnly && <div className="settings-page-tools" ref={toolsRef} data-testid="settings-page-tools">
                <div className="settings-page-toolbar" {...buttonGroupProps()}>
                  <div className="settings-page-view-tools">
                    {viewTabs ?? (<AdaptiveToolbar
                      className="tabs"
                      role="group"
                      aria-label={t('settings.mode')}
                      data-testid={formTabs ? `${formTabsId}-tabs` : 'settings-view-tabs'}
                    >
                      {tabs.map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          data-testid={formTabs ? `${formTabsId}-tab:${tab.id}` : undefined}
                          className={mode === 'form' && tab.selected ? 'selected' : ''}
                          aria-pressed={mode === 'form' && tab.selected}
                          onClick={tab.select}
                          aria-label={tab.title}
                          title={tab.title}
                        >
                          <Icon name={tab.icon ?? 'list'} size={16} />
                          {tabs.filter((other) => (other.icon ?? 'list') === (tab.icon ?? 'list'))
                            .length === 1 ? (
                            <AdaptiveToolbarLabel
                              priority={2}
                            >
                              {tab.title}
                            </AdaptiveToolbarLabel>
                          ) : (
                            tab.title
                          )}
                        </button>
                      ))}
                      {page.json && (
                        <button
                          type="button"
                          className={mode === 'json' ? 'selected' : ''}
                          aria-pressed={mode === 'json'}
                          onClick={() => onMode('json')}
                          aria-label={t('settings.json')}
                          title={t('settings.json')}
                        >
                          <Icon name="braces" size={16} />
                          <AdaptiveToolbarLabel priority={2}>
                            {t('settings.json')}
                          </AdaptiveToolbarLabel>
                        </button>
                      )}
                    </AdaptiveToolbar>)}
                    {mode === 'form' && onFormToolbar && (
                      <span className="settings-page-tab-actions" ref={onFormToolbar} />
                    )}
                  </div>
                  {storage?.canSwitch ? (
                    <label className="settings-storage-toggle">
                      <input
                        data-testid="settings-storage-local"
                        type="checkbox"
                        checked={storage.local}
                        disabled={!storage.canSwitch || pending}
                        onChange={(event) => onLocalSettings?.(event.target.checked)}
                      />
                      {t('settings.local.label')}
                      <SettingsHintIcon
                        title={t('settings.local.label')}
                        hint={storage.local ? t('settings.local.hint') : t('settings.shared.hint')}
                      />
                    </label>
                  ) : (
                    storageBadge
                  )}
                  <span className="sr-only" role="status">
                    {pending ? t('settings.saving') : ''}
                  </span>
                  {page.json && !page.unavailableReason && (
                    <ActionButton
                      pendingIndicator="center"
                      className="settings-page-reset"
                      disabled={pending}
                      onClick={onReset}
                    >
                      {resetLabel ?? t('settings.reset')}
                    </ActionButton>
                  )}
                </div>
                <SettingsStatusArea
                  collapseWhenEmpty
                  action={
                    error ? (
                      <button type="button" className="secondary" onClick={onReload}>
                        {t('settings.reload')}
                      </button>
                    ) : undefined
                  }
                />
              </div>}
              <div
                className={`settings-page-content settings-panel settings-panel-${mode}${mode === 'form' ? ' settings-panel-flat' : ''}`}
                key={page.id + mode}
              >
                {mode === 'json' && !page.unavailableReason ? (
                  <SettingsSection
                    className="settings-json-section"
                    title={t('settings.json')}
                    headingActions={
                      jsonFileActions ? (
                        <div className="settings-json-file-actions" {...buttonGroupProps()}>
                          {jsonFileAction}
                          {jsonFileActions}
                        </div>
                      ) : (
                        jsonFileAction
                      )
                    }
                  >
                    {children}
                  </SettingsSection>
                ) : (
                  children
                )}
              </div>
          </div>
          <CommandListScrollbar />
          {announcement}
        </section>
      </CommandListScrollProvider>
    </SettingsStatusProvider>
  );
}
