import { useMemo, useState, type CSSProperties } from 'react';
import type { UiCommand } from '../../shared/commands';
import {
  triggerStackKey,
  type GestureFileIssue,
  type TriggerStack,
  type TriggerStackKind,
} from '../../shared/trigger-stacks';
import { Icon } from '../../shared/ui-icons';
import {
  gestureColumnMinimumWidths,
  type GestureColumn,
} from '../../shared/gesture-assignment-layout';
import { useHostTranslation } from '../HostTranslation';
import { useCenterListScroll, type CenterListPositions } from './ManagementCenterNavigation';
import { triggerStackTitle } from './TriggerStackDialog';
import { GestureStrokeIcon } from '../settings-ui/GestureStrokeIcon';
import { TriggerStackCommands } from '../settings-ui/TriggerStackCommands';
import { DataGrid } from '../ui/data-grid/DataGrid';
import type { dataGridLayoutProps } from '../ui/data-grid/data-grid-layout';
import type { DataGridFilter } from '../ui/data-grid/DataGridFilterButton';
import type { ContextMenuItem } from '../ui/context-menu/ContextMenu';
import { matchesMenuShortcut } from '../ui/context-menu/shortcut';
import { useItemNavigation } from '../ui/item-navigation/useItemNavigation';
import { triggerKindIcons } from './CommandAssignmentDetails';
import { gestureStatusLabels, type GestureStatusDetails } from './gesture-assignment-status';

