import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ManagementAssignmentTarget, ManagementView } from '../../shared/system-management';
import { shortcutPageChoices } from '../../shared/shortcut-pages';
import type { Settings } from '../../shared/contracts';
import type { SettingsPageAuxiliary } from '../../shared/settings-page';
import { filterCommandSelection } from '../../shared/command-selection';
import {
  commandCenterCatalog,
  commandCenterProviders,
  commandCenterProviderCounts,
  commandCenterAssignments,
  commandCenterAssignmentMatches,
  commandTriggerKinds,
  type CommandCenterAssignment,
  type CommandCenterTrigger,
  type CommandCenterProvider,
} from '../../shared/command-center';
import { commandTriggerBindings } from '../../shared/command-triggers';
import { Icon } from '../../shared/ui-icons';
import { useHostTranslation } from '../HostTranslation';
import {
  commandCategoryNames,
  commandCategoryTree,
  categoryPathLabel,
  categoryMatchesFilter,
  categoryFilterOptions,
} from '../../shared/command-category-tree';
import { commandCategoryItems } from './command-category-items';
import { PagePaneLayout } from '../page-panes/PagePaneLayout';
import {
  ManagementNavigation,
  treeFilterOptions,
  useCenterListScroll,
  useManagementCenter,
  type CenterListPositions,
} from './ManagementCenterNavigation';
import { ManagementVisits } from '../../shared/management-visits';
import { ManagementGesturePane } from './ManagementGesturePane';
import {
  managementCommandDragType,
  setManagementCommandDragImage,
} from './management-command-drag';
import { TreeView, TreeViewCount, type TreeViewItem } from '../ui/tree-view/TreeView';
import { ContextMenu } from '../ui/context-menu/ContextMenu';
import {
  commandColumnMinimumWidths,
  commandDetailMinWidth,
  commandDetailWidth,
  commandTargetBoundary,
  defaultCommandCenterLayout,
  isCommandDetailSection,
  type CommandCenterLayout,
  type CommandColumn,
  type CommandDetailSection,
  type CommandDetailSectionLayout,
} from '../../shared/command-center-layout';
import { DataGrid } from '../ui/data-grid/DataGrid';
import { dataGridLayoutProps } from '../ui/data-grid/data-grid-layout';
import { useItemNavigation } from '../ui/item-navigation/useItemNavigation';
import {
  navigationBackgroundClick,
  navigationBackgroundPointerDown,
} from '../ui/item-navigation/background';
import { ManagementFilterBar } from '../ui/management-list/ManagementDisplay';
import { SettingsStatusArea, useSettingsFeedback } from '../settings-ui/SettingsStatus';
import { DescriptionText } from '../settings-ui/DescriptionText';
import {
  CommandAssignmentDetails,
  triggerKindIcons,
  triggerKindKeys,
} from './CommandAssignmentDetails';
import type { BindingAddRequest } from './CommandBindingList';
import '../ui/navigation-pane/navigation-pane.css';
import './command-center.css';
import { ActionButton } from '../ui/controls/ActionButton';
import { IconButton } from '../ui/controls/IconButton';
import { DetailToolbar } from '../ui/page/DetailToolbar';
import { SettingsInput } from '../settings-ui/SettingsInput';
import '../settings-ui/settings-action-icon.css';

type CommandVisit = {
  query: string;
  provider: string;
  category?: string;
  assignment: CommandCenterAssignment;
  trigger: CommandCenterTrigger;
  selectedId?: string;
  opener?: string;
  scroll: CenterListPositions;
};
const visits = new ManagementVisits<CommandVisit>();

