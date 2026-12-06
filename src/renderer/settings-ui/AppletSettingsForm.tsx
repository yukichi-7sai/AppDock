import { useHostTranslation } from '../HostTranslation';
import { CommandText } from './CommandText';
import { Fragment, useRef, useState, type ReactNode } from 'react';
import { defaultAppletEnabled } from '../../shared/applet-state';
import { Icon } from '../../shared/ui-icons';
import { appletCommonDefinitions } from '../../shared/applet-common-settings';
import { Toggle } from './Toggle';
import type {
  ExtensionSnapshot,
  Settings,
  SettingDefinition,
  SettingAction,
} from '../../shared/contracts';
import {
  appletSettingsPageId,
  appletCommonDescriptions,
  settingsItemId,
} from '../../shared/settings-catalog';
import { resolveSettingSections } from '../../shared/setting-sections';
import { isSettingVisible, settingVisibilityValues } from '../../shared/setting-visibility';
import { sectionOnAppletTab } from '../../shared/setting-tabs';
import { settingAnchor } from './setting-anchor';
import { SettingsInput, SettingsUrlInput, SettingsTextarea, numberInput } from './SettingsInput';
import {
  SettingsSection,
  SettingsField,
  SettingsActions,
  SettingsContent,
} from './SettingsSections';
import { SettingsMcpLock, SettingsMcpScope } from './SettingsMcpAccess';
import { ActionButton } from '../ui/controls/ActionButton';
import { useSettingsFeedback } from './SettingsStatus';
import { ShortcutListSetting } from './ShortcutListSetting';
import { ObjectListSetting } from './ObjectListSetting';
import { ObjectListDialogSetting } from './ObjectListDialogSetting';
import { settingInputValidation } from '../../shared/setting-input-validation';
import { useSettingsControls } from './api';
import { SettingImageInput } from './SettingImageInput';
import { DirectorySettingInput } from './DirectorySettingInput';
import { AppletStartupTimingPanel } from './AppletStartupTimingPanel';
import { McpToolModuleFields } from './McpToolModuleFields';

