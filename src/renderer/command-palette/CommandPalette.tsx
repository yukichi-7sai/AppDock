import { useLayoutEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { rankCommands, type UiCommand } from '../../shared/commands';
import { Icon } from '../../shared/ui-icons';
import { useHostTranslation } from '../HostTranslation';
import { CommandTriggerMark } from '../settings-ui/CommandTriggerMark';
import type { CommandTriggerMark as TriggerMark } from '../../shared/command-triggers';
import { useVirtualCommands } from './useVirtualCommands';
import { useItemNavigation } from '../ui/item-navigation/useItemNavigation';
const noPins: string[] = [];
const noShortcuts: Record<string, string[]> = {};

/** Host-owned command execution palette. Settings use CommandSelectionDialog. */
export function CommandPalette({
  commands,
  pins = noPins,
  onPinAction,
  shortcuts = noShortcuts,
  triggers,
  onOpenTriggerSettings,
  busy = false,
  onChoose,
  onClose,
  error = '',
  initialCommandId,
}: {
  commands: UiCommand[];
  pins?: string[];
  onPinAction?(
    type: 'togglePin' | 'movePin',
    commandId: string,
    direction?: -1 | 1,
    visibleIds?: string[],
  ): void;
  shortcuts?: Record<string, string[]>;
  triggers?: Record<string, TriggerMark[]>;
  onOpenTriggerSettings?(command: UiCommand): void;
  busy?: boolean;
  onChoose(command: UiCommand): void;
  onClose(): void;
  error?: string;
  initialCommandId?: string;
}) {
  const { t } = useHostTranslation();
  const [query, setQuery] = useState(() => initialCommandId ?? ''),
    [selectedId, setSelectedId] = useState<string | undefined>(
      () =>
        initialCommandId ??
        rankCommands(
          commands.filter((c) => !c.hidden),
          pins,
        )[0]?.id,
    );
  const ref = useRef<HTMLDivElement>(null),
    prefix = useId();
  const catalog = useMemo(
    () =>
      commands
        .filter((c) => !c.hidden)
        .map((command) => ({
          command,
          search:
            `${command.title} ${command.description ?? ''} ${command.extension} ${command.id} ${command.category ?? ''}`.toLowerCase(),
        })),
    [commands],
  );
  const filtered = useMemo(() => {
    const text = query.toLowerCase();
    return rankCommands(
      catalog.filter((c) => c.search.includes(text)).map((c) => c.command),
      pins,
    );
  }, [catalog, query, pins]);
  const indices = useMemo(() => new Map(filtered.map((c, i) => [c.id, i])), [filtered]);
  const selected =
    selectedId === undefined ? (filtered.length ? 0 : -1) : (indices.get(selectedId) ?? -1);
  const pinnedIds = useMemo(() => new Set(pins), [pins]);
  const visiblePins = useMemo(
    () => filtered.filter((c) => pinnedIds.has(c.id)).map((c) => c.id),
    [filtered, pinnedIds],
  );
  const pinIndices = useMemo(() => new Map(visiblePins.map((id, i) => [id, i])), [visiblePins]);
  const layoutKey = useMemo(
    () => ({ commands, pins, shortcuts, triggers }),
    [commands, pins, shortcuts, triggers],
  );
  const canChoose = (c: UiCommand) => !busy && c.available;
  const navigation = useItemNavigation<UiCommand>({
    items: filtered,
    selectedId: filtered[selected]?.id,
    indexOf: (id) => indices.get(id) ?? -1,
    pageTarget: (item, direction): string => virtual.pageTarget(item, direction),
    ensureRendered: (item) => virtual.retain(item.id),
    onNavigate: (item) => setSelectedId(item.id),
    onActivate: (item) => {
      if (canChoose(item)) onChoose(item);
    },
  });
  const virtual = useVirtualCommands(filtered, selected, layoutKey, navigation.rootProps.ref);
  useLayoutEffect(() => {
    const input = ref.current?.querySelector('input');
    input?.focus();
    if (initialCommandId) input?.select();
  }, [initialCommandId]);
  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="command-palette"
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={t('commands.palette.title')}
        onClick={(e) => e.stopPropagation()}
        onFocusCapture={(e) => virtual.trackFocus(e.target)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
          if (e.key === 'Tab') {
            e.preventDefault();
            const active = document.activeElement as HTMLElement;
            const row = active.closest<HTMLElement>('[data-palette-index]');
            const input = ref.current?.querySelector('input');
            const close = ref.current?.querySelector<HTMLButtonElement>('.palette-input button');
            const direction = e.shiftKey ? -1 : 1;
            if (row) {
              const buttons = [...row.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
              const next = buttons[buttons.indexOf(active as HTMLButtonElement) + direction];
              if (next) {
                next.focus();
                return;
              }
            } else if (active === input && !e.shiftKey) {
              close?.focus();
              return;
            } else if (active === close && e.shiftKey) {
              input?.focus();
              return;
            }
            let index = row
              ? Number(row.dataset.paletteIndex) + direction
              : e.shiftKey
                ? filtered.length - 1
                : 0;
            while (index >= 0 && index < filtered.length) {
              if (canChoose(filtered[index]) || (!busy && (onPinAction || onOpenTriggerSettings))) {
                virtual.focus(index, e.shiftKey ? 'last' : 'first');
                return;
              }
              index += direction;
            }
            if (e.shiftKey) close?.focus();
            else input?.focus();
          }
        }}
      >
        <div className="palette-input control-focus-frame">
          <Icon name="search" />
          <input
            aria-label={t('commands.palette.search')}
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls={`${prefix}-results`}
            aria-activedescendant={filtered[selected] ? `${prefix}-option-${selected}` : undefined}
            placeholder={t('commands.palette.executePlaceholder')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedId(undefined);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
              if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
              if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'].includes(e.key)) {
                e.preventDefault();
                const direction = e.key === 'ArrowDown' || e.key === 'PageDown' ? 1 : -1;
                const current = filtered[selected];
                const next = current
                  ? navigation.moveActiveItem(current.id, direction, e.key.startsWith('Page'))
                  : filtered[direction > 0 ? 0 : filtered.length - 1];
                setSelectedId(next?.id);
              }
              if (
                e.key === 'Enter' &&
                !e.repeat &&
                filtered[selected] &&
                canChoose(filtered[selected])
              ) {
                e.preventDefault();
                onChoose(filtered[selected]);
              }
            }}
          />
          <button aria-label={t('commands.palette.close')} onClick={onClose}>
            <kbd>Esc</kbd>
          </button>
        </div>
        <div className="palette-label">{t('commands.palette.label')}</div>
        <div
          id={`${prefix}-results`}
          className="palette-results"
          {...navigation.rootProps}
          onScroll={virtual.onScroll}
          role="listbox"
          aria-label={t('commands.palette.results')}
        >
          <div className="palette-virtual-space" style={{ height: virtual.totalHeight }}>
            {virtual.rows.map(({ index: i, top }) => {
              const c = filtered[i];
              const pinned = pinnedIds.has(c.id),
                pinIndex = pinIndices.get(c.id) ?? -1;
              const marks =
                triggers?.[c.id] ??
                (triggers
                  ? []
                  : (shortcuts[c.id] ?? []).map((input, index) => ({
                      id: String(index),
                      kind: 'shortcuts' as const,
                      input,
                    })));
              return (
                <div
                  {...navigation.itemProps(c.id)}
                  className={`palette-command ${pinned ? 'pinned' : ''} ${i === selected ? 'highlighted' : ''}`}
                  id={`${prefix}-option-${i}`}
                  role="option"
                  aria-selected={i === selected}
                  aria-posinset={i + 1}
                  aria-setsize={filtered.length}
                  data-palette-index={i}
                  data-last={i === filtered.length - 1 || undefined}
                  style={{ position: 'absolute', top }}
                  key={c.id}
                  data-command-id={c.id}
                >
                  <button
                    className="palette-execute"
                    disabled={!canChoose(c)}
                    onClick={() => onChoose(c)}
                  >
                    <div className="palette-command-text">
                      {c.title}
                      {c.description && <small>{c.description}</small>}
                      <small title={c.extension}>
                        <span className="command-id">{c.id}</span>
                        {!c.available && (
                          <span> · {c.disabledReason ?? t('commands.palette.startRequired')}</span>
                        )}
                        {pinned && (
                          <span className="pin-badge">{t('commands.palette.pinned')}</span>
                        )}
                      </small>
                    </div>
                    {!!marks.length && (
                      <span className="palette-triggers">
                        {marks.map((mark) => (
                          <CommandTriggerMark key={mark.id} kind={mark.kind} input={mark.input} />
                        ))}
                      </span>
                    )}
                  </button>
                  {onOpenTriggerSettings && (
                    <button
                      className="palette-trigger-settings"
                      disabled={busy}
                      title={t('settings.commandTriggers.title')}
                      aria-label={t('settings.commandSettingsNavigation.open', {
                        title: c.title,
                        title2: t('settings.commandTriggers.title'),
                      })}
                      onClick={() => onOpenTriggerSettings(c)}
                    >
                      <Icon name="bolt" size={16} />
                    </button>
                  )}
                  {onPinAction && (
                    <div className="palette-pin-controls">
                      <button
                        className="pin-toggle"
                        aria-label={t(pinned ? 'commands.palette.unpin' : 'commands.palette.pin', {
                          title: c.title,
                        })}
                        aria-pressed={pinned}
                        disabled={busy}
                        onClick={() => onPinAction('togglePin', c.id)}
                      >
                        {pinned ? '★' : '☆'}
                      </button>
                      {pinned && (
                        <div className="palette-pin-order">
                          <button
                            aria-label={t('commands.palette.moveUp', { title: c.title })}
                            title={t('commands.palette.moveUp', { title: c.title })}
                            disabled={busy || pinIndex <= 0}
                            onClick={() => onPinAction('movePin', c.id, -1, visiblePins)}
                          >
                            △
                          </button>
                          <button
                            aria-label={t('commands.palette.moveDown', { title: c.title })}
                            title={t('commands.palette.moveDown', { title: c.title })}
                            disabled={busy || pinIndex === visiblePins.length - 1}
                            onClick={() => onPinAction('movePin', c.id, 1, visiblePins)}
                          >
                            ▽
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {!filtered.length && <p className="empty">{t('commands.palette.empty')}</p>}
        </div>
        {error && <p role="alert">{error}</p>}
        {!error &&
          initialCommandId &&
          initialCommandId === selectedId &&
          !commands.some((c) => !c.hidden && c.id === initialCommandId) && (
            <p role="alert">{t('commands.link.missing')}</p>
          )}
        <div className="palette-footer">
          {t('commands.palette.executeHint')}
          {onPinAction && t('commands.palette.pinHint')}
        </div>
      </div>
    </div>,
    document.body,
  );
}
