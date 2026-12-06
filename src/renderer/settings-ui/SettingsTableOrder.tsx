import { useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { moveOrderIds } from '../../shared/order-list';
import { useHostTranslation } from '../HostTranslation';
import { Icon } from '../Icon';
import { SettingsDialog } from './SettingsModal';
import { VirtualTableBody } from './VirtualTableBody';

export interface SettingsTableOrderDraft {
  ids: string[];
  headings: string[];
  confirmation?: { title: string; message: string };
  label(originalIndex: number): string;
  cells(originalIndex: number, position: number): ReactNode;
  apply(ordered: string[], original: string[]): Promise<unknown>;
}

/** The start snapshot owns the displayed values, item identities and save revision until Apply. */
export function SettingsTableOrder({
  draft,
  blocked,
  onClose,
  children,
}: {
  draft: SettingsTableOrderDraft;
  blocked: boolean;
  onClose(): void;
  children(actions: ReactNode, table: ReactNode): ReactNode;
}) {
  const { t } = useHostTranslation();
  const [ids, setIds] = useState(draft.ids);
  const originalIndex = useMemo(() => new Map(draft.ids.map((id, index) => [id, index])), [draft]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const focusId = useRef<string | undefined>(draft.ids[0]);
  const dragged = useRef<string | undefined>(undefined);
  const [over, setOver] = useState<{ id: string; after: boolean }>();
  const changed = ids.some((id, i) => id !== draft.ids[i]);
  useLayoutEffect(() => {
    const id = focusId.current;
    if (id === undefined) return;
    focusId.current = undefined;
    const handle = root.current?.querySelector<HTMLButtonElement>(
      `[data-order-id="${CSS.escape(id)}"] .shortcut-order-handle`,
    );
    handle?.focus({ preventScroll: true });
    handle?.closest('tr')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [ids]);
  const move = (from: string, to: string, after: boolean) => {
    if (saving.current || blocked) return;
    const next = moveOrderIds(ids, from, to, after);
    if (!next) return;
    focusId.current = from;
    setIds(next);
    setError('');
    setNotice(
      t('settings.settingsOrderDialog.moved', {
        title: draft.label(originalIndex.get(from)!),
        value: next.indexOf(from) + 1,
      }),
    );
  };
  const clearDrag = () => {
    dragged.current = undefined;
    setOver(undefined);
  };
  const dropPosition = (event: DragEvent<HTMLTableRowElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientY >= box.top + box.height / 2;
  };
  const apply = async () => {
    if (!changed || saving.current || blocked) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await draft.apply(ids, draft.ids);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  const requestApply = () => {
    if (!changed || saving.current || blocked) return;
    if (draft.confirmation) setConfirming(true);
    else void apply();
  };
  const actions = (
    <>
      <button
        type="button"
        className="primary accent-action settings-list-toolbar-button"
        data-testid="settings-order-apply"
        disabled={!changed || busy || blocked}
        onClick={requestApply}
      >
        {t('common.apply')}
      </button>
      <button
        type="button"
        className="secondary settings-list-toolbar-button"
        data-testid="settings-order-cancel"
        disabled={busy}
        onClick={onClose}
      >
        {t('common.cancel')}
      </button>
      <span className="settings-order-announcement" role="status">
        {notice}
      </span>
      {error && (
        <span className="error-text" role="alert">
          {error}
        </span>
      )}
    </>
  );
  const table = (
    <>
      <thead>
        <tr>
          <th
            scope="col"
            aria-label={t('settings.settingsListTable.order')}
            className="settings-order-grip-cell"
          />
          {draft.headings.map((title, i) => (
            <th scope="col" key={i}>
              {title}
            </th>
          ))}
          <th scope="col" className="settings-order-arrows-cell">
            {t('settings.settingsListTable.order')}
          </th>
        </tr>
      </thead>
      <VirtualTableBody
        count={ids.length}
        columns={draft.headings.length + 2}
        enabled={ids.length > 200}
        rowKeys={ids}
        preserveScrollOffset
        retainedKey={focusId.current}
      >
        {(position) => {
          const id = ids[position],
            index = originalIndex.get(id)!,
            title = draft.label(index);
          const step = (direction: number) => {
            const neighbor = ids[position + direction];
            if (neighbor !== undefined) move(id, neighbor, direction > 0);
          };
          return (
            <tr
              key={id}
              data-order-id={id}
              data-drop-position={over?.id === id ? (over.after ? 'after' : 'before') : undefined}
              onDragOver={(event) => {
                if (dragged.current === undefined || saving.current || blocked) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                const after = dropPosition(event);
                setOver((previous) =>
                  previous?.id === id && previous.after === after ? previous : { id, after },
                );
              }}
              onDrop={(event) => {
                const source = dragged.current;
                if (source === undefined) return;
                event.preventDefault();
                clearDrag();
                move(source, id, dropPosition(event));
              }}
            >
              <td className="settings-order-grip-cell">
                <button
                  type="button"
                  className="shortcut-order-handle"
                  disabled={busy || blocked}
                  data-testid={`settings-order-handle:${id}`}
                  aria-label={t('settings.settingsOrderDialog.drag', { title })}
                  title={t('settings.settingsOrderDialog.dragHint')}
                  aria-keyshortcuts="ArrowUp ArrowDown"
                  draggable={!busy && !blocked}
                  onDragStart={(event) => {
                    dragged.current = id;
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', id);
                    event.currentTarget.focus({ preventScroll: true });
                  }}
                  onDragEnd={clearDrag}
                  onKeyDown={(event) => {
                    if (
                      event.nativeEvent.isComposing ||
                      event.nativeEvent.keyCode === 229 ||
                      event.altKey ||
                      event.ctrlKey ||
                      event.metaKey ||
                      event.shiftKey
                    )
                      return;
                    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                      event.preventDefault();
                      event.stopPropagation();
                      step(event.key === 'ArrowUp' ? -1 : 1);
                    }
                  }}
                >
                  ⠿
                </button>
              </td>
              {draft.cells(index, position)}
              <td className="settings-order-arrows-cell">
                <span className="shortcut-order-moves">
                  {([-1, 1] as const).map((direction) => {
                    const label = t(
                      direction < 0
                        ? 'settings.settingsOrderDialog.up'
                        : 'settings.settingsOrderDialog.down',
                      { title },
                    );
                    return (
                      <button
                        type="button"
                        key={direction}
                        className={`settings-list-icon order-move-${direction < 0 ? 'up' : 'down'}`}
                        disabled={busy || blocked || ids[position + direction] === undefined}
                        aria-label={label}
                        title={label}
                        onClick={() => step(direction)}
                      >
                        <Icon name="arrow" />
                      </button>
                    );
                  })}
                </span>
              </td>
            </tr>
          );
        }}
      </VirtualTableBody>
    </>
  );
  return (
    <>
      <div
        className="settings-inline-order"
        ref={root}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || saving.current)
            return;
          if (
            event.key === 'Enter' &&
            event.ctrlKey &&
            !event.altKey &&
            !event.shiftKey &&
            !event.metaKey
          ) {
            event.preventDefault();
            event.stopPropagation();
            requestApply();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      >
        {children(actions, table)}
      </div>
      {confirming && draft.confirmation && (
        <SettingsDialog
          title={draft.confirmation.title}
          valid={!blocked}
          onApply={apply}
          onClose={() => setConfirming(false)}
        >
          <p>{draft.confirmation.message}</p>
        </SettingsDialog>
      )}
    </>
  );
}
