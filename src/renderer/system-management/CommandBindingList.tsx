import type { CommandTriggerKind } from '../../shared/command-triggers';
import { useHostTranslation } from '../HostTranslation';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ListIcon } from '../settings-ui/SettingsListTable';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { useSettingsFeedback } from '../settings-ui/SettingsStatus';
import type { UiCommand } from '../../shared/commands';
export interface BindingAddRequest {
  commandId: string;
  optionId: CommandTriggerKind;
  opener: HTMLElement;
  consumed(): void;
}
export function CommandBindingList<R extends { id: string; command: string; enabled: boolean }>({
  commands,
  bindings,
  addRequest,
  statusError,
  onRetry,
  inputName,
  inputKey,
  inputLabel,
  renderInput,
  conditionLabel,
  editing,
  onAdd,
  onEdit,
  deleteBinding,
}: {
  commands: UiCommand[];
  bindings: R[];
  addRequest?: BindingAddRequest;
  statusError?(row: R): string | undefined;
  onRetry?(): void;
  inputName: string;
  inputKey(row: R): string;
  inputLabel(row: R): string;
  renderInput?(row: R): ReactNode;
  conditionLabel(row: R, command: UiCommand): string;
  editing: boolean;
  onAdd(command: UiCommand, kind: CommandTriggerKind): void;
  onEdit(row: R): void;
  deleteBinding(row: R): void | Promise<unknown>;
}) {
  const { t: translate } = useHostTranslation();
  const [deleting, setDeleting] = useState<{ row: R; title: string; description: string } | null>(
    null,
  );
  const [notice, setNotice] = useState('');
  const commandsByInput = new Map<string, Set<string>>();
  for (const row of bindings) {
    const key = inputKey(row);
    if (!commandsByInput.has(key)) commandsByInput.set(key, new Set());
    commandsByInput.get(key)!.add(row.command);
  }
  const registrationErrors = bindings
    .filter((row) => commands.some((command) => command.id === row.command) && statusError?.(row))
    .map(
      (row) =>
        `${commands.find((command) => command.id === row.command)?.title ?? row.command} (${inputLabel(row)}): ${statusError?.(row)}`,
    );
  useSettingsFeedback({
    error: registrationErrors.join('\n'),
    message: notice,
    onRetry,
    retryLabel: translate('settings.commandBindingList.retry'),
  });
  const root = useRef<HTMLDivElement>(null);
  const restore = useRef<(() => void) | null>(null);
  const rememberPosition = (target?: HTMLElement | null) => {
    const scroll = root.current?.closest<HTMLElement>('[data-split-scroll-viewport="true"]');
    const trigger =
      target ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const bindingId = trigger?.closest<HTMLElement>('[data-binding-id]')?.dataset.bindingId;
    const action = [
      'applet-shortcut-edit',
      'binding-condition-edit',
      'binding-order',
      'binding-delete',
    ].find((name) => trigger?.classList.contains(name));
    const selector =
      bindingId && action ? `[data-binding-id="${CSS.escape(bindingId)}"] .${action}` : undefined;
    const top = scroll?.scrollTop ?? 0;
    const left = scroll?.scrollLeft ?? 0;
    const tableLeft = root.current?.scrollLeft ?? 0;
    restore.current = () => {
      if (scroll) {
        scroll.scrollTop = top;
        scroll.scrollLeft = left;
      }
      if (root.current) root.current.scrollLeft = tableLeft;
      const restored = selector ? root.current?.querySelector<HTMLElement>(selector) : trigger;
      if (restored?.isConnected) restored.focus({ preventScroll: true });
      else root.current?.focus({ preventScroll: true });
    };
  };
  const open = (row: R) => {
    rememberPosition();
    setNotice('');
    onEdit(row);
  };
  useLayoutEffect(() => {
    if (!addRequest) return;
    const command = commands.find((item) => item.id === addRequest.commandId);
    if (command) {
      rememberPosition(addRequest.opener);
      setNotice('');
      onAdd(command, addRequest.optionId);
    }
    addRequest.consumed();
  }, [addRequest]);
  useLayoutEffect(() => {
    if (!addRequest && !editing && !deleting && restore.current) {
      restore.current();
      restore.current = null;
    }
  }, [addRequest, editing, deleting, bindings]);
  const rowActions = (command: UiCommand, row: R | null, multiple: boolean) =>
    row && (
      <div
        className="binding-row-actions"
        role="group"
        aria-label={translate('settings.commandBindingList.actionsForInput', {
          title: command.title,
          value: inputLabel(row),
        })}
      >
        <button
          type="button"
          className={`settings-list-icon binding-order${multiple ? ' accent-action' : ''}`}
          title={translate('settings.commandBindingList.inputOrder', {
            inputName,
            value: multiple ? translate('settings.commandBindingList.multiple') : '',
          })}
          aria-label={translate('settings.commandBindingList.executionOrder', {
            title: command.title,
            value: inputLabel(row),
          })}
          aria-description={
            multiple
              ? translate('settings.commandBindingList.multipleHint', { inputName })
              : undefined
          }
          data-multiple-commands={multiple}
          onClick={() => open(row)}
        >
          <ListIcon kind="edit" />
        </button>
        <button
          type="button"
          className="settings-list-icon settings-list-delete binding-delete"
          data-testid={`binding-delete:${row.id}`}
          title={translate('settings.commandBindingList.delete')}
          aria-label={translate('settings.commandBindingList.deleteBinding', {
            title: command.title,
            value: inputLabel(row),
          })}
          onClick={() => {
            rememberPosition();
            setNotice('');
            setDeleting({
              row: structuredClone(row),
              title: command.title,
              description: `${inputLabel(row)} · ${conditionLabel(row, command)}`,
            });
          }}
        >
          <ListIcon kind="delete" />
        </button>
      </div>
    );
  return (
    <div className="shortcut-command-list" ref={root} tabIndex={-1}>
      {commands.length ? (
        commands.map((command) => (
          <div
            key={command.id}
            className="command-binding-detail"
            data-shortcut-command={command.id}
          >
            {!bindings.some((row) => row.command === command.id) && (
              <p className="muted">{translate('settings.commandBindingList.unassigned')}</p>
            )}
            {bindings
              .filter((row) => row.command === command.id)
              .map((row) => (
                <div key={row.id} data-binding-id={row.id} className="command-binding-detail-row">
                  <div className="command-binding-detail-heading">
                    {renderInput ? renderInput(row) : <kbd>{inputLabel(row)}</kbd>}
                    {rowActions(command, row, (commandsByInput.get(inputKey(row))?.size ?? 0) > 1)}
                  </div>
                  {!row.enabled && (
                    <span className="binding-disabled-badge">
                      {translate('settings.commandBindingList.disabled')}
                    </span>
                  )}
                  <button
                    type="button"
                    className="binding-condition-edit"
                    data-testid={`binding-condition-edit:${row.id}`}
                    aria-label={translate('settings.commandBindingList.editCondition', {
                      title: command.title,
                      value: inputLabel(row),
                    })}
                    onClick={() => open(row)}
                  >
                    {conditionLabel(row, command)}
                  </button>
                </div>
              ))}
          </div>
        ))
      ) : (
        <p className="muted">{translate('settings.commandBindingList.empty')}</p>
      )}
      {deleting && (
        <SettingsDialog
          title={translate('settings.commandBindingList.deleteTitle')}
          description={translate('settings.commandBindingList.deleteHint')}
          applyLabel={translate('settings.commandBindingList.delete')}
          onClose={() => setDeleting(null)}
          onApply={async () => {
            const current = bindings.find((row) => row.id === deleting.row.id);
            if (!current || JSON.stringify(current) !== JSON.stringify(deleting.row))
              throw Error(translate('settings.commandBindingList.deleteChanged'));
            rememberPosition(
              root.current
                ?.closest('[data-page-pane="right"]')
                ?.querySelector<HTMLElement>('[data-new-trigger]'),
            );
            await deleteBinding(deleting.row);
            setNotice(translate('settings.commandBindingList.deleted', { title: deleting.title }));
          }}
        >
          <p>{deleting.title}</p>
          <p>{deleting.description}</p>
        </SettingsDialog>
      )}
    </div>
  );
}