export function GestureAssignmentList({
  methodFilter,
  showBlock,
  statusFilter,
  modeFilter,
  assignmentFilter,
  rowHeight,
  managementFilter,
  scrollPositions,
  targetInput,
  emptyText,
  grid,
  stacks,
  issues,
  selected,
  statusFor,
  methodLabels,
  inheritedMode,
  commands,
  onSelect,
  suspended,
  onEdit,
  actions,
  onMenu,
}: {
  methodFilter?: DataGridFilter;
  showBlock: boolean;
  statusFilter?: DataGridFilter;
  modeFilter?: DataGridFilter;
  assignmentFilter?: DataGridFilter;
  rowHeight: number;
  managementFilter: string;
  scrollPositions?: CenterListPositions;
  targetInput?: string;
  emptyText?: string;
  grid: ReturnType<typeof dataGridLayoutProps<GestureColumn>>;
  stacks: TriggerStack[];
  issues: ReadonlyMap<string, GestureFileIssue>;
  selected?: string;
  statusFor(stack: TriggerStack): GestureStatusDetails;
  methodLabels: Record<TriggerStackKind, string>;
  inheritedMode(kind: TriggerStackKind): 'first' | 'all';
  commands: ReadonlyMap<string, UiCommand>;
  onSelect(input: string): void;
  suspended: boolean;
  onEdit(stack: TriggerStack): void;
  actions(stack: TriggerStack): ContextMenuItem[];
  onMenu(stack: TriggerStack, opener: HTMLElement, point?: { x: number; y: number }): void;
}) {
  const { t } = useHostTranslation();
  const rows = useMemo(
    () => stacks.map((stack) => ({ id: triggerStackKey(stack), stack })),
    [stacks],
  );
  const keys = useMemo(() => rows.map((row) => row.id), [rows]);
  const [requested, setRequested] = useState<string>();
  const select = (item: (typeof rows)[number]) => onSelect(item.id);
  const navigation = useItemNavigation({
    items: rows,
    selectedId: selected,
    suspended,
    ensureRendered: (item) => setRequested(item.id),
    onActivate: (row) => onEdit(row.stack),
    onPointerSelect: select,
    onNavigate: select,
  });
  const [targetAnchor] = useState(() =>
    targetInput ? ({ key: targetInput, align: 'start' } as const) : undefined,
  );
  const scroll = useCenterListScroll(
    'gesture-assignments',
    navigation.rootProps.ref,
    managementFilter,
    keys,
    scrollPositions,
    targetAnchor,
  );
  return (
    <div
      {...navigation.rootProps}
      className="management-grid-viewport gesture-assignment-grid"
      style={{ '--management-gesture-row-height': `${rowHeight}px` } as CSSProperties}
      data-dialog-focus-fallback
      tabIndex={-1}
      onFocusCapture={(event) => {
        navigation.rootProps.onFocusCapture(event);
        if (requested) setRequested(undefined);
      }}
    >
      <DataGrid<GestureColumn>
        stacked="overflow"
        label={t('settings.triggerList')}
        viewport={navigation.rootProps.ref}
        initialAnchor={scroll.initialAnchor}
        preserveScrollOffset={scroll.preserveScrollOffset}
        columns={[
          {
            id: 'method',
            filters: methodFilter && [methodFilter],
            label: t('gestureAssignments.devices'),
            width: 112,
            minWidth: gestureColumnMinimumWidths.method,
          },
          {
            id: 'input',
            label: t('settings.commandStacks.input'),
            width: 140,
            minWidth: gestureColumnMinimumWidths.input,
            rowHeader: true,
          },
          {
            id: 'status',
            filters: statusFilter && [statusFilter],
            label: t('gestureAssignments.state'),
            width: 156,
            minWidth: gestureColumnMinimumWidths.status,
            preferredMinWidth: 140,
            grow: 1,
          },
          {
            id: 'execution',
            filters: modeFilter && [modeFilter],
            label: t('settings.commandStacks.mode'),
            width: 126,
            minWidth: gestureColumnMinimumWidths.execution,
          },
          ...(showBlock
            ? [{
                id: 'block' as const,
                label: t('gestureAssignments.originalInputBlock'),
                width: 104,
                minWidth: gestureColumnMinimumWidths.block,
                preferredMinWidth: 80,
              }]
            : []),
          {
            id: 'commands',
            filters: assignmentFilter && [assignmentFilter],
            label: t('gestureAssignments.commands'),
            width: 240,
            minWidth: gestureColumnMinimumWidths.commands,
            grow: 3,
          },
        ]}
        {...grid}
        onReturnToRow={() => {
          if (navigation.activeId) navigation.focusItem(navigation.activeId);
        }}
        rowKeys={keys}
        retainedKey={requested ?? navigation.activeId}
        estimatedRowHeight={rowHeight}
        rowProps={(i) => ({
          ...navigation.itemProps(keys[i]),
          'aria-selected': selected === keys[i],
          'aria-haspopup': 'menu',
          'data-gesture-input': rows[i].stack.input,
          'data-gesture-method': rows[i].stack.kind,
          onContextMenu(event) {
            event.preventDefault();
            if (suspended) return;
            navigation.focusItem(keys[i]);
            onMenu(rows[i].stack, event.currentTarget, { x: event.clientX, y: event.clientY });
          },
          onKeyDown(event) {
            if (
              suspended ||
              event.target !== event.currentTarget ||
              event.nativeEvent.isComposing ||
              event.keyCode === 229
            )
              return;
            const key = event.nativeEvent;
            if (matchesMenuShortcut('ContextMenu / Shift+F10', key)) {
              event.preventDefault();
              event.stopPropagation();
              if (!key.repeat) onMenu(rows[i].stack, event.currentTarget);
              return;
            }
            if (key.key === 'Enter') return; // The shared row navigation activates the editor.
            const action = actions(rows[i].stack).find(
              (item) => item.shortcut && matchesMenuShortcut(item.shortcut, key),
            );
            if (!action) return;
            event.preventDefault();
            event.stopPropagation();
            if (!key.repeat && !action.disabled) {
              select(rows[i]);
              action.run();
            }
          },
          onDoubleClick: () => {
            if (!suspended) onEdit(rows[i].stack);
          },
        })}
        renderCell={(i, column) => {
          const stack = rows[i].stack;
          if (column === 'method')
            return (
              <span className="gesture-assignment-mark gesture-assignment-method">
                <Icon name={triggerKindIcons[stack.kind]} size={15} />
                <span title={methodLabels[stack.kind]}>{methodLabels[stack.kind]}</span>
              </span>
            );
          if (column === 'input') {
            const title = triggerStackTitle(stack);
            return (
              <span className="gesture-assignment-mark">
                <GestureStrokeIcon {...stack} />
                <span title={title}>{title}</span>
              </span>
            );
          }
          const issue = issues.get(rows[i].id);
          if (column === 'status') {
            const { state, reason } = statusFor(stack);
            const label = t(gestureStatusLabels[state]);
            return (
              <span className={issue ? 'gesture-file-issue' : undefined} title={reason ?? label}>
                {label}
              </span>
            );
          }
          if (column === 'block')
            return stack.kind === 'shortcuts' && stack.entries.length
              ? t(stack.blockOriginalInput === false ? 'gestureAssignments.blockOff' : 'gestureAssignments.blockOn')
              : null;
          if (column === 'execution') {
            if (issue && !stack.entries.length && stack.executionMode === 'inherit') return null;
            const mode = stack.executionMode;
            const label =
              typeof mode === 'object'
                ? t('settings.commandStacks.firstCount', { count: mode.count })
                : mode === 'inherit'
                  ? t('gestureAssignments.inheritedMode', {
                      mode: t(`settings.commandExecutionModeField.${inheritedMode(stack.kind)}`),
                    })
                  : t(`settings.commandExecutionModeField.${mode}`);
            return <span title={label}>{label}</span>;
          }
          return stack.entries.length ? (
            <TriggerStackCommands entries={stack.entries} commands={commands} />
          ) : null;
        }}
        empty={emptyText ?? t('gestureAssignments.noTriggers')}
      />
    </div>
  );
}
