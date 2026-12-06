import { useEffect, useRef, useState } from 'react';
import { isSettingVisible } from '../../shared/setting-visibility';
import { createPortal } from 'react-dom';
import { Icon } from '../Icon';
import { AdaptiveToolbar, AdaptiveToolbarLabel } from '../ui/page/AdaptiveToolbar';
import { ContextMenu } from '../ui/context-menu/ContextMenu';
import { onButtonGroupKeyDown } from '../ui/item-navigation/ButtonGroupNavigation';
import type { ExtensionSnapshot, SettingDefinition } from '../../shared/contracts';
import type {
  ProviderAction,
  ProviderDialog,
  ProviderField,
  ProviderPanel,
  ProviderReply,
  ProviderView,
  SettingsProviderDeclaration,
  ProviderToolbarItem,
} from '../../shared/providers';
import { OperationIssueError } from '../../shared/operation-issue';
import { useHostTranslation } from '../HostTranslation';
import { useSettingsControls } from './api';
import {
  SettingsField,
  SettingsSection,
  SettingsActions,
  SettingsChoice,
  SettingsContent,
} from './SettingsSections';
import { SettingsInput, SettingsTextarea, SettingsUrlInput, numberInput } from './SettingsInput';
import { ActionButton } from '../ui/controls/ActionButton';
import { SettingsDialog } from './SettingsModal';
import { SettingsListTable } from './SettingsListTable';
import { CommandSettingsLinks } from './CommandSettingsNavigation';
import { useSettingsFeedback } from './SettingsStatus';
import { settingAnchor } from './setting-anchor';
import { ProviderRecovery } from './ProviderRecovery';
import { ProviderWarningButton } from './ProviderWarningButton';
import { validateInputScope } from './input-validation';
import { useCommandSettingsTarget } from './CommandSettingsNavigation';
import { inputValidationMessage } from '../../shared/input-validation';

function ProviderToolbar({
  items,
  adaptive,
  disabled,
  run,
}: {
  items: ProviderToolbarItem[];
  adaptive: boolean;
  disabled: boolean;
  run(action: ProviderAction): void;
}) {
  const [menu, setMenu] = useState<{
    opener: HTMLButtonElement;
    title: string;
    items: ProviderAction[];
  }>();
  useEffect(() => setMenu(undefined), [items]);
  const label = (item: Exclude<ProviderToolbarItem, { warning: string }>) =>
    adaptive && item.icon ? (
      <>
        <Icon name={item.icon} size={16} />
        <AdaptiveToolbarLabel priority={2}>{item.title}</AdaptiveToolbarLabel>
      </>
    ) : (
      item.title
    );
  return (
    <span
      className="settings-page-tab-actions"
      onKeyDown={(event) => {
        // Portals follow the React owner tree; forward navigation to the visible DOM toolbar.
        onButtonGroupKeyDown(event, event.currentTarget.closest('[data-button-group]'));
      }}
    >
      {items.map((item, index) =>
        'warning' in item ? (
          <ProviderWarningButton
            key={item.action.id + ':' + item.title}
            adaptive={adaptive}
            item={item}
            disabled={disabled}
            run={run}
          />
        ) : 'items' in item ? (
          <button
            key={index}
            type="button"
            className="settings-file-button"
            aria-label={item.title}
            title={item.title}
            disabled={disabled}
            aria-haspopup="menu"
            aria-expanded={menu?.items === item.items}
            onClick={(event) =>
              setMenu(
                menu
                  ? undefined
                  : { opener: event.currentTarget, title: item.title, items: item.items },
              )
            }
          >
            {label(item)}
          </button>
        ) : (
          <button
            key={index}
            type="button"
            className="settings-file-button"
            aria-label={item.title}
            title={item.title}
            disabled={disabled || item.disabled}
            onClick={() => run(item)}
          >
            {label(item)}
          </button>
        ),
      )}
      {menu && (
        <ContextMenu
          title={menu.title}
          opener={menu.opener}
          close={() => setMenu(undefined)}
          items={menu.items.map((action) => ({
            label: action.title,
            disabled: disabled || action.disabled,
            run: () => run(action),
          }))}
        />
      )}
    </span>
  );
}