/** Existing commands and assignments, with independent discovery and detail panes. */
export function CommandsView({
  settings,
  onChange,
  auxiliary,
  busy,
  invoke,
  selectManagementView,
  headerActions,
}: {
  settings: Settings;
  onChange(settings: Settings): Promise<unknown>;
  auxiliary: SettingsPageAuxiliary;
  busy: boolean;
  invoke(name: string, args?: unknown[]): Promise<unknown>;
  selectManagementView(
    view: ManagementView,
    assignment?: ManagementAssignmentTarget,
  ): Promise<void>;
  headerActions?: HTMLDivElement | null;
}) {
  const { t } = useHostTranslation();
  const management = useManagementCenter(
    'commands',
    (action) =>
      action.type === 'select'
        ? selectManagementView(action.view, action.assignment)
        : invoke('saveManagementLayout', [action.layout]),
    auxiliary.commandCenter?.management,
  );
  const target = auxiliary.commandCenter?.target;
  const [remembered] = useState(() =>
    visits.open(auxiliary.commandCenter?.history, (last) =>
      last && !target
        ? { ...last, opener: undefined, scroll: new Map(last.scroll) }
        : {
            query: '',
            provider: target?.provider ?? 'all',
            assignment: 'all',
            trigger: 'all',
            selectedId: target?.commandId,
            scroll: new Map(),
          },
    ),
  );
  const [targetAnchor] = useState(() =>
    target?.commandId && !remembered?.scroll.has('commands')
      ? ({ key: target.commandId, align: 'start' } as const)
      : undefined,
  );
  const [draggedId, setDraggedId] = useState<string>();
  const element = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState(
    auxiliary.commandCenter?.layout ?? defaultCommandCenterLayout,
  );
  const layoutRef = useRef(layout);
  const [bindingsOutlet, setBindingsOutlet] = useState<HTMLDivElement | null>(null);
  const [targetOutlet, setTargetOutlet] = useState<HTMLDivElement | null>(null);
  const pendingLayouts = useRef(0);
  const resizing = useRef(false);
  const [layoutError, setLayoutError] = useState('');
  const [addRequest, setAddRequest] = useState<BindingAddRequest>();
  const requestTrigger = (
    commandId: string,
    optionId: BindingAddRequest['optionId'],
    opener: HTMLElement,
  ) => {
    setAddRequest({ commandId, optionId, opener, consumed: () => setAddRequest(undefined) });
  };
  const [menu, setMenu] = useState<{
    type: 'set' | 'command';
    id: string;
    label: string;
    opener: HTMLElement;
    point?: { x: number; y: number };
  }>();
  useEffect(() => {
    if (!pendingLayouts.current && !resizing.current && auxiliary.commandCenter) {
      layoutRef.current = auxiliary.commandCenter.layout;
      setLayout(layoutRef.current);
    }
  }, [auxiliary.commandCenter?.layout]);
  const saveLayout = (next: CommandCenterLayout) => {
    layoutRef.current = next;
    setLayout(next);
    setLayoutError('');
    pendingLayouts.current++;
    void invoke('saveCommandCenterLayout', [next])
      .catch(() => setLayoutError(t('commandCenter.layoutError')))
      .finally(() => pendingLayouts.current--);
  };
  useSettingsFeedback({
    error:
      layoutError ||
      (management.error && t(management.error)) ||
      (auxiliary.commandCenter?.unavailable ? t('commandCenter.layoutError') : ''),
    target: t('management.commands'),
  });
  const [query, setQuery] = useState(remembered?.query ?? '');
  const [reloading, setReloading] = useState(false);
  const reloadPending = useRef(false);
  const [reloadError, setReloadError] = useState('');
  const [sourceError, setSourceError] = useState('');
  const [opening, setOpening] = useState<string>();
  const openingPending = useRef(false);
  useSettingsFeedback({
    error:
      reloadError ||
      sourceError ||
      auxiliary.commandSets?.problems
        .map((problem) => `${problem.file}: ${problem.message}`)
        .join('\n'),
    target: t('commandSets.title'),
  });
  const reloadSets = async () => {
    if (reloadPending.current) return;
    reloadPending.current = true;
    setReloading(true);
    setReloadError('');
    setSourceError('');
    try {
      await invoke('reloadCommandSets');
    } catch {
      setReloadError(t('commandSets.readFailed'));
    } finally {
      reloadPending.current = false;
      setReloading(false);
    }
  };
  const openSource = async (id: string) => {
    if (busy || openingPending.current) return;
    openingPending.current = true;
    setOpening(id);
    setSourceError('');
    try {
      await invoke('openCommandSetSource', [id]);
    } catch {
      setSourceError(t('commandSets.openFailed'));
    } finally {
      openingPending.current = false;
      setOpening(undefined);
    }
  };
  const [provider, setProvider] = useState(remembered?.provider ?? 'all');
  const [category, setCategory] = useState(remembered?.category ?? 'all');
  const [assignment, setAssignment] = useState<CommandCenterAssignment>(
    remembered?.assignment ?? 'all',
  );
  const [trigger, setTrigger] = useState<CommandCenterTrigger>(remembered?.trigger ?? 'all');
  const [selectedId, setSelectedId] = useState(remembered?.selectedId);
  useLayoutEffect(() => {
    if (remembered)
      Object.assign(remembered, {
        query,
        provider,
        category,
        assignment,
        trigger,
        selectedId,
      });
  }, [remembered, query, provider, category, assignment, trigger, selectedId]);

  useLayoutEffect(() => {
    if (!target || target.provider !== remembered?.provider) return;
    const ancestors = new Set<string>();
    if (target.provider.startsWith('core-plugin:')) ancestors.add('group:plugins');
    if (target.provider.startsWith('applet:')) ancestors.add('group:applets');
    if (target.provider.startsWith('set:')) {
      ancestors.add('group:sets');
      const set = auxiliary.commandSets?.sets.find((s) => 'set:' + s.id === target.provider);
      const folders = set?.file.split('/').slice(0, -1) ?? [];
      folders.forEach((_, i) => ancestors.add('set-folder:' + folders.slice(0, i + 1).join('/')));
    }
    const before = layoutRef.current.collapsed;
    const collapsed = before.filter((id) => !ancestors.has(id));
    if (collapsed.length !== before.length) saveLayout({ ...layoutRef.current, collapsed });
  }, [remembered, target?.provider]);
  const catalog = useMemo(
    () =>
      commandCenterCatalog(
        auxiliary.commands ?? [],
        auxiliary.commandPins ?? [],
        auxiliary.commandSets?.sets ?? [],
      ),
    [auxiliary.commands, auxiliary.commandPins, auxiliary.commandSets],
  );
  const assignments = useMemo(
    () => commandCenterAssignments(commandTriggerBindings(settings)),
    [settings],
  );
  const base = useMemo(
    () =>
      filterCommandSelection(catalog, query, 'all').filter((entry) =>
        commandCenterAssignmentMatches(entry.command.id, assignments, assignment, trigger),
      ),
    [catalog, query, assignments, assignment, trigger],
  );
  const categoryMatches = useMemo(
    () => base.filter((entry) => entry.providers.includes(provider)),
    [base, provider],
  );
  const filtered = useMemo(
    () => categoryMatches.filter((entry) => categoryMatchesFilter(entry.category, category)),
    [categoryMatches, category],
  );
  const rowKeys = useMemo(() => filtered.map((entry) => entry.command.id), [filtered]);
  const menuAvailable =
    menu?.type === 'set'
      ? auxiliary.commandSets?.sets.some((set) => set.id === menu.id)
      : !!menu && rowKeys.includes(menu.id);
  useEffect(() => {
    if (menu && !menuAvailable) setMenu(undefined);
  }, [menu, menuAvailable]);
  // Retain the user's selection if a temporary filter hides it, but never show unrelated details.
  const selected = filtered.find((entry) => entry.command.id === selectedId);
  const detailBody = useRef<HTMLDivElement>(null);
  const bindingsBody = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    for (const body of [detailBody.current, bindingsBody.current]) {
      const viewport = body?.closest<HTMLElement>(
        '[data-section-viewport]:not([data-sticky-headings])',
      );
      if (viewport) viewport.scrollTop = 0;
    }
  }, [selected?.command.id]);
  const openDefinition = (definitionId: string) =>
    void selectManagementView('custom-commands', { view: 'custom-commands', definitionId }).catch(
      (error) => setSourceError(String(error)),
    );
  const menuDefinition =
    menu?.type === 'command'
      ? filtered.find((entry) => entry.command.id === menu.id)?.command.customDefinitionId
      : undefined;
  const selectedSet = auxiliary.commandSets?.sets.find(
    (set) => set.id === selected?.command.commandSetId,
  );
  const categories = useMemo(() => commandCategoryTree(commandCategoryNames(catalog)), [catalog]);
  const providerCounts = commandCenterProviderCounts(
    base.filter((entry) => categoryMatchesFilter(entry.category, category)),
  );
  const providerNode = (node: CommandCenterProvider): TreeViewItem => ({
    id: node.id,
    label: node.label,
    title: node.file ?? node.label,
    icon:
      node.kind === 'host' ? (
        <Icon name="home" />
      ) : node.kind === 'plugins' || node.kind === 'applets' ? (
        <Icon name="extensions" />
      ) : node.kind === 'sets' ? (
        <Icon name="folder" />
      ) : undefined,
    status: <TreeViewCount>{providerCounts.get(node.id) ?? 0}</TreeViewCount>,
    children: node.children?.map(providerNode),
    expanded: !layout.collapsed.includes(node.id),
    onDoubleClick: node.setId ? () => void openSource(node.setId!) : undefined,
    contextMenu: node.setId
      ? (opener, point) => {
          setProvider(node.id);
          setMenu({ type: 'set', id: node.setId!, label: node.label, opener, point });
        }
      : undefined,
  });
  const providerItems = commandCenterProviders(
    catalog,
    auxiliary.commandSets?.sets ?? [],
  ).map(providerNode);
  const categoryItems = useMemo(
    () => commandCategoryItems(categories, categoryMatches, layout.collapsed),
    [categories, categoryMatches, layout.collapsed],
  );
  const [requestedRow, setRequestedRow] = useState<string>();
  const navigation = useItemNavigation({
    items: filtered.map((entry) => entry.command),
    ensureRendered: (item) => setRequestedRow(item.id),
    selectedId: selected?.command.id,
    suspended: !!menu,
    onActivate: (item) => setSelectedId(item.id),
    onPointerSelect: (item) => setSelectedId(item.id),
    onNavigate: (item) => setSelectedId(item.id),
  });
  const listViewport = navigation.rootProps.ref;
  const focusedTarget = useRef(false);
  useLayoutEffect(() => {
    if (!management.interactive || (!target && !remembered?.opener) || focusedTarget.current)
      return;
    focusedTarget.current = true;
    const opener =
      remembered?.opener &&
      element.current?.querySelector<HTMLElement>(
        `[data-open-binding="${CSS.escape(remembered.opener)}"]`,
      );
    if (opener) {
      opener.focus();
      return;
    }
    const heading =
      target?.commandId && element.current?.querySelector<HTMLElement>('.command-center-detail h2');
    if (heading) {
      heading.focus();
      return;
    }
    const list = listViewport.current;
    (list?.querySelector<HTMLElement>('[data-navigation-item][tabindex="0"]') ?? list)?.focus({
      preventScroll: true,
    });
  }, [management.interactive, target, remembered, listViewport]);
  const scroll = useCenterListScroll(
    'commands',
    listViewport,
    JSON.stringify([query, provider, category, assignment, trigger]),
    rowKeys,
    remembered?.scroll,
    targetAnchor,
  );
  const openRowMenu = (index: number, opener: HTMLElement, point?: { x: number; y: number }) => {
    const { id, title } = filtered[index].command;
    navigation.focusItem(id, false);
    setMenu({ type: 'command', id, label: title, opener, point });
  };
  const tree = (label: string, items: TreeViewItem[], id: string, select: (id: string) => void) => (
    <TreeView
      label={label}
      items={items}
      selectedId={id}
      onSelect={select}
      onExpandedChange={(id, value) =>
        saveLayout({
          ...layoutRef.current,
          collapsed: value
            ? layoutRef.current.collapsed.filter((key) => key !== id)
            : [...new Set([...layoutRef.current.collapsed, id])],
        })
      }
      expansionLabel={(item, value) =>
        t(value ? 'commandCenter.collapse' : 'commandCenter.expand', { name: item.label })
      }
    />
  );
  // Later sections split farther left, keeping the command details at the right edge.
  const splitColumns = ([
    {
      id: 'trigger-targets',
      title: t('management.triggerTargets'),
      widthLabel: t('management.targetWidth'),
      bodyRef: setTargetOutlet,
    },
    {
      id: 'command-bindings',
      title: t('management.commandBindings'),
      widthLabel: t('management.commandBindingsWidth'),
      bodyRef: setBindingsOutlet,
    },
  ] as const).filter(({ id }) => layout.detailSections?.[id]?.startsColumn);
  const changeDetailSection = (
    id: string,
    change: CommandDetailSectionLayout,
    commit = true,
  ) => {
    if (!isCommandDetailSection(id)) return;
    const current = layoutRef.current;
    const next = {
      ...current,
      detailSections: {
        ...current.detailSections,
        [id]: { ...current.detailSections?.[id], ...change },
      },
    };
    if (commit) saveLayout(next);
    else {
      layoutRef.current = next;
      setLayout(next);
    }
  };
  const detailColumn = (id: CommandDetailSection, widthLabel: string) => ({
    className: 'management-command-pane',
    showHeader: false,
    open: true,
    width: commandDetailWidth(layout, id),
    minWidth: commandDetailMinWidth,
    preserveWidth: splitColumns.length > 0,
    widthLabel,
    onResizing: (active: boolean) => {
      resizing.current = active;
    },
    onWidth: (width: number, commit: boolean) => changeDetailSection(id, { width }, commit),
  });
  const actions = (
    <>
      <ActionButton
        disabled={busy}
        pending={reloading}
        pendingIndicator="center"
        title={t('management.reloadLocalCommandSetsHint')}
        aria-description={t('management.reloadLocalCommandSetsHint')}
        onClick={() => void reloadSets()}
      >
        <Icon name="refresh" size={15} />
        {t('management.refreshLatest')}
      </ActionButton>
    </>
  );
  return (
    <section
      className="command-center navigation-page"
      data-testid="command-center"
      aria-label={t('management.commands')}
    >
      {headerActions && createPortal(actions, headerActions)}
      <PagePaneLayout
        additionalLeft={management.additionalPanes}
        preserveLeftWidth
        element={element}
        mainMinWidth={280}
        left={{
          open: true,
          title: t('commandCenter.providers'),
          ...management.primaryWidth,
          closable: false,
          showHeader: false,
          onResizing: (active) => {
            resizing.current = active;
          },
          className: 'command-center-navigation',
          children: (
            <ManagementNavigation
              management={management}
              toolbarClassName="navigation-heading"
              first={{
                label: t('commandCenter.providers'),
                children: tree(t('commandCenter.providers'), providerItems, provider, setProvider),
              }}
              second={{
                label: t('commandCenter.categories'),
                children: tree(t('commandCenter.categories'), categoryItems, category, setCategory),
              }}
            />
          ),
        }}
        additionalRight={splitColumns.map(({ id, title, widthLabel, bodyRef }) => ({
          ...detailColumn(id, widthLabel),
          id,
          title,
          bodyRef,
          children: null,
        }))}
        right={{
          ...detailColumn('command-details', t('pagePanels.rightWidth')),
          title: splitColumns.length ? t('commandCenter.details') : t('management.commandActions'),
          children: (
            <ManagementGesturePane
              settings={settings}
              onChange={onChange}
              commands={auxiliary.commands ?? []}
              applets={shortcutPageChoices(auxiliary.applets ?? [])}
              issues={auxiliary.commandCenter?.gestureFileIssues}
              inheritedModes={auxiliary.triggerExecutionModes}
              releaseSwipes={auxiliary.touchpadReleaseSwipes}
              selected={selected?.command}
              dragged={
                draggedId
                  ? filtered.find((entry) => entry.command.id === draggedId)?.command
                  : undefined
              }
              busy={busy}
              bindingsBoundary={
                layout.detailSections?.['command-bindings']?.boundary ?? { pinned: true }
              }
              targetBoundary={commandTargetBoundary(layout)}
              onBoundaryChange={(id, boundary) => changeDetailSection(id, { boundary })}
              collapse={{
                minimized: management.collapsedSections,
                toggle: (id) => {
                  if (isCommandDetailSection(id)) management.changeSectionCollapse(id);
                },
              }}
              column={{
                direction: 'left',
                starts: splitColumns.map(({ id }) => id),
                outlets: { 'command-bindings': bindingsOutlet, 'trigger-targets': targetOutlet },
                splitLabel: t('management.splitLeft'),
                joinLabel: t('management.joinColumns'),
                toggle: (id) =>
                  changeDetailSection(id, { startsColumn: !splitColumns.some((col) => col.id === id) }),
              }}
              detailActions={
                selected &&
                (selected.command.customDefinitionId || selectedSet) && (
                  <DetailToolbar aria-label={t('commandCenter.details')}>
                    {selected.command.customDefinitionId && (
                      <IconButton
                        icon="external-link"
                        label={t('management.openDefinition')}
                        showLabel
                        onClick={() => openDefinition(selected.command.customDefinitionId!)}
                      />
                    )}
                    {selectedSet && (
                      <IconButton
                        icon={opening === selectedSet.id ? 'refresh' : 'external-link'}
                        label={t('commandSets.openSource')}
                        showLabel
                        disabled={busy || !!opening}
                        aria-busy={opening === selectedSet.id || undefined}
                        data-action-state={opening === selectedSet.id ? 'pending' : undefined}
                        onClick={() => void openSource(selectedSet.id)}
                      />
                    )}
                  </DetailToolbar>
                )
              }
              details={
                selected ? (
                  <div
                    ref={detailBody}
                    className="command-center-detail management-detail-scroll"
                    data-testid="command-center-detail"
                  >
                    <h2 tabIndex={-1}>{selected.command.title}</h2>
                    {!selected.command.available && (
                      <p className="muted">
                        {selected.command.disabledReason ||
                          t('settings.commandBindingList.unavailable')}
                      </p>
                    )}
                    {selected.command.description && (
                      <p className="command-center-description">
                        <DescriptionText text={selected.command.description} />
                      </p>
                    )}
                    <p className="command-center-metadata">
                      {selected.providerTitle} · {categoryPathLabel(selected.category)}
                    </p>
                    <div className="command-center-info">
                      <label className="command-center-id-field">
                        <span>{t('management.commandId')}</span>
                        <SettingsInput
                          className="command-center-id"
                          value={selected.command.id}
                          readOnly
                          spellCheck={false}
                        />
                      </label>
                      {selectedSet && (
                        <small>
                          {t('commandSets.sourceFile')}: {selectedSet.file}
                        </small>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="command-center-empty">{t('management.selectCommand')}</p>
                )
              }
              bindings={(reveal) =>
                selected && (
                  <div
                    ref={bindingsBody}
                    className="command-center-bindings"
                    data-testid="command-center-bindings"
                  >
                    <CommandAssignmentDetails
                      key={selected.command.id}
                      commandId={selected.command.id}
                      addRequest={addRequest}
                      onRevealInput={reveal}
                      onOpenInput={(row, kind, input) => {
                        if (remembered) remembered.opener = row;
                        void selectManagementView('gesture-assignments', {
                          view: 'gesture-assignments',
                          kind,
                          input,
                        }).catch(() => setSourceError(t('management.openError')));
                      }}
                      settings={settings}
                      onChange={onChange}
                      commands={auxiliary.commands ?? []}
                      applets={auxiliary.applets ?? []}
                      statuses={auxiliary.statuses ?? []}
                      issues={auxiliary.commandCenter?.gestureFileIssues}
                      inheritedModes={auxiliary.triggerExecutionModes}
                      triggerEnablement={auxiliary.triggerEnablement}
                      releaseSwipes={auxiliary.touchpadReleaseSwipes}
                      touchpadInputEnablement={auxiliary.touchpadInputEnablement}
                    />
                  </div>
                )
              }
            />
          ),
        }}
      >
        <div
          className="command-center-main"
          onClick={navigationBackgroundClick}
          onPointerDownCapture={navigationBackgroundPointerDown}
        >
          <ManagementFilterBar
            management={management}
            pageKey="command-center"
            search={{
              value: query,
              onSearch: setQuery,
              label: t('settings.commandSelection.search'),
              placeholder: t('settings.commandSelection.searchPlaceholder'),
            }}
            filtersActive={
              provider !== 'all' || category !== 'all' || assignment !== 'all' || trigger !== 'all'
            }
            visible={filtered.length}
            total={catalog.length}
            onClear={() => {
              setQuery('');
              setProvider('all');
              setCategory('all');
              setAssignment('all');
              setTrigger('all');
            }}
          />
          <div
            {...navigation.rootProps}
            tabIndex={-1}
            onFocusCapture={(event) => {
              navigation.rootProps.onFocusCapture(event);
              if (requestedRow) setRequestedRow(undefined);
            }}
            className="management-grid-viewport command-center-list"
          >
            <DataGrid<CommandColumn>
              label={t('commandCenter.commands')}
              viewport={listViewport}
              initialAnchor={scroll.initialAnchor}
              preserveScrollOffset={scroll.preserveScrollOffset}
              stacked="auto"
              columns={[
                {
                  id: 'name',
                  label: t('commandCenter.column.name'),
                  width: 178,
                  minWidth: commandColumnMinimumWidths.name,
                  rowHeader: true,
                  grow: 3,
                },
                {
                  id: 'provider',
                  label: t('commandCenter.column.provider'),
                  filters: [
                    {
                      label: t('commandCenter.providers'),
                      value: provider,
                      options: treeFilterOptions(providerItems),
                      onChange: setProvider,
                    },
                  ],
                  width: 136,
                  minWidth: commandColumnMinimumWidths.provider,
                  grow: 1,
                },
                {
                  id: 'category',
                  label: t('commandCenter.categories'),
                  filters: [
                    {
                      label: t('commandCenter.categories'),
                      value: category,
                      options: categoryFilterOptions(categories),
                      onChange: setCategory,
                    },
                  ],
                  width: 112,
                  minWidth: commandColumnMinimumWidths.category,
                  grow: 1,
                },
                {
                  id: 'triggers',
                  label: t('commandCenter.column.triggers'),
                  width: 100,
                  minWidth: commandColumnMinimumWidths.triggers,
                  filters: [
                    {
                      label: t('commandCenter.assignmentState'),
                      description: t('commandCenter.assignmentHint'),
                      value: assignment,
                      options: [
                        { value: 'all', label: t('commandCenter.allAssignments') },
                        { value: 'assigned', label: t('commandCenter.assigned') },
                        { value: 'unassigned', label: t('commandCenter.unassigned') },
                      ],
                      onChange: (value) => setAssignment(value as CommandCenterAssignment),
                    },
                    {
                      label: t('commandCenter.triggerKind'),
                      value: trigger,
                      options: [
                        { value: 'all', label: t('commandCenter.allTriggerKinds') },
                        ...commandTriggerKinds.map((value) => ({
                          value,
                          label: t(`commandCenter.trigger.${value}`),
                        })),
                      ],
                      onChange: (value) => setTrigger(value as CommandCenterTrigger),
                    },
                  ],
                },
              ]}
              {...dataGridLayoutProps<CommandColumn>(layout, (update) =>
                saveLayout({ ...layoutRef.current, ...update(layoutRef.current) }),
              )}
              onReturnToRow={() => {
                if (navigation.activeId) navigation.focusItem(navigation.activeId);
                else listViewport.current?.querySelector('table')?.focus();
              }}
              rowKeys={rowKeys}
              retainedKey={requestedRow ?? navigation.activeId}
              estimatedRowHeight={management.layout.compact ? 56 : 64}
              rowProps={(index) => ({
                ...navigation.itemProps(rowKeys[index], { nativeDrag: true }),
                'data-command-id': rowKeys[index],
                'aria-selected': selected?.command.id === rowKeys[index],
                className: 'command-center-row',
                draggable: true,
                onDragStart(event) {
                  const id = rowKeys[index];
                  event.dataTransfer.setData(managementCommandDragType, id);
                  event.dataTransfer.effectAllowed = 'copy';
                  setManagementCommandDragImage(event.dataTransfer, filtered[index].command.title);
                  setDraggedId(id);
                  setSelectedId(id);
                },
                onDragEnd() {
                  setDraggedId(undefined);
                },
                onContextMenu(event) {
                  event.preventDefault();
                  openRowMenu(index, event.currentTarget, { x: event.clientX, y: event.clientY });
                },
                onKeyDown(event) {
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                    event.preventDefault();
                    event.stopPropagation();
                    openRowMenu(index, event.currentTarget);
                  }
                },
              })}
              renderCell={(index, column) => {
                const entry = filtered[index];
                if (column === 'provider') return entry.providerTitle;
                if (column === 'category') return categoryPathLabel(entry.category);
                if (column === 'triggers') {
                  const count = assignments.get(entry.command.id)?.[trigger] ?? 0;
                  if (!count) return null;
                  return (
                    <span className="command-center-assigned">
                      <span data-count-label="table">
                        {t('commandCenter.assignmentCount', { count })}
                      </span>
                      <span data-count-label="stacked">
                        {t('commandCenter.assignments', { count })}
                      </span>
                    </span>
                  );
                }
                return (
                  <>
                    <strong>{entry.command.title}</strong>
                    {entry.description && (
                      <span className="command-center-summary">{entry.description}</span>
                    )}
                    {!entry.command.available && (
                      <span className="command-center-metadata">
                        {t('settings.commandBindingList.unavailable')}
                      </span>
                    )}
                  </>
                );
              }}
              empty={
                <p className="command-center-empty">{t('settings.commandBindingList.empty')}</p>
              }
            />
          </div>
        </div>
      </PagePaneLayout>
      {menu && menuAvailable && (
        <ContextMenu
          title={menu.label}
          opener={menu.opener}
          point={menu.point}
          close={() => setMenu(undefined)}
          items={
            menu.type === 'set'
              ? [
                  {
                    label: t('commandSets.openSource'),
                    icon: 'external-link',
                    disabled: busy || !!opening,
                    run: () => void openSource(menu.id),
                  },
                ]
              : [
                  ...(menuDefinition
                    ? [
                        {
                          label: t('management.openDefinition'),
                          icon: 'external-link' as const,
                          run: () => openDefinition(menuDefinition),
                        },
                      ]
                    : []),
                  ...commandTriggerKinds.map((kind) => ({
                    label: t('settings.commandTriggers.addType', {
                      kind: t(triggerKindKeys[kind]),
                    }),
                    icon: triggerKindIcons[kind],
                    disabled: busy,
                    run: () => {
                      setSelectedId(menu.id);
                      requestTrigger(menu.id, kind, menu.opener);
                    },
                  })),
                ]
          }
        />
      )}
      <SettingsStatusArea collapseWhenEmpty showMessages />
    </section>
  );
}
