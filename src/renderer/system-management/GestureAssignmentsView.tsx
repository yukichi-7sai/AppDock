import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Settings } from '../../shared/contracts';
import type { SettingsPageAuxiliary } from '../../shared/settings-page';
import { commandTriggerKinds } from '../../shared/command-triggers';
import type { ManagementAssignmentTarget, ManagementView } from '../../shared/system-management';
import {
  defaultGestureAssignmentLayout,
  type GestureAssignmentLayout,
  type GestureColumn,
  type GestureAssignmentMethod,
} from '../../shared/gesture-assignment-layout';
import { shortcutPageChoices } from '../../shared/shortcut-pages';
import {
  applyTriggerStack,
  inheritedTriggerExecutionMode,
  triggerStackKey,
  triggerStacks,
  type TriggerStack,
  type TriggerStackKind,
} from '../../shared/trigger-stacks';
import { Icon } from '../../shared/ui-icons';
import { useHostTranslation } from '../HostTranslation';
import { dataGridLayoutProps } from '../ui/data-grid/data-grid-layout';
import { PagePaneLayout } from '../page-panes/PagePaneLayout';
import { DetailAction, DetailToolbar } from '../ui/page/DetailToolbar';
import {
  ManagementNavigation,
  treeFilterOptions,
  useManagementCenter,
  type CenterListPositions,
} from './ManagementCenterNavigation';
import { ManagementVisits } from '../../shared/management-visits';
import { ManagementFilterBar } from '../ui/management-list/ManagementDisplay';
import { triggerKindIcons } from './CommandAssignmentDetails';
import { TriggerStackDialog, triggerStackTitle } from './TriggerStackDialog';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { SettingsStatusArea, useSettingsFeedback } from '../settings-ui/SettingsStatus';
import { ActionButton } from '../ui/controls/ActionButton';
import { ContextMenu, type ContextMenuItem } from '../ui/context-menu/ContextMenu';
import { TreeView, type TreeViewItem } from '../ui/tree-view/TreeView';
import { GestureAssignmentDetails } from './GestureAssignmentDetails';
import { GestureAssignmentList } from './GestureAssignmentList';
import {
  emptyGestureStack,
  gestureAssignmentTargets,
  gestureMethodLabels,
} from './gesture-assignment-targets';
import { GestureMethodMenu } from './GestureMethodMenu';
import { OpenStorageButton } from './CenterPageHeader';
import {
  gestureAssignmentStatus,
  gestureStatusLabels,
  type GestureStatus,
} from './gesture-assignment-status';
import '../ui/navigation-pane/navigation-pane.css';
import './gesture-assignments.css';

type AssignmentFilter = 'all' | 'assigned' | 'unassigned';
type StatusFilter = 'all' | GestureStatus;
type GestureVisit = {
  kind: GestureAssignmentMethod;
  inputs: Partial<Record<GestureAssignmentMethod, string>>;
  modes: Partial<Record<GestureAssignmentMethod, string>>;
  searches: Partial<Record<GestureAssignmentMethod, string>>;
  assignment: AssignmentFilter;
  status: StatusFilter;
  scroll: CenterListPositions;
  opener?: string;
};
const visits = new ManagementVisits<GestureVisit>();