/** Shared manifest-driven body for the settings index and Applet detail tab. */
export function AppletSettingsForm({
  applet,
  settings,
  defaultStartupDelaySeconds,
  onChange,
  onListCommit,
  onListOpen,
  commonFields,
  onSectionToolbar,
  mcpModules,
  mcpNotice,
  openMcpIntegration,
  tab,
}: {
  applet: ExtensionSnapshot;
  settings: Settings;
  defaultStartupDelaySeconds?: number;
  onChange(value: Settings): void | Promise<boolean>;
  onListOpen?(key: string, id: unknown): Promise<unknown>;
  onListCommit?(
    key: string,
    value: Record<string, unknown>[],
    before: Record<string, unknown>[],
  ): Promise<unknown>;
  commonFields?: ReactNode;
  onSectionToolbar?(element: HTMLSpanElement | null): void;
  mcpNotice?: import('../../shared/settings-page').SettingsPageAuxiliary['mcpIntegrationNotice'];
  openMcpIntegration?(): Promise<unknown>;
  mcpModules?: import('../../shared/settings-page').SettingsPageAuxiliary['appletMcpModules'];
  tab?: string;
}) {
  const { t: translate } = useHostTranslation();
  const settingsControls = useSettingsControls();
  const pageId = appletSettingsPageId(applet.id);
  const executing = useRef(false);
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [result, setResult] = useState<{ command: string; message: string; error: boolean } | null>(
    null,
  );
  const current = settings.extensions[applet.id] ?? { enabled: defaultAppletEnabled, settings: {} };
  const visibilityValues = settingVisibilityValues(applet.settings ?? [], current.settings);
  const update = (next: typeof current) =>
    onChange({ ...settings, extensions: { ...settings.extensions, [applet.id]: next } });
  const sections = resolveSettingSections(
    applet.settings ?? [],
    applet.settingActions ?? [],
    applet.settingSections,
    applet.collection ? [] : applet.pages,
    applet.mcpToolModules?.map((module) => module.id),
  );
  const selectedTab = applet.settingsTabs?.find((item) => item.id === tab);
  const placedPages = new Set(sections.flatMap((section) => section.pages.map((page) => page.id)));
  const remainingPages = (applet.pages ?? []).filter((page) => !placedPages.has(page.id));
  const showCommon = !applet.settingsTabs?.length || !tab || tab === applet.settingsTabs[0].id;
  const executeAction = async (item: SettingAction) => {
    if (executing.current) return;
    executing.current = true;
    setRunningAction(item.command);
    setResult(null);
    try {
      await settingsControls.executeCommand(item.command);
      setResult({
        command: item.command,
        message: item.successMessage ?? translate('settings.appletSettingsForm.completed'),
        error: false,
      });
    } catch (error) {
      setResult({ command: item.command, message: String(error), error: true });
    } finally {
      executing.current = false;
      setRunningAction(null);
    }
  };
  useSettingsFeedback({
    message: result && !result.error ? result.message : undefined,
    busy: runningAction !== null,
  });
  const actionAvailable = (item: SettingAction) =>
    applet.enabled &&
    applet.state === 'running' &&
    applet.commands.some((c) => c.id === item.command && c.available);
  const actionDescription = (item: SettingAction) => (
    <span id={`setting-action-help-${item.command}`}>
      {item.description && <CommandText text={item.description} />}
      {!actionAvailable(item) && ` ${translate('settings.appletSettingsForm.startRequired')}`}
    </span>
  );
  const actionButton = (item: SettingAction) => (
    <ActionButton
      type="button"
      className="secondary"
      appearance={item.appearance}
      icon={item.iconOnly}
      aria-label={item.iconOnly ? item.title : undefined}
      title={item.iconOnly ? item.title : undefined}
      aria-describedby={`setting-action-help-${item.command}`}
      disabled={!actionAvailable(item) || runningAction !== null}
      pending={runningAction === item.command}
      onClick={() => void executeAction(item)}
    >
      {item.icon && <Icon name={item.icon} />}
      {!item.iconOnly && item.title}
    </ActionButton>
  );
  const attachedAction = (item: SettingAction) => (
    <SettingsActions key={item.command} {...settingAnchor(pageId, `action:${item.command}`)}>
      {actionButton(item)}
      <SettingsMcpLock
        title={item.title}
        itemId={settingsItemId(pageId, `action:${item.command}`)}
      />
    </SettingsActions>
  );
  const action = (item: SettingAction) => {
    return (
      <SettingsField
        key={item.command}
        title={item.title}
        description={actionDescription(item)}
        error={result?.command === item.command && result.error ? result.message : undefined}
        {...settingAnchor(pageId, `action:${item.command}`)}
      >
        <SettingsActions>{actionButton(item)}</SettingsActions>
      </SettingsField>
    );
  };
  const settingActions = applet.settingActions ?? [];
  const isTableField = (item: SettingDefinition) =>
    item.type === 'object-list' &&
    !!item.list &&
    !!onListCommit &&
    !settingActions.some((action) => action.settingKey === item.key);
  const field = (item: SettingDefinition, sectionDescription?: string) => {
    const stored = current.settings[item.key];
    const value =
      item.type === 'registered-image' && stored === null ? null : (stored ?? item.default);
    const set = (next: unknown) =>
      update({ ...current, settings: { ...current.settings, [item.key]: next } });
    const options = applet.settingOptions[item.key] ?? item.options ?? [];
    const help = `setting-help-${applet.id}-${item.key}`;
    const wide = ['object-list', 'shortcut-list', 'json'].includes(item.type);
    const attached = settingActions.filter((action) => action.settingKey === item.key);
    const inline = attached.filter((action) => action.placement !== 'below');
    const below = attached.filter((action) => action.placement === 'below');
    const collection = applet.pageCollections?.find((entry) => entry.key === item.key);
    const anchor = settingAnchor(pageId, `setting:${item.key}`);
    const tableField = isTableField(item);
    const description = item.description && <CommandText text={item.description} />;
    const tableDescription =
      sectionDescription && sectionDescription !== item.description ? (
        <>
          <CommandText text={sectionDescription} />
          {description && <br />}
          {description}
        </>
      ) : (
        description
      );
    const control =
      item.type === 'object-list' && item.list && onListCommit ? (
        <ObjectListDialogSetting
          testId={`setting:${settingsItemId(pageId, `setting:${item.key}`)}`}
          definition={item}
          listFrame={
            tableField
              ? {
                  description: tableDescription,
                  headingActions: (
                    <SettingsMcpLock title={item.title} itemId={anchor['data-setting-item']} />
                  ),
                }
              : undefined
          }
          value={value}
          onOpen={collection && onListOpen ? (entry) => onListOpen(item.key, entry.id) : undefined}
          deleteDetail={
            collection?.source === 'remote'
              ? translate('settings.objectListDialogSetting.deleteSiteLogin')
              : undefined
          }
          onCommit={(next, before) => onListCommit(item.key, next, before)}
        />
      ) : item.type === 'object-list' ? (
        <ObjectListSetting definition={item} value={value} onChange={set} />
      ) : item.type === 'shortcut-list' ? (
        <ShortcutListSetting title={item.title} value={value} onChange={set} />
      ) : item.type === 'registered-image' ? (
        <SettingImageInput value={value} onChange={set} label={item.title} />
      ) : item.type === 'json' ? (
        <SettingsTextarea
          aria-label={item.title}
          aria-describedby={item.description ? help : undefined}
          rows={10}
          value={String(value ?? '')}
          onChange={(e) => set(e.target.value)}
        />
      ) : item.type === 'string' && item.format === 'directory' ? (
        <DirectorySettingInput
          label={item.title}
          describedBy={item.description ? help : undefined}
          value={String(value ?? '')}
          base={item.directoryBase}
          onChange={set}
        />
      ) : item.type === 'string' && item.format === 'url' ? (
        <SettingsUrlInput
          aria-label={item.title}
          aria-describedby={item.description ? help : undefined}
          value={String(value ?? '')}
          validation={settingInputValidation(item)}
          onChange={(e) => set(e.target.value)}
        />
      ) : item.type === 'boolean' ? (
        <button
          type="button"
          className="toggle"
          role="switch"
          aria-label={item.title}
          aria-describedby={item.description ? help : undefined}
          aria-checked={Boolean(value)}
          onClick={() => set(!value)}
        >
          <span />
        </button>
      ) : item.type === 'select' ? (
        <select
          aria-label={item.title}
          aria-describedby={item.description ? help : undefined}
          value={String(value ?? '')}
          onChange={(e) => set(e.target.value)}
        >
          {!options.some((o) => o.value === value) && value !== undefined && (
            <option value={String(value)}>
              {translate('settings.appletSettingsForm.savedUnavailable')}
              {String(value)}
            </option>
          )}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <SettingsInput
          aria-label={item.title}
          aria-describedby={item.description ? help : undefined}
          type={item.type === 'number' ? 'number' : 'text'}
          validation={settingInputValidation(item)}
          min={item.minimum}
          max={item.maximum}
          step={item.step ?? 'any'}
          value={String(value ?? '')}
          onChange={(e) =>
            set(
              item.type === 'number'
                ? e.target.value === ''
                  ? ''
                  : numberInput(e.target.value)
                : e.target.value,
            )
          }
        />
      );
    if (tableField)
      return (
        <SettingsContent key={item.key} {...anchor}>
          <SettingsMcpScope itemId={anchor['data-setting-item']}>{control}</SettingsMcpScope>
        </SettingsContent>
      );
    return (
      <SettingsField
        key={item.key}
        title={item.title}
        description={
          (item.description || attached.length > 0) && (
            <>
              {item.description && (
                <span id={help}>
                  <CommandText text={item.description} />
                </span>
              )}
              {attached.map((action, index) => (
                <Fragment key={action.command}>
                  {(item.description || index > 0) && <br />}
                  {actionDescription(action)}
                </Fragment>
              ))}
            </>
          )
        }
        error={
          result?.error && attached.some((a) => a.command === result.command)
            ? result.message
            : undefined
        }
        className={wide ? 'settings-field-wide' : ''}
        actions={inline.length > 0 ? inline.map(attachedAction) : undefined}
        belowActions={below.length > 0 ? below.map(attachedAction) : undefined}
        {...anchor}
      >
        {control}
      </SettingsField>
    );
  };
  const pageDisplayField = (page: NonNullable<ExtensionSnapshot['pages']>[number]) => (
    <SettingsField
      key={page.id}
      title={translate('settings.appletSettingsForm.displayLabel', { title: page.title })}
      hint={appletCommonDescriptions.display}
      {...settingAnchor(pageId, `page:${page.id}`)}
    >
      <select
        data-testid={'applet-page-display-' + applet.id + ':' + page.id}
        aria-label={translate('settings.appletSettingsForm.displayLabel', { title: page.title })}
        value={current.pages?.[page.id]?.display ?? page.defaultDisplay ?? 'page'}
        onChange={(e) =>
          update({
            ...current,
            pages: {
              ...current.pages,
              [page.id]: { display: e.target.value as 'page' | 'window' },
            },
          })
        }
      >
        <option value="page">{translate('settings.appletSettingsForm.hostPage')}</option>
        <option value="window">{translate('settings.appletSettingsForm.window')}</option>
      </select>
    </SettingsField>
  );
  return (
    <div className="applet-settings settings-sections">
      {sections
        .filter((section) => sectionOnAppletTab(applet, tab, section.id))
        .map((section) => {
          const fields = section.settings.filter((item) =>
            isSettingVisible(item, visibilityValues),
          );
          const hasOtherContent =
            section.pages.length || section.actions.length || section.mcpModules?.length;
          if (!fields.length && !hasOtherContent) return null;

          const toolbarSection = selectedTab?.toolbarSection === section.id;
          // Use all declared fields so a visibility change does not move the table into a card.
          if (
            !hasOtherContent &&
            !section.collapsible &&
            !toolbarSection &&
            (section.id === '$settings' || section.settings.length === 1) &&
            section.settings.every(isTableField)
          ) {
            return (
              <Fragment key={section.id}>
                {fields.map((item) => field(item, section.description))}
              </Fragment>
            );
          }

          return (
            <SettingsSection
              key={section.id}
              title={section.title}
              headingActions={
                onSectionToolbar && toolbarSection && !section.collapsible ? (
                  <span
                    className="settings-page-tab-actions"
                    data-provider-tab={selectedTab.provider}
                    ref={onSectionToolbar}
                  />
                ) : undefined
              }
              description={section.description && <CommandText text={section.description} />}
              collapsible={section.collapsible}
            >
              {section.pages.map(pageDisplayField)}
              {!!section.mcpModules?.length && (
                <McpToolModuleFields
                  modules={(mcpModules?.modules ?? []).filter((module) =>
                    section.mcpModules?.includes(module.id),
                  )}
                  pageId={pageId}
                  error={mcpModules?.error}
                  notice={mcpNotice}
                  openIntegration={openMcpIntegration}
                />
              )}
              {fields.map((item) => field(item))}
              {section.actions.map(action)}
            </SettingsSection>
          );
        })}
      {!sections.length && !applet.settingsProviders?.length && (
        <SettingsSection title={translate('settings.appletSettingsForm.settings')}>
          <p>{translate('settings.appletSettingsForm.noSettings')}</p>
        </SettingsSection>
      )}
      {showCommon && !applet.collection && remainingPages.length > 0 && (
        <SettingsSection
          title={translate('settings.appletSettingsForm.display')}
          hint={translate('settings.appletSettingsForm.displayHint')}
        >
          {remainingPages.map(pageDisplayField)}
        </SettingsSection>
      )}
      {showCommon && !applet.collection && (
        <SettingsSection
          title={translate('settings.appletSettingsForm.common')}
          key={`common:${applet.id}`}
          collapsible
          data-testid="applet-common-settings"
        >
          {appletCommonDefinitions(applet)
            .filter((field) => !field.secret)
            .map((field) => {
              const defaultValue =
                field.key === 'startupDelaySeconds'
                  ? (defaultStartupDelaySeconds ?? field.default)
                  : field.default;
              const value =
                (current as unknown as Record<string, unknown>)[field.key] ?? defaultValue;
              const set = (next: unknown) => update({ ...current, [field.key]: next });
              const testId = 'applet-common-' + applet.id + ':' + field.key;
              return (
                <SettingsField
                  key={field.key}
                  title={field.title}
                  hint={field.description}
                  resettable={
                    field.key === 'startupDelaySeconds' && {
                      value,
                      defaultValue,
                      onReset: () => set(defaultValue),
                    }
                  }
                  {...settingAnchor(pageId, field.key)}
                >
                  {field.type === 'boolean' ? (
                    <Toggle label={field.title} checked={Boolean(value)} onChange={set} />
                  ) : field.type === 'select' ? (
                    <select
                      data-testid={testId}
                      aria-label={field.title}
                      value={String(value ?? '')}
                      onChange={(event) => set(event.target.value)}
                    >
                      {(field.options ?? []).map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <SettingsInput
                      data-testid={testId}
                      aria-label={field.title}
                      type={field.type === 'number' ? 'number' : 'text'}
                      min={field.minimum}
                      max={field.maximum}
                      step={field.step}
                      minLength={field.minLength}
                      maxLength={field.maxLength}
                      value={(value as string | number) ?? ''}
                      onChange={(event) =>
                        set(
                          field.type === 'number' && event.target.value !== ''
                            ? numberInput(event.target.value)
                            : event.target.value,
                        )
                      }
                    />
                  )}
                </SettingsField>
              );
            })}
          {commonFields}
        </SettingsSection>
      )}
      {showCommon && !applet.collection && <AppletStartupTimingPanel applet={applet} />}
    </div>
  );
}
