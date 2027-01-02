import {
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from 'react';
import {
  defaultManagementLayout,
  managementSplitSections,
  managementSectionKey,
  managementCenters,
  managementExtensions,
  managementDefaultWidth,
  managementListMinimums,
  managementMinWidth,
  type AppletListMode,
  type ManagementAction,
  type ManagementCollapseKey,
  type ManagementLayout,
  type ManagementListColumn,
  type ManagementListView,
  type ManagementPresentation,
  type ManagementSectionKey,
  type ManagementSplitSection,
  type ManagementView,
} from '../../shared/system-management';
import { commandTriggerKinds } from '../../shared/command-triggers';
import type { GestureAssignmentMethod } from '../../shared/gesture-assignment-layout';
import type { SectionBoundary } from '../../shared/section-scroll-layout';
import { useHostTranslation } from '../HostTranslation';
import { Icon } from '../Icon';
import { centers } from './CenterPageHeader';
import { triggerKindIcons } from './CommandAssignmentDetails';
import { gestureMethodLabels } from './gesture-assignment-targets';
import { ManagementViewInteractive } from './ManagementViewInteractive';
import { useManagementDisplay } from '../ui/management-list/ManagementDisplay';
import { TreeView, TreeViewCount, type TreeViewItem } from '../ui/tree-view/TreeView';
import type { SectionScrollPositions } from '../ui/split-scroll/SectionScroll';
export { useCenterListScroll, type CenterListPositions } from '../ui/management-list/useCenterListScroll';
import type { DataGridFilter } from '../ui/data-grid/DataGridFilterButton';
import { dataGridLayoutProps } from '../ui/data-grid/data-grid-layout';
import type { PagePaneSlot } from '../page-panes/PagePaneLayout';
import { usePagePaneWidth } from '../page-panes/usePagePaneWidth';
import {
  PairedSplitScroll,
  SplitScrollContainer,
  type SplitScrollPane,
} from '../ui/split-scroll/SplitScrollContainer';

/** A column menu includes selectable descendants even when the sidebar tree is collapsed. */
export function treeFilterOptions(items: readonly TreeViewItem[]): DataGridFilter['options'] {
  return items.flatMap((item) => [
    ...(item.selectable === false || item.disabled || item.activationDisabled
      ? []
      : [{ value: item.id, label: item.label }]),
    ...treeFilterOptions(item.children ?? []),
  ]);
}

const sidebarScroll: Record<ManagementView, SectionScrollPositions> = {
  'core-plugins': new Map(),
  'applet-management': new Map(),
  jobs: new Map(),
  notifications: new Map(),
  logs: new Map(),
  commands: new Map(),
  'gesture-assignments': new Map(),
  'command-sets': new Map(),
  'custom-commands': new Map(),
};

type ManagementSelection = Extract<ManagementAction['action'], { type: 'select' }>;
let focusDestination: ManagementSelection | undefined;
let expandedBranches = new Set(['commands', 'gesture-assignments', 'applet-management']);

/** The active host page is the sole writer of system management presentation. */
export function useManagementCenter(
  view: ManagementView,
  connection: string | ((action: ManagementAction['action']) => Promise<unknown>),
  presentation?: ManagementPresentation,
) {
  const { t } = useHostTranslation();
  const [layout, setLayout] = useState(presentation?.layout ?? defaultManagementLayout);
  const [columnOutlets, setColumnOutlets] = useState<Record<string, HTMLDivElement | null>>({});
  const columns = useMemo(
    () =>
      managementSplitSections(view).map((id) => ({
        id,
        bodyRef: (node: HTMLDivElement | null) =>
          setColumnOutlets((old) => (old[id] === node ? old : { ...old, [id]: node })),
      })),
    [view],
  );
  const confirmed = useRef(layout);
  const currentLayout = useRef(layout);
  const pending = useRef(0);
  const pendingSave = useRef<Promise<void> | undefined>(undefined);
  const [error, setError] = useState<'management.layoutError' | 'management.openError'>();
  const active = !!presentation;
  const interactive = useContext(ManagementViewInteractive);
  const send = (action: ManagementAction['action']) =>
    typeof connection === 'function'
      ? connection(action)
      : window.dock.pages.act({ id: connection, type: 'management', action });
  const change = (
    update: ManagementLayout | ((current: ManagementLayout) => ManagementLayout),
    commit = true,
  ) => {
    if (!active || !interactive) return;
    const next = typeof update === 'function' ? update(currentLayout.current) : update;
    currentLayout.current = next;
    setLayout(next);
    if (!commit) return;
    const request = ++pending.current;
    setError(undefined);
    const save = () =>
      send({ type: 'layout', layout: next })
        .then(() => {
          confirmed.current = next;
        })
        .catch(() => {
          if (pending.current === request) {
            currentLayout.current = confirmed.current;
            setLayout(confirmed.current);
            setError('management.layoutError');
          }
        });
    const work = pendingSave.current ? pendingSave.current.then(save) : save();
    pendingSave.current = work;
    void work.then(() => {
      if (pendingSave.current === work) pendingSave.current = undefined;
    });
  };
  const select = async (target: ManagementView, assignment?: ManagementSelection['assignment']) => {
    if (!active || !interactive || target === view) return;
    const selection: ManagementSelection = {
      type: 'select',
      view: target,
      ...(assignment && { assignment }),
    };
    focusDestination = selection;
    // A new view reads its layout from the host when it opens.
    while (pendingSave.current) await pendingSave.current;
    if (focusDestination !== selection) return;
    await send(selection).catch(() => {
      if (focusDestination === selection) focusDestination = undefined;
      setError('management.openError');
    });
  };
  const starts = (layout.columnStarts?.[view] ?? []).filter((id) =>
    columns.some((column) => column.id === id),
  );
  const columnSize = (id: ManagementSplitSection | 'input-tools') => {
    const key = managementSectionKey(view, id);
    return {
      width: layout.sectionWidths[key] ?? managementDefaultWidth,
      minWidth: managementMinWidth,
      onWidth: (width: number, commit: boolean) =>
        change(
          (current) => ({ ...current, sectionWidths: { ...current.sectionWidths, [key]: width } }),
          commit,
        ),
    };
  };
  const display = useManagementDisplay(active && interactive, layout, change);
  const collapsedSections = useMemo(
    () => new Set(layout.collapsedSections),
    [layout.collapsedSections],
  );
  const additionalPanes: (PagePaneSlot & { id: string })[] = active
    ? columns
        .filter(({ id }) => starts.includes(id))
        .map(({ id, bodyRef }, index) => ({
          id,
          bodyRef,
          open: true,
          title: t('management.columnPane', { column: index + 2 }),
          ...columnSize(id),
          widthLabel: t('management.columnWidth', { column: index + 2 }),
          showHeader: false,
          children: null,
        }))
    : [];
  return {
    view,
    active,
    interactive,
    layout,
    change,
    collapsedSections,
    appletCounts: presentation?.appletCounts,
    changeSectionCollapse(key: ManagementCollapseKey, collapsed?: boolean) {
      change((current) => {
        const keys = new Set(current.collapsedSections);
        const next = collapsed ?? !keys.has(key);
        if (next) keys.add(key);
        else keys.delete(key);
        return { ...current, collapsedSections: [...keys] };
      });
    },
    select,
    display,
    columnOutlets,
    starts,
    additionalPanes,
    primaryWidth: {
      ...columnSize('input-tools'),
      widthLabel: t('management.sidebarWidth'),
    },
    toggleColumn(id: string) {
      change((current) => {
        const columnStarts = { ...current.columnStarts };
        const starts = columnStarts[view] ?? [];
        const next = columns
          .map((column) => column.id)
          .filter((start) => (start === id ? !starts.includes(start) : starts.includes(start)));
        if (next.length) columnStarts[view] = next;
        else delete columnStarts[view];
        return { ...current, columnStarts };
      });
    },
    error:
      error ?? (presentation?.layoutUnavailable ? ('management.layoutError' as const) : undefined),
  };
}
type ManagementCenter = ReturnType<typeof useManagementCenter>;

export function useManagementListLayout<View extends ManagementListView>(
  management: ManagementCenter,
  view: View,
) {
  const list = management.layout.lists?.[view];
  const detailWidth = list?.detailWidth ?? 360;
  const change = (patch: { detailWidth?: number; detailSplit?: SectionBoundary }) =>
    management.change((current) => ({
      ...current,
      lists: { ...current.lists, [view]: { ...current.lists?.[view], ...patch } },
    }));
  const detailPane = usePagePaneWidth(detailWidth, (width) => change({ detailWidth: width }));

  return {
    list,
    change,
    grid: dataGridLayoutProps<ManagementListColumn<View>>(list, (update) =>
      management.change((current) => ({
        ...current,
        lists: {
          ...current.lists,
          [view]: { ...current.lists?.[view], ...update(current.lists?.[view]) },
        },
      })),
    ),
    detailPane: { ...detailPane, minWidth: managementListMinimums[view].detail },
  };
}

export function CenterNavigation({
  management,
  ...paired
}: ComponentProps<typeof PairedSplitScroll> & { management: ManagementCenter }) {
  if (!management.active) return <SplitScrollContainer {...paired} />;
  return (
    <ManagementNavigation
      management={management}
      first={paired.first}
      second={paired.second}
      toolbarClassName={paired.toolbarClassName}
    />
  );
}

export function ManagementNavigation({
  management,
  first,
  second,
  gestureNavigation,
  appletNavigation,
  toolbarClassName = 'navigation-heading',
}: {
  management: ManagementCenter;
  first?: SplitScrollPane;
  second?: SplitScrollPane;
  appletNavigation?: {
    mode: AppletListMode;
    select(mode: AppletListMode): void;
    counts: { installed: number; catalog?: number };
  };
  gestureNavigation?: {
    method: GestureAssignmentMethod;
    select(method: GestureAssignmentMethod): void;
    disabled: boolean;
  };
  toolbarClassName?: string;
}) {
  const { t } = useHostTranslation();
  const tree = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(() =>
    appletNavigation ? new Set(expandedBranches).add('applet-management') : expandedBranches,
  );
  const { view, layout, active, interactive } = management;
  const sectionKeys = useMemo(
    () =>
      new Map<string, ManagementSectionKey>(
        managementSplitSections(view).map((id) => [id, managementSectionKey(view, id)]),
      ),
    [view],
  );
  const minimized = useMemo(() => {
    const keys = new Set(layout.collapsedSections);
    const ids = new Set<string>();
    if (keys.has('input-tools')) ids.add('input-tools');
    for (const [id, key] of sectionKeys) if (keys.has(key)) ids.add(id);
    return ids;
  }, [layout.collapsedSections, sectionKeys]);
  useLayoutEffect(() => {
    const selection = focusDestination;
    if (active && interactive && selection?.view === view) {
      const selected = tree.current?.querySelector<HTMLElement>(
        '[role="treeitem"][aria-selected="true"]',
      );
      selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const frame = requestAnimationFrame(() => {
        if (focusDestination !== selection) return;
        selected?.focus({ preventScroll: true });
        focusDestination = undefined;
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [view, active, interactive]);
  const destination = (target: ManagementView): TreeViewItem => ({
    id: target,
    label: t(centers[target].title),
    icon: <Icon name={centers[target].icon} />,
  });
  const gestureRows = commandTriggerKinds.map((method) => ({
    id: 'gesture-assignments:' + method,
    method,
    label: t(gestureMethodLabels[method]),
    icon: <Icon name={triggerKindIcons[method]} />,
    activationDisabled: gestureNavigation?.disabled,
  }));
  const appletRows = (['installed', 'catalog'] as const).map((mode) => ({
    id: 'applet-management:' + mode,
    mode,
    label: t(mode === 'installed' ? 'management.appletsInstalled' : 'management.appletsCatalog'),
    status: <TreeViewCount>{(appletNavigation?.counts ?? management.appletCounts)?.[mode] ?? '—'}</TreeViewCount>,
  }));
  const expand = (branch: string, open: boolean) => {
    const next = new Set(expandedBranches);
    if (open) next.add(branch);
    else next.delete(branch);
    expandedBranches = next;
    setExpanded(next);
  };
  const selectDestination = (id: string) => {
    const child = appletRows.find((item) => item.id === id);
    if (child) {
      if (appletNavigation) appletNavigation.select(child.mode);
      else void management.select('applet-management', { view: 'applet-management', mode: child.mode });
      return;
    }
    if (id === 'applet-management') expand(id, true);
    const method =
      id === 'gesture-assignments' ? 'all' : gestureRows.find((row) => row.id === id)?.method;
    if (!method) {
      void management.select(id as ManagementView);
    } else if (gestureNavigation) {
      gestureNavigation.select(method);
    } else {
      void management.select('gesture-assignments', { view: 'gesture-assignments', method });
    }
  };
  const selected = appletNavigation && expanded.has('applet-management')
    ? 'applet-management:' + appletNavigation.mode
    : gestureNavigation && gestureNavigation.method !== 'all'
      ? 'gesture-assignments:' + gestureNavigation.method
      : view;
  const destinations = (id: string, label: string, items: TreeViewItem[]) => ({
    id,
    label,
    children: (
      <div
        ref={
          items.some(
            (item) => item.id === view || item.children?.some((child) => child.id === view),
          )
            ? tree
            : undefined
        }
      >
        <TreeView
          label={label}
          selectedId={selected}
          items={items}
          onSelect={selectDestination}
          onExpandedChange={expand}
          expansionLabel={(item) => item.label}
        />
      </div>
    ),
  });
  return (
    <SplitScrollContainer
      toolbarClassName={toolbarClassName}
      keepNaturalBodiesVisible
      labels={{
        split: t('management.split'),
        merge: t('management.merge'),
        resize: (section) => t('management.boundary', { section }),
      }}
      boundaries={Object.fromEntries(
        Array.from(sectionKeys, ([id, key]) => [id, layout.sectionSplits[key]]),
      )}
      onBoundaryChange={(id, boundary) => {
        const key = sectionKeys.get(id);
        if (key)
          management.change((current) => ({
            ...current,
            sectionSplits: { ...current.sectionSplits, [key]: boundary },
          }));
      }}
      scrollPositions={sidebarScroll[view]}
      collapse={{
        minimized,
        toggle: (id) => {
          const key = id === 'input-tools' ? id : sectionKeys.get(id);
          if (key) management.changeSectionCollapse(key);
        },
      }}
      column={{
        direction: 'right',
        starts: management.starts,
        outlets: management.columnOutlets,
        splitLabel: t('management.splitRight'),
        joinLabel: t('management.joinColumns'),
        toggle: management.toggleColumn,
      }}
      sections={[
        {
          ...destinations('input-tools', t('management.inputTools'), [
            {
              ...destination('commands'),
              expanded: expanded.has('commands'),
              children: [destination('custom-commands'), destination('command-sets')],
            },
            {
              ...destination('gesture-assignments'),
              expanded: expanded.has('gesture-assignments'),
              activationDisabled: gestureNavigation?.disabled,
              children: gestureRows,
            },
          ]),
          collapsible: true,
        },
        destinations(
          'extensions',
          t('management.extensions'),
          managementExtensions.map((id) =>
            id === 'applet-management'
              ? { ...destination(id), expanded: expanded.has(id), children: appletRows }
              : destination(id),
          ),
        ),
        destinations('centers', t('management.centers'), managementCenters.map(destination)),
        ...(first ? [{ ...first, id: 'filters' }] : []),
        ...(second ? [{ ...second, id: view + '-source' }] : []),
      ]}
    />
  );
}

/** Filter edits start at the top. Reopening the same managed view restores its viewport. */