export function GestureAssignmentsView({
  invoke,
  selectManagementView,
  onSaveLayout,
  resetAction,
  headerActions,
  settings,
  onChange,
  auxiliary,
  busy,
}: {
  invoke(name: string, args?: unknown[]): Promise<unknown>;
  selectManagementView(
    view: ManagementView,
    assignment?: ManagementAssignmentTarget,
  ): Promise<void>;
  resetAction(kind: GestureAssignmentMethod, disabled: boolean): import('react').ReactNode;
  headerActions: HTMLDivElement | null;
  onSaveLayout(layout: GestureAssignmentLayout): Promise<unknown>;
  settings: Settings;
  onChange(value: Settings): Promise<unknown>;
  auxiliary: SettingsPageAuxiliary;
  busy: boolean;
}) {
  const { t } = useHostTranslation();
  const management = useManagementCenter(
    'gesture-assignments',
    (action) =>
      action.type === 'select'
        ? selectManagementView(action.view, action.assignment)
        : invoke('saveManagementLayout', [action.layout]),
    auxiliary.gestureAssignments?.management,
  );
  const request = auxiliary.gestureAssignments?.target;
  const target = request && 'kind' in request ? request : undefined;
  const requestedMethod = request && 'method' in request ? request.method : undefined;
  const targetKey = target?.input
    ? triggerStackKey({ kind: target.kind, input: target.input })
    : undefined;
  const [visit] = useState(() =>
    visits.open(auxiliary.gestureAssignments?.history, (last) => {
      return {
        kind:
          target?.kind ??
          requestedMethod ??
          last?.kind ??
          auxiliary.gestureAssignments!.layout.kind,
        inputs: { ...last?.inputs, ...(target && { [target.kind]: targetKey }) },
        modes: { ...last?.modes, ...(target && { [target.kind]: '' }) },
        searches: { ...last?.searches, ...(target && { [target.kind]: '' }) },
        assignment: target ? 'assigned' : (last?.assignment ?? 'assigned'),
        status: target ? 'all' : (last?.status ?? 'all'),
        scroll: new Map(target ? undefined : last?.scroll),
      };
    }),
  );
  const [targetInput] = useState(() =>
    !visit?.scroll.has('gesture-assignments') ? targetKey : undefined,
  );
  const element = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [layout, setLayout] = useState(
    auxiliary.gestureAssignments?.layout ?? defaultGestureAssignmentLayout,
  );
  const committed = useRef(layout);
  const [saveFailed, setSaveFailed] = useState(false);
  const updateLayout = (patch: Partial<GestureAssignmentLayout>, commit = true) => {
    const next = { ...committed.current, ...patch };
    setLayout(next);
    if (!commit) return;
    committed.current = next;
    void onSaveLayout(next).then(
      () => setSaveFailed(false),
      () => setSaveFailed(true),
    );
  };
  useSettingsFeedback({
    error: management.error
      ? t(management.error)
      : saveFailed || auxiliary.gestureAssignments?.layoutUnavailable
        ? t('gestureAssignments.layoutError')
        : '',
    target: t('gestureAssignments.title'),
  });
  const kind = visit?.kind ?? layout.kind;
  const [assignment, setAssignment] = useState<AssignmentFilter>(visit?.assignment ?? 'assigned');
  const [status, setStatus] = useState<StatusFilter>(visit?.status ?? 'all');
  const [query, setQuery] = useState(visit?.searches[kind] ?? '');
  const [modeFilter, setModeFilter] = useState(visit?.modes[kind] ?? '');
  const [selectedInput, setSelectedInput] = useState<string | undefined>(() => visit?.inputs[kind]);
  const [revealedKey, setRevealedKey] = useState<string>();
  const selectInput = (input: string) => {
    setRevealedKey((previous) => (previous === input ? previous : undefined));
    setSelectedInput(input);
    if (visit) visit.inputs[kind] = input;
  };
  const [menu, setMenu] = useState<{
    key: string;
    opener: HTMLElement;
    point?: { x: number; y: number };
    canPaste: boolean;
  }>();
  const [confirmation, setConfirmation] = useState<
    | { kind: 'delete'; stack: TriggerStack }
    | { kind: 'replace'; stack: TriggerStack; token: string }
  >();
  const running = useRef(false);
  const [working, setWorking] = useState(false);
  const [feedback, setFeedback] = useState<{ error?: string; message?: string }>({});
  useSettingsFeedback(feedback);
  const [dialog, setDialog] = useState<{
    purpose: 'add' | 'edit' | 'move' | 'duplicate';
    source: TriggerStack;
    original?: TriggerStack;
    fromRow?: boolean;
  }>();
  const [addMenu, setAddMenu] = useState<HTMLButtonElement>();
  const fileIssues = auxiliary.gestureAssignments?.fileIssues;
  const issues = useMemo(
    () => new Map(fileIssues?.map((file) => [triggerStackKey(file), file])),
    [fileIssues],
  );
  const statusFor = useCallback(
    (stack: TriggerStack) =>
      gestureAssignmentStatus(stack, issues.get(triggerStackKey(stack)), auxiliary),
    [auxiliary, issues],
  );
  const stored = useMemo(() => triggerStacks(settings), [settings]);
  const allTargets = useMemo(
    () =>
      commandTriggerKinds.flatMap((method) =>
        gestureAssignmentTargets(
          stored.filter((stack) => stack.kind === method),
          method,
          fileIssues?.filter((issue) => issue.kind === method).map((issue) => issue.input) ?? [],
          true,
          auxiliary.touchpadReleaseSwipes,
        ),
      ),
    [stored, fileIssues, auxiliary.touchpadReleaseSwipes],
  );
  const assignedKeys = useMemo(() => new Set(stored.map(triggerStackKey)), [stored]);
  const commands = useMemo(
    () => new Map(auxiliary.commands?.map((command) => [command.id, command])),
    [auxiliary.commands],
  );
  const visibleStacks = useMemo(() => {
    const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return allTargets.filter((stack) => {
      if (kind !== 'all' && stack.kind !== kind) return false;
      const key = triggerStackKey(stack);
      if (key === revealedKey) return true;
      if (assignment === 'assigned' && !assignedKeys.has(key) && !issues.has(key)) return false;
      if (assignment === 'unassigned' && (stack.entries.length || issues.has(key))) return false;
      if (status !== 'all' && statusFor(stack).state !== status) return false;
      const mode = typeof stack.executionMode === 'object' ? 'count' : stack.executionMode;
      if (modeFilter && modeFilter !== mode) return false;
      if (!words.length) return true;
      const text = [
        stack.input,
        triggerStackTitle(stack),
        ...(stack.kind === 'shortcuts' && stack.entries.length
          ? [
              t('gestureAssignments.originalInputBlock'),
              t(
                stack.blockOriginalInput === false
                  ? 'gestureAssignments.blockOff'
                  : 'gestureAssignments.blockOn',
              ),
            ]
          : []),
        ...stack.entries.flatMap((entry) => {
          const command = commands.get(entry.command);
          return [entry.command, command?.title, command?.description, command?.extensionId];
        }),
      ]
        .join(' ')
        .toLocaleLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [
    allTargets,
    assignedKeys,
    kind,
    query,
    commands,
    revealedKey,
    modeFilter,
    assignment,
    status,
    statusFor,
    issues,
    t,
  ]);
  const selected =
    visibleStacks.find((stack) => triggerStackKey(stack) === selectedInput) ?? visibleStacks[0];
  const openCommand = visit
    ? (entry: string, commandId: string) => {
        visit.opener = entry;
        if (selected) visit.inputs[kind] = triggerStackKey(selected);
        void selectManagementView('commands', {
          view: 'commands',
          provider: 'all',
          commandId,
        }).catch(() => setFeedback({ error: t('management.openError') }));
      }
    : undefined;
  const restoredFocus = useRef(false);
  useLayoutEffect(() => {
    if (!management.interactive || restoredFocus.current || (!visit?.opener && !target)) return;
    const opener =
      visit?.opener &&
      element.current?.querySelector<HTMLElement>(
        `[data-open-command="${CSS.escape(visit.opener)}"]`,
      );
    const destination =
      opener || element.current?.querySelector<HTMLElement>('.gesture-assignment-details');
    if (destination) {
      destination.focus({ preventScroll: true });
      restoredFocus.current = true;
    }
  }, [management.interactive, visit, target]);
  const pages = useMemo(() => shortcutPageChoices(auxiliary.applets ?? []), [auxiliary.applets]);
  const blocked = busy || working || !!dialog || !!confirmation;
  const inheritedMode = (method: TriggerStackKind) =>
    auxiliary.triggerExecutionModes?.[method] ?? inheritedTriggerExecutionMode(settings, method);
  const edit = (stack: TriggerStack) => {
    const key = triggerStackKey(stack);
    if (blocked || issues.has(key)) return;
    const original = stored.find((item) => triggerStackKey(item) === key);
    selectInput(key);
    setDialog({ purpose: 'edit', source: stack, original });
  };
  const chooseInput = (method: TriggerStackKind, fromRow = false) => {
    const input =
      method === 'shortcuts'
        ? ''
        : selected?.kind === method
          ? selected.input
          : method === 'gestures'
            ? 'move-up'
            : 'three.tap';
    setDialog({ purpose: 'add', source: emptyGestureStack(method, input), fromRow });
  };
  const openMenu = (stack: TriggerStack, opener: HTMLElement, point?: { x: number; y: number }) => {
    const key = triggerStackKey(stack);
    selectInput(key);
    const next = { key, opener, point, canPaste: false };
    setMenu(next);
    if (!issues.has(key))
      void invoke('canPasteGestureAssignment').then(
        (available) =>
          setMenu((current) =>
            current === next ? { ...next, canPaste: available === true } : current,
          ),
        // An explicit paste can report the clipboard service error and can be retried.
        () => setMenu((current) => (current === next ? { ...next, canPaste: true } : current)),
      );
  };
  const transfer = async (action: 'copy' | 'paste', stack: TriggerStack) => {
    if (running.current || blocked) return;
    running.current = true;
    setWorking(true);
    setFeedback({});
    const trigger = triggerStackTitle(stack);
    try {
      if (action === 'copy') {
        await invoke('copyGestureAssignment', [stack]);
        setFeedback({ message: t('gestureAssignments.copied', { trigger }) });
      } else {
        const token = await invoke('pasteGestureAssignment', [stack]);
        if (typeof token === 'string') setConfirmation({ kind: 'replace', stack, token });
        else setFeedback({ message: t('gestureAssignments.pasted', { trigger }) });
      }
    } catch (error) {
      setFeedback({ error: error instanceof Error ? error.message : t('common.saveFailed') });
    } finally {
      running.current = false;
      setWorking(false);
    }
  };
  const toggleEnabled = async (stack: TriggerStack) => {
    if (
      running.current ||
      blocked ||
      !assignedKeys.has(triggerStackKey(stack)) ||
      issues.has(triggerStackKey(stack))
    )
      return;
    running.current = true;
    setWorking(true);
    setFeedback({});
    try {
      await onChange(
        applyTriggerStack(settings, { ...stack, enabled: stack.enabled === false }, stack),
      );
      setRevealedKey(undefined);
    } catch (error) {
      setFeedback({ error: error instanceof Error ? error.message : t('common.saveFailed') });
    } finally {
      running.current = false;
      setWorking(false);
    }
  };
  const actions = (stack: TriggerStack, canPaste = true): ContextMenuItem[] => {
    const disabled = blocked || issues.has(triggerStackKey(stack));
    const assigned = assignedKeys.has(triggerStackKey(stack));
    return [
      {
        label: t('settings.settingsListTable.addAction'),
        icon: 'list-plus',
        disabled: blocked,
        run: () => chooseInput(stack.kind, true),
      },
      {
        label: t('settings.settingsListTable.edit'),
        icon: 'edit',
        shortcut: 'Enter',
        disabled,
        run: () => edit(stack),
      },
      {
        label: t(
          stack.enabled === false
            ? 'gestureAssignments.enableTrigger'
            : 'gestureAssignments.disableTrigger',
        ),
        icon: 'power',
        disabled: disabled || !assigned,
        run: () => void toggleEnabled(stack),
      },
      {
        label: t('gestureAssignments.moveTrigger'),
        icon: 'edit',
        disabled: disabled || !assigned,
        run: () => setDialog({ purpose: 'move', source: stack }),
      },
      {
        label: t('gestureAssignments.duplicate'),
        icon: 'copy',
        disabled: disabled || !assigned,
        run: () => setDialog({ purpose: 'duplicate', source: stack }),
      },
      {
        label: t('space.action.copy'),
        icon: 'copy',
        shortcut: 'Ctrl+C',
        separator: true,
        disabled: disabled || !assigned,
        run: () => void transfer('copy', stack),
      },
      {
        label: t('space.action.paste'),
        icon: 'download',
        shortcut: 'Ctrl+V',
        disabled: disabled || !canPaste,
        run: () => void transfer('paste', stack),
      },
      {
        label: t('settings.commandBindingList.delete'),
        icon: 'trash',
        shortcut: 'Delete',
        separator: true,
        danger: true,
        disabled: disabled || !assigned,
        run: () => {
          setFeedback({});
          setConfirmation({ kind: 'delete', stack });
        },
      },
    ];
  };
  const menuStack = menu && visibleStacks.find((stack) => triggerStackKey(stack) === menu.key);
  const openDirectory = async () => {
    if (running.current || blocked) return;
    running.current = true;
    setWorking(true);
    setFeedback({});
    try {
      await invoke('openGestureDirectory', [kind]);
    } catch (error) {
      setFeedback({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      running.current = false;
      setWorking(false);
    }
  };

  const selectMethod = (method: string) => {
    if (kind === method || blocked) return;
    const next = method as GestureAssignmentMethod;
    if (visit) visit.kind = next;
    setRevealedKey(undefined);
    updateLayout({ kind: next });
    setSelectedInput(visit?.inputs[next]);
    setQuery(visit?.searches[next] ?? '');
    setModeFilter(visit?.modes[next] ?? '');
  };
  const methodLabels = {
    shortcuts: t(gestureMethodLabels.shortcuts),
    gestures: t(gestureMethodLabels.gestures),
    'touchpad-gestures': t(gestureMethodLabels['touchpad-gestures']),
  };
  const methods: TreeViewItem[] = [
    { id: 'all', label: t('gestureAssignments.allMethods'), icon: <Icon name="list" /> },
    ...commandTriggerKinds.map((method) => ({
      id: method,
      label: methodLabels[method],
      icon: <Icon name={triggerKindIcons[method]} />,
    })),
  ];
  const assignments: TreeViewItem[] = [
    { id: 'all', label: t('commandCenter.allAssignments'), icon: <Icon name="list" /> },
    { id: 'assigned', label: t('commandCenter.assigned'), icon: <Icon name="check" /> },
    { id: 'unassigned', label: t('commandCenter.unassigned'), icon: <Icon name="minus" /> },
  ];
  const selectAssignment = (value: string) => {
    if (blocked) return;
    const next = value as AssignmentFilter;
    if (visit) visit.assignment = next;
    setRevealedKey(undefined);
    setAssignment(next);
  };
  const tree = (
    label: string,
    items: TreeViewItem[],
    selectedId: string,
    onSelect: (id: string) => void,
  ) => (
    <div inert={blocked}>
      <TreeView
        label={label}
        items={items}
        selectedId={selectedId}
        onSelect={onSelect}
        onExpandedChange={() => {}}
        expansionLabel={(item) => item.label}
      />
    </div>
  );
  const methodsLabel = t('gestureAssignments.devices');
  const assignmentsLabel = t('commandCenter.assignmentState');
  const focusSelection = () =>
    requestAnimationFrame(() => {
      const row = element.current?.querySelector<HTMLElement>(
        '[data-gesture-input][aria-selected="true"]',
      );
      (row ?? addButton.current)?.focus({ preventScroll: true });
    });

  return (
    <section className="gesture-assignments-page navigation-page" data-testid="gesture-assignments">
      {headerActions &&
        createPortal(
          <>
            <ActionButton
              appearance="filled"
              ref={addButton}
              disabled={blocked}
              aria-haspopup={kind === 'all' ? 'menu' : 'dialog'}
              aria-expanded={kind === 'all' ? !!addMenu : undefined}
              onClick={(event) => {
                if (kind === 'all') setAddMenu(event.currentTarget);
                else chooseInput(kind);
              }}
            >
              <Icon name="list-plus" size={15} />
              {t('settings.settingsListTable.addAction')}
            </ActionButton>
            <OpenStorageButton
              disabled={blocked}
              title={
                kind === 'all'
                  ? undefined
                  : t('gestureAssignments.directoryFor', { method: methodLabels[kind] })
              }
              onClick={() => void openDirectory()}
            />
            {resetAction(kind, blocked)}
          </>,
          headerActions,
        )}
      <PagePaneLayout
        additionalLeft={management.additionalPanes}
        element={element}
        mainMinWidth={240}
        preserveLeftWidth
        left={{
          open: true,
          title: t('gestureAssignments.devices'),
          ...management.primaryWidth,
          closable: false,
          showHeader: false,
          children: (
            <ManagementNavigation
              management={management}
              gestureNavigation={{ method: kind, select: selectMethod, disabled: blocked }}
              second={{
                label: assignmentsLabel,
                children: tree(assignmentsLabel, assignments, assignment, selectAssignment),
              }}
            />
          ),
        }}
        right={{
          open: !!selected,
          title: t('settings.commandStacks.type'),
          showHeader: false,
          className: 'management-detail-pane',
          width: layout.detailWidth,
          minWidth: 320,
          widthLabel: t('pagePanels.rightWidth'),
          closable: false,
          onWidth: (detailWidth, commit) => updateLayout({ detailWidth }, commit),
          children: (
            <>
              {selected && (
                <DetailToolbar aria-label={t('gestureAssignments.actions')}>
                  <DetailAction
                    icon="edit"
                    label={t('settings.settingsListTable.edit')}
                    appearance="filled"
                    disabled={blocked || issues.has(triggerStackKey(selected))}
                    onClick={() => edit(selected)}
                  />
                </DetailToolbar>
              )}
              <GestureAssignmentDetails
                key={selected && triggerStackKey(selected)}
                stack={selected}
                issue={selected && issues.get(triggerStackKey(selected))}
                commands={commands}
                onOpenCommand={openCommand}
                pages={pages}
                inheritedMode={selected ? inheritedMode(selected.kind) : 'first'}
              />
            </>
          ),
        }}
      >
        <div className="gesture-assignment-work">
          <ManagementFilterBar
            management={management}
            pageKey="gesture-assignments"
            filtersActive={
              !!modeFilter || kind !== 'all' || assignment !== 'all' || status !== 'all'
            }
            visible={visibleStacks.length}
            total={allTargets.length}
            clearDisabled={blocked}
            onClear={() => {
              if (visit) {
                delete visit.searches[kind];
                delete visit.modes[kind];
                delete visit.searches.all;
                delete visit.modes.all;
                visit.status = 'all';
              }
              selectMethod('all');
              selectAssignment('all');
              setStatus('all');
              setQuery('');
              setModeFilter('');
            }}
            search={
              visit && {
                value: query,
                onSearch: (value) => {
                  visit.searches[kind] = value;
                  setRevealedKey(undefined);
                  setQuery(value);
                },
                label: t('management.searchInputs'),
                clearOnEscape: true,
              }
            }
          />
          <GestureAssignmentList
            showBlock={kind === 'all' || kind === 'shortcuts'}
            methodFilter={
              blocked
                ? undefined
                : {
                    label: methodsLabel,
                    value: kind,
                    options: treeFilterOptions(methods),
                    onChange: selectMethod,
                  }
            }
            statusFilter={
              blocked
                ? undefined
                : {
                    label: t('gestureAssignments.state'),
                    value: status,
                    options: [
                      { value: 'all', label: t('gestureAssignments.allStates') },
                      ...Object.entries(gestureStatusLabels).map(([value, label]) => ({
                        value,
                        label: t(label),
                      })),
                    ],
                    onChange: (value) => {
                      const next = value as StatusFilter;
                      if (visit) visit.status = next;
                      setRevealedKey(undefined);
                      setStatus(next);
                    },
                  }
            }
            modeFilter={
              blocked
                ? undefined
                : {
                    label: t('settings.commandStacks.modeFilter'),
                    value: modeFilter,
                    allValue: '',
                    options: [
                      { value: '', label: t('settings.commandStacks.allModes') },
                      { value: 'inherit', label: t('settings.inputExecution.inherit') },
                      { value: 'first', label: t('settings.commandExecutionModeField.first') },
                      { value: 'count', label: t('settings.commandExecutionModeField.count') },
                      { value: 'all', label: t('settings.commandExecutionModeField.all') },
                    ],
                    onChange: (value) => {
                      if (visit) visit.modes[kind] = value;
                      setRevealedKey(undefined);
                      setModeFilter(value);
                    },
                  }
            }
            assignmentFilter={
              !blocked
                ? {
                    label: assignmentsLabel,
                    value: assignment,
                    options: treeFilterOptions(assignments),
                    onChange: selectAssignment,
                  }
                : undefined
            }
            rowHeight={management.layout.compact ? 32 : 40}
            grid={dataGridLayoutProps<GestureColumn>(layout, (update) =>
              updateLayout(update(committed.current)),
            )}
            stacks={visibleStacks}
            emptyText={
              query.trim() || modeFilter || assignment === 'unassigned' || status !== 'all'
                ? t('management.noMatchingInputs')
                : undefined
            }
            scrollPositions={visit?.scroll}
            targetInput={
              selected && triggerStackKey(selected) === targetInput ? targetInput : undefined
            }
            issues={issues}
            selected={selected && triggerStackKey(selected)}
            statusFor={statusFor}
            methodLabels={methodLabels}
            inheritedMode={inheritedMode}
            commands={commands}
            suspended={blocked}
            onSelect={selectInput}
            managementFilter={JSON.stringify([kind, assignment, status, query, modeFilter])}
            onEdit={edit}
            actions={actions}
            onMenu={openMenu}
          />
        </div>
      </PagePaneLayout>
      <SettingsStatusArea collapseWhenEmpty={true} detailsAppearance="icon" showMessages />
      {addMenu && !blocked && (
        <GestureMethodMenu
          opener={addMenu}
          close={() => setAddMenu(undefined)}
          select={chooseInput}
        />
      )}
      {menu && menuStack && (
        <ContextMenu
          title={t('gestureAssignments.actions')}
          opener={menu.opener}
          point={menu.point}
          close={() => setMenu(undefined)}
          items={actions(menuStack, menu.canPaste)}
        />
      )}
      {confirmation && (
        <SettingsDialog
          title={t(
            confirmation.kind === 'replace'
              ? 'gestureAssignments.replaceTitle'
              : 'settings.commandBindingList.delete',
          )}
          applyLabel={t(
            confirmation.kind === 'replace' ? 'gestureAssignments.replace' : 'common.delete',
          )}
          focusCancel
          applyAppearance="destructive"
          resolveReturnFocus={() =>
            element.current?.querySelector<HTMLElement>(
              '[data-gesture-input][aria-selected="true"]',
            ) ?? addButton.current
          }
          onClose={() => setConfirmation(undefined)}
          onApply={async () => {
            const trigger = triggerStackTitle(confirmation.stack);
            if (confirmation.kind === 'replace') {
              await invoke('replaceGestureAssignment', [confirmation.token]);
              setFeedback({ message: t('gestureAssignments.pasted', { trigger }) });
            } else {
              await invoke('deleteGestureAssignment', [confirmation.stack]);
              setFeedback({ message: t('gestureAssignments.deleted', { trigger }) });
            }
          }}
        >
          <p>
            {t(
              confirmation.kind === 'replace'
                ? 'gestureAssignments.replaceHint'
                : 'gestureAssignments.deleteHint',
              { trigger: triggerStackTitle(confirmation.stack) },
            )}
          </p>
        </SettingsDialog>
      )}
      {dialog && (
        <TriggerStackDialog
          settings={settings}
          initial={dialog.source}
          choosePurpose={
            dialog.purpose === 'move' || dialog.purpose === 'duplicate' ? dialog.purpose : undefined
          }
          unavailableInput={(input) =>
            issues.has(triggerStackKey({ kind: dialog.source.kind, input }))
          }
          original={dialog.original ?? null}
          initialStep={dialog.purpose === 'edit' ? 'commands' : 'trigger'}
          releaseSwipes={auxiliary.touchpadReleaseSwipes}
          inheritedMode={inheritedMode(dialog.source.kind)}
          commands={auxiliary.commands ?? []}
          applets={pages}
          onChange={onChange}
          onSaved={(input, deleted) => {
            const key = triggerStackKey({ kind: dialog.source.kind, input });
            selectInput(key);
            setRevealedKey(deleted ? undefined : key);
            focusSelection();
          }}
          onChooseInput={
            dialog.purpose === 'move' || dialog.purpose === 'duplicate'
              ? async (stack) => {
                  const source = dialog.source;
                  const current = stored.find(
                    (item) => triggerStackKey(item) === triggerStackKey(source),
                  );
                  if (
                    issues.has(triggerStackKey(source)) ||
                    JSON.stringify(source) !== JSON.stringify(current)
                  )
                    throw Error(t('settings.commandTriggers.conflict'));
                  const moving = dialog.purpose === 'move';
                  const value = {
                    ...source,
                    input: stack.input,
                    entries: moving
                      ? source.entries
                      : source.entries.map((entry) => ({ ...entry, id: crypto.randomUUID() })),
                  };
                  await onChange(applyTriggerStack(settings, value, moving ? source : undefined));
                  const key = triggerStackKey(stack);
                  selectInput(key);
                  setRevealedKey(key);
                  focusSelection();
                }
              : undefined
          }
          resolveReturnFocus={() =>
            dialog.purpose === 'add' && !dialog.fromRow
              ? addButton.current
              : (element.current?.querySelector<HTMLElement>(
                  '[data-gesture-input][aria-selected="true"]',
                ) ?? addButton.current)
          }
          onClose={() => setDialog(undefined)}
        />
      )}
    </section>
  );
}