function ProviderFields({
  fields,
  values,
  set,
  disabled,
}: {
  fields: ProviderField[];
  values: Record<string, unknown>;
  set(key: string, value: unknown, action?: ProviderAction): void;
  disabled: boolean;
}) {
  const { t } = useHostTranslation();
  const [raw, setRaw] = useState<Record<string, { canonical: string; text: string }>>({});
  return (
    <>
      {fields
        .filter((field) => isSettingVisible(field, values))
        .map((field) => {
          const value = values[field.key];
          const change = (value: unknown) => set(field.key, value, field.onChange);
          if (field.type === 'boolean')
            return (
              <SettingsChoice
                key={field.key}
                label={field.title}
                description={field.description}
                checked={value === true}
                disabled={disabled || field.readOnly}
                onChange={change}
              />
            );
          const common = {
            'aria-label': field.title,
            'data-input-field': field.key,
            'data-initial-focus': field.initialFocus || undefined,
            disabled,
            readOnly: field.readOnly,
          };
          const multiline =
            field.presentation === 'multiline' ||
            field.type === 'json' ||
            field.type === 'string-list';
          const Input = multiline
            ? SettingsTextarea
            : field.presentation === 'url'
              ? SettingsUrlInput
              : SettingsInput;
          const canonical = JSON.stringify(value ?? null);
          const text =
            raw[field.key]?.canonical === canonical
              ? raw[field.key].text
              : field.presentation === 'lines'
                ? Array.isArray(value)
                  ? value.join('\n')
                  : ''
                : field.type === 'json' || field.type === 'string-list'
                  ? field.masked && value == null
                    ? ''
                    : JSON.stringify(value ?? (field.type === 'string-list' ? [] : null), null, 2)
                  : String(value ?? '');
          const control =
            field.type === 'select' ? (
              <select
                {...common}
                value={String(value ?? '')}
                onChange={(event) => change(event.target.value)}
              >
                <option value="" />
                {field.options?.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                {...common}
                value={text}
                {...(!multiline
                  ? {
                      type: field.masked ? 'password' : field.type === 'number' ? 'number' : 'text',
                    }
                  : { rows: field.type === 'json' ? 6 : 3 })}
                min={field.minimum}
                max={field.maximum}
                autoComplete={field.masked ? 'off' : undefined}
                validation={{
                  required: field.required,
                  check: (input) => {
                    if (field.readOnly || (field.masked && input === '')) return;
                    if (field.type === 'number')
                      return input === ''
                        ? undefined
                        : inputValidationMessage(input, {
                            number: true,
                            integer: true,
                            minimum: field.minimum,
                            maximum: field.maximum ?? Number.MAX_SAFE_INTEGER,
                          });
                    if (field.presentation === 'lines') return;
                    if (field.type === 'json' || field.type === 'string-list') {
                      try {
                        const parsed = JSON.parse(input);
                        if (
                          field.type === 'string-list' &&
                          (!Array.isArray(parsed) || parsed.some((v) => typeof v !== 'string'))
                        )
                          return t('services.providers.stringArray');
                      } catch {
                        return t('inputValidation.json');
                      }
                    }
                  },
                }}
                onChange={(event) => {
                  const text = event.target.value;
                  let parsed: unknown = value;
                  try {
                    parsed =
                      field.type === 'string-list' && field.presentation === 'lines'
                        ? text
                            .split(/\r?\n/)
                            .map((v) => v.trim())
                            .filter(Boolean)
                        : JSON.parse(text);
                  } catch {}
                  if (field.type === 'json' || field.type === 'string-list')
                    setRaw((old) => ({
                      ...old,
                      [field.key]: { canonical: JSON.stringify(parsed ?? null), text },
                    }));
                  if (field.presentation === 'lines')
                    change(
                      text
                        .split(/\r?\n/)
                        .map((v) => v.trim())
                        .filter(Boolean),
                    );
                  else if (field.type === 'json' || field.type === 'string-list') {
                    try {
                      change(field.masked && text === '' ? null : JSON.parse(text));
                    } catch {
                      /* Shared input retains invalid text. */
                    }
                  } else
                    change(
                      field.type === 'number'
                        ? text === ''
                          ? undefined
                          : numberInput(text)
                        : text,
                    );
                }}
              />
            );
          return (
            <SettingsField
              key={field.key}
              settingKey={field.key}
              title={field.title}
              description={field.description}
            >
              {control}
            </SettingsField>
          );
        })}
    </>
  );
}
function ProviderBody({
  applet,
  provider,
  invoke,
  tab,
  reset,
  toolbarTarget,
}: {
  applet: ExtensionSnapshot;
  provider: SettingsProviderDeclaration;
  tab: string;
  reset: number;
  toolbarTarget?: HTMLElement | null;
  invoke(name: string, args?: unknown[]): Promise<unknown>;
}) {
  const { t } = useHostTranslation(),
    controls = useSettingsControls();
  const [view, setView] = useState<ProviderView>(),
    [dialog, setDialog] = useState<ProviderDialog>(),
    [values, setValues] = useState<Record<string, unknown>>({}),
    [panelValues, setPanelValues] = useState<Record<string, Record<string, unknown>>>({}),
    [dialogEpoch, setDialogEpoch] = useState(0),
    [forms, setForms] = useState<Record<string, ProviderPanel>>({});
  const [confirmation, setConfirmation] = useState<{
      action: ProviderAction;
      values: Record<string, unknown>;
      revision?: string;
    }>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const lifetime = useRef(0),
    running = useRef(false),
    loading = useRef<number | undefined>(undefined),
    opener = useRef<HTMLElement | null>(null),
    selectionFocus = useRef<HTMLElement | null>(null);
  const available = applet.enabled && applet.state === 'running';
  const target = useCommandSettingsTarget(),
    opened = useRef<number | undefined>(undefined);
  const load = async () => {
    const generation = lifetime.current;
    if (!available || loading.current === generation) return;
    loading.current = generation;
    try {
      const next = (await invoke('providerAction', [provider.id, 'snapshot', {}])) as ProviderView;
      if (generation === lifetime.current) setView(next);
    } catch (reason) {
      if (generation === lifetime.current) setError((reason as Error).message);
    } finally {
      if (loading.current === generation) loading.current = undefined;
    }
  };
  useEffect(() => {
    const generation = ++lifetime.current;
    setView(undefined);
    setDialog(undefined);
    setForms({});
    setValues({});
    setPanelValues({});
    running.current = false;
    setBusy(false);
    void invoke('providerCancel', [provider.id])
      .catch(() => {})
      .then(() => {
        if (generation === lifetime.current) void load();
      });
    const release = controls.onChanged(() => {
      if (!running.current) void load();
    });
    return () => {
      lifetime.current++;
      release();
      void invoke('providerCancel', [provider.id]).catch(() => {});
    };
  }, [applet.id, provider.id, available, tab, reset]);
  useSettingsFeedback({ error, busy, message });
  useEffect(() => {
    if (!busy && selectionFocus.current) {
      if (selectionFocus.current.isConnected) selectionFocus.current.focus({ preventScroll: true });
      selectionFocus.current = null;
    }
  }, [busy]);
  const perform = async (
    action: ProviderAction,
    source: Record<string, unknown>,
    confirmed = false,
    context?: { refresh?: boolean; revision?: string },
  ) => {
    if (running.current) return;
    if (!dialog && !confirmation)
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (action.confirm && !confirmed) {
      setConfirmation({ action, values: source, revision: view?.revision });
      return;
    }
    if (context?.refresh && document.activeElement instanceof HTMLElement)
      selectionFocus.current = document.activeElement;
    running.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    const generation = lifetime.current;
    try {
      const reply = (await invoke('providerAction', [
        provider.id,
        action.id,
        {
          rowId: action.rowId,
          values: { ...source, ...action.values },
          expectedRevision: context?.revision ?? dialog?.revision ?? view?.revision,
        },
      ])) as ProviderReply;
      if (generation !== lifetime.current) return;
      if (reply.issue) throw new OperationIssueError(reply.issue);
      // Mount a new dialog after refreshing the page so its initial input is enabled
      // when the shared modal places focus. Do not reset an open form while awaiting I/O.
      await load();
      if (generation !== lifetime.current) return;
      if (reply.dialog) {
        if (!context?.refresh) setDialogEpoch((v) => v + 1);
        setDialog(reply.dialog);
        setValues(reply.dialog.values);
      } else if (reply.panel) {
        const next = reply.panel;
        setForms((old) => ({ ...old, [next.id]: next }));
        setPanelValues((old) => ({ ...old, [next.id]: next.values ?? {} }));
      } else if (!context?.refresh && (!reply.warning || reply.value)) {
        setDialog(undefined);
        setValues({});
      }
      if (reply.feedback) setMessage(reply.feedback);
      if (reply.warning) setError(reply.warning);
      setConfirmation(undefined);
    } catch (reason) {
      if (generation === lifetime.current) {
        await load();
        if (generation === lifetime.current) setError((reason as Error).message);
      }
      throw reason;
    } finally {
      if (generation === lifetime.current) {
        running.current = false;
        setBusy(false);
      }
    }
  };
  useEffect(() => {
    if (dialog?.onOpen)
      void perform(dialog.onOpen, values, false, { refresh: true }).catch(() => {});
  }, [dialogEpoch]);
  useEffect(() => {
    const destination = target?.providerSettings;
    if (
      !destination ||
      destination.providerId !== provider.id ||
      !view ||
      opened.current === target.request ||
      running.current
    )
      return;
    opened.current = target.request;
    void perform(
      { id: destination.action, title: target.title, rowId: destination.rowId },
      {},
    ).catch(() => {});
  }, [target?.request, view?.revision]);
  const button = (action: ProviderAction, source: Record<string, unknown>, compact = false) => {
    const Button = compact ? 'button' : ActionButton;
    return (
      <Button
        key={action.id + JSON.stringify(action.values ?? {})}
        className={
          compact && action.icon ? 'settings-list-icon' : action.primary ? 'primary' : undefined
        }
        aria-label={compact && action.icon ? action.title : undefined}
        data-provider-icon={compact ? action.icon : undefined}
        title={compact && action.icon ? action.title : undefined}
        disabled={!available || busy || action.disabled}
        onClick={(event) => {
          if (!validateInputScope(event.currentTarget.closest<HTMLElement>('dialog, section')))
            return;
          void perform(action, source).catch(() => {});
        }}
      >
        {compact && action.icon ? <Icon name={action.icon} size={18} /> : action.title}
      </Button>
    );
  };
  const activeTab = view?.tabs.find((item) => item.id === tab);
  const tabLayout = applet.settingsTabs?.find((item) => item.provider === provider.id + '/' + tab);
  const toolbarPanelId = tabLayout?.toolbarList ?? tabLayout?.toolbarPanel;
  const toolbarPanel =
    available && (toolbarPanelId || !tabLayout?.toolbarSection)
      ? activeTab?.panels.find(
          (item) =>
            item.title.trim() && (toolbarPanelId ? item.id === toolbarPanelId : !!item.list),
        )
      : undefined;
  const useListToolbar = !!toolbarPanel && !tabLayout?.toolbarPanel;
  const toolbar = activeTab?.toolbar?.length ? (
    <ProviderToolbar
      key={tab}
      items={activeTab.toolbar}
      adaptive={useListToolbar}
      disabled={!available || busy || view?.available === false}
      run={(action) => {
        void perform(action, {}).catch(() => {});
      }}
    />
  ) : null;
  const panel = (initial: ProviderPanel) => {
    const panel = forms[initial.id] ?? initial;
    const source = { ...panel.values, ...panelValues[panel.id] };
    const list = panel.list;
    const run = (action: ProviderAction | undefined, source: Record<string, unknown>) => {
      if (action && !action.disabled) void perform(action, source).catch(() => {});
    };
    if (list && panel.rows) {
      const rows = panel.rows;
      const definition: SettingDefinition = {
        key: panel.id,
        title: panel.title,
        type: 'object-list',
        fields: [
          ...(panel.columns ?? []).map((c) => ({
            key: c.key,
            title: c.title,
            type: 'string' as const,
          })),
          ...(list.descriptionKey
            ? [{ key: list.descriptionKey, title: '', type: 'string' as const }]
            : []),
        ],
        list: {
          idKey: '__rowId',
          titleKey: list.titleKey,
          descriptionKey: list.descriptionKey,
          enabledKey: list.enabledKey,
          columns: panel.columns!.map((c) => c.key),
        },
      };
      const rowAction = (index: number, role: ProviderAction['role']) =>
        run(
          rows[index].actions?.find((a) => a.role === role),
          rows[index].values,
        );
      const addAction = panel.actions?.find((a) => a.role === 'add');
      const orderAction = panel.actions?.find((a) => a.role === 'order');
      const listControlsAbove = initial === toolbarPanel && useListToolbar;
      return (
        <SettingsContent
          key={panel.id}
          {...settingAnchor('applet:' + applet.id, 'provider:' + provider.id + ':' + tab)}
        >
          <SettingsListTable
            testId={'provider:' + provider.id + ':' + panel.id}
            definition={definition}
            entries={rows.map((r) => ({ ...r.values, __rowId: r.id }))}
            listFrame={{
              description: panel.description,
              addAction,
              orderTitle: orderAction?.title,
              headingActions:
                initial === toolbarPanel && tabLayout?.toolbarPanel ? toolbar : undefined,
            }}
            toolbarActions={listControlsAbove ? toolbar : undefined}
            virtualize
            busy={busy || !available}
            actionsAlign="start"
            canAdd={!addAction?.disabled}
            onAdd={() => run(addAction, source)}
            onEdit={(i) => rowAction(i, 'edit')}
            onDelete={(i) => rowAction(i, 'delete')}
            onToggle={list.enabledKey ? (i) => rowAction(i, 'toggle') : undefined}
            canToggle={(_, i) => !!rows[i].actions?.some((a) => a.role === 'toggle' && !a.disabled)}
            order={
              orderAction && {
                disabled: orderAction.disabled,
                // Provider data can include stored ranks that only change after Apply.
                identityColumnsOnly: true,
                confirmation: orderAction.confirm
                  ? { title: orderAction.title, message: orderAction.confirm }
                  : undefined,
                apply: (ids) => perform(orderAction, { ids }, true, { revision: view!.revision }),
              }
            }
            renderCell={(entry, key) =>
              Array.isArray(entry[key]) ? (
                <>
                  {(entry[key] as string[]).map((line, i) => (
                    <div key={i}>{line}</div>
                  ))}
                </>
              ) : undefined
            }
            navigation={
              list.commandIdKey
                ? (entry) => (
                    <CommandSettingsLinks
                      command={{
                        id: String(entry[list.commandIdKey!]),
                        title: String(entry[list.titleKey]),
                      }}
                    />
                  )
                : undefined
            }
            extra={(_, i) =>
              rows[i].actions?.filter((a) => !a.role).map((a) => button(a, rows[i].values, true))
            }
          />
        </SettingsContent>
      );
    }
    const listControlsAbove = initial === toolbarPanel && useListToolbar;
    const section = (
      <SettingsSection
        key={panel.id}
        title={panel.title}
        description={panel.description}
        headingActions={initial === toolbarPanel && !listControlsAbove ? toolbar : undefined}
      >
        {!!panel.fields?.length && (
          <ProviderFields
            fields={panel.fields}
            values={source}
            disabled={busy}
            set={(key, value, action) => {
              const next = { ...source, [key]: value };
              setPanelValues((old) => ({ ...old, [panel.id]: next }));
              if (action) void perform(action, next, false, { refresh: true }).catch(() => {});
            }}
          />
        )}
        {panel.rows?.map((row) => (
          <SettingsField
            key={row.id}
            title={String(row.values[panel.columns?.[0]?.key ?? ''] ?? '')}
            description={panel.columns
              ?.slice(1)
              .map((c) => String(row.values[c.key] ?? ''))
              .join(' / ')}
          >
            <SettingsActions>
              {row.actions?.map((action) => button(action, row.values))}
            </SettingsActions>
          </SettingsField>
        ))}
        {!!panel.actions?.length && (
          <SettingsActions>{panel.actions.map((action) => button(action, source))}</SettingsActions>
        )}
      </SettingsSection>
    );
    // Keep recovery accessible even before the provider can supply any rows.
    return listControlsAbove ? (
      <div key={panel.id} className="settings-list">
        <div className="settings-list-control-panel">
          <AdaptiveToolbar aria-label={panel.title} end={toolbar} />
        </div>
        {section}
      </div>
    ) : (
      section
    );
  };
  return (
    <>
      {toolbar && !toolbarPanel && toolbarTarget && createPortal(toolbar, toolbarTarget)}
      {available && activeTab?.panels.map(panel)}
      {dialog && (
        <SettingsDialog
          title={dialog.title}
          onClose={() => {
            lifetime.current++;
            running.current = false;
            setBusy(false);
            setDialog(undefined);
            setValues({});
            void invoke('providerCancel', [provider.id]).catch(() => {});
          }}
          onApply={() => perform(dialog.submit, values)}
          applyLabel={dialog.submit.title}
          valid={!busy && !dialog.submit.disabled}
          closeAfterApply={false}
          cancelWhilePending
          returnFocus={opener.current}
          footerContent={
            <SettingsActions>
              {dialog.actions?.map((action) => button(action, values))}
            </SettingsActions>
          }
        >
          <ProviderFields
            key={dialogEpoch}
            fields={dialog.fields}
            values={values}
            disabled={busy}
            set={(key, value, action) => {
              const next = { ...values, [key]: value };
              setValues(next);
              if (action) void perform(action, next, false, { refresh: true }).catch(() => {});
            }}
          />
        </SettingsDialog>
      )}
      {confirmation && (
        <SettingsDialog
          title={confirmation.action.title}
          onClose={() => setConfirmation(undefined)}
          onApply={() =>
            perform(confirmation.action, confirmation.values, true, {
              revision: confirmation.revision,
            })
          }
          applyAppearance="destructive"
        >
          <p>{confirmation.action.confirm}</p>
        </SettingsDialog>
      )}
    </>
  );
}
export function ProviderSettingsForm({
  applet,
  invoke,
  tab,
  reset,
  toolbarTarget,
}: {
  applet: ExtensionSnapshot;
  tab: string;
  reset: number;
  toolbarTarget?: HTMLElement | null;
  invoke(name: string, args?: unknown[]): Promise<unknown>;
}) {
  const providers = applet.settingsProviders?.filter(
    (provider) => provider.id === tab.split('/')[0],
  );
  if (!providers?.length) return null;
  return (
    <div className="settings-sections provider-settings-panels">
      {providers.map((provider) => (
        <ProviderBody
          key={provider.id}
          applet={applet}
          provider={provider}
          invoke={invoke}
          tab={tab.split('/')[1]}
          reset={reset}
          toolbarTarget={toolbarTarget}
        />
      ))}
      {applet.settingsProviders?.some(
        (p) =>
          p.id === tab.split('/')[0] &&
          p.tabs.some((t) => t.id === tab.split('/')[1] && t.recovery),
      ) ? (
        <ProviderRecovery owner={applet.id} invoke={invoke} />
      ) : null}
    </div>
  );
}
