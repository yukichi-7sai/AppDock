import { Icon } from '../Icon';
import { IconButton } from '../ui/controls/IconButton';
import { buttonGroupProps } from '../ui/item-navigation/ButtonGroupNavigation';
import { PageSearchField } from '../ui/page/PageSearchField';
import { SpaceLocation } from './SpaceLocation';
import { SpaceDisplayBar } from './SpaceDisplayBar';
import { SpaceWorkViewBar } from './SpaceWorkViewBar';
import { SpaceDetailsView, type SpaceDetailsNavigation } from './SpaceDetailsView';
import { filterSpaceFolderRows, useSpaceSearch } from './useSpaceSearch';
import { SpacePreviewPane } from './SpacePreviewPane';
import { SpacePreviewStatusProvider } from './SpacePreviewStatus';
import { createDeferredPage } from './DeferredPage';
import { spaceModuleUI } from './space-extensions/builtins';
import { fileVisuals, visualAssociationKey } from './space-extensions/file-visuals';
import {
  previewCandidates,
  resolvePreview,
  reference,
  type ModuleContext,
  type MountedModule,
  type SpaceActionResult,
  type SpacePanelAction,
} from './space-extensions/types';
import {
  SelectionObserver,
  visibleExtensionTargets,
} from './space-extensions/SpaceExtensionHost';
import { SettingsStatusProvider, SettingsStatusArea } from '../settings-ui/SettingsStatus';
import { PagePaneLayout } from '../page-panes/PagePaneLayout';
import { useSpacePaneWidth } from './space-extensions/useSpacePaneWidth';
import { useSpaceExtensionOverlay } from './space-extensions/useSpaceExtensionOverlay';
import { TreeView } from '../ui/tree-view/TreeView';
import { ContextMenu } from '../ui/context-menu/ContextMenu';
import { SpaceEditDialog, type SpaceEditState } from './SpaceEditDialog';
import {
  buildSpaceMenuItems,
  type SpaceMenuState,
  type SpacePageCommand,
} from './space-context-menu';
import { SpaceScopeFooter, SpaceToolbar } from './SpaceToolbar';
import {
  presentSpaceModel,
  presentSpaceEntry,
  spaceDomainAction,
  spaceIsRoot,
  spaceRelativeKey,
  spaceRootId,
  spaceName,
  spaceParent,
  type SpaceEntry,
} from './space-presentation';
import {
  Fragment,
  startTransition,
  useEffect,
  useLayoutEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type {
  SpacePageModel,
  SpaceOperation,
  SpaceSelection,
  SpaceDropLayout,
} from './space-presentation';
import {
  spaceIdentity,
  spaceNameMatcher,
  spaceLocationId,
  spaceDetailsNeededForSort,
  spaceSortMedia,
  spaceWorkViewFilterKey,
  spaceWorkViewScopeKey,
  standardSpaceRoot,
  type SpaceDetailsColumn,
  type SpaceSortKey,
} from '../../shared/space';
import { useHostTranslation } from '../HostTranslation';
import { SpacePaneToolbar, SpacePaneToolbarButton } from './SpacePaneToolbar';
import { type PageNoticeRequest } from '../ui/page/PageNotice';
import { type TreeViewItem } from '../ui/tree-view/TreeView';
import { mountImageGallery, mountGallerySizeControl, type GalleryItem } from '../ui/image-gallery';
import { createGalleryDragCard } from '../ui/image-gallery/drag-card';
import type { ItemActivationModifiers } from '../ui/item-navigation/ItemNavigation';
import '../ui/image-gallery/gallery.css';
import '../ui/navigation-pane/actions.css';
import '../ui/navigation-pane/navigation-pane.css';
import './space.css';

type Action = SpacePageCommand;
type Menu = SpaceMenuState;
type Edit = SpaceEditState;
const cardSize = { min: 80, max: 360, step: 4, initial: 220 };

const DeferredManagement = createDeferredPage(() => import('./SpaceManagementPage').then((module) => module.SpaceManagementPage));

export function SpacePage({ model }: { model: import('../../shared/space-page').SpacePageModel }) {
  return (
    <SettingsStatusProvider>
      <SpacePreviewStatusProvider>
        <SpacePageBody model={presentSpaceModel(model)} />
      </SpacePreviewStatusProvider>
    </SettingsStatusProvider>
  );
}

function SpacePageBody({ model }: { model: SpacePageModel }) {
  const { t, language } = useHostTranslation();
  const latest = useRef(model);
  latest.current = model;
  const root = useRef<HTMLElement>(null),
    layout = useRef<HTMLDivElement>(null),
    sidebar = useRef<HTMLElement>(null);
  const grid = useRef<HTMLDivElement>(null),
    previewLayout = useRef<HTMLDivElement>(null),
    scroll = useRef<HTMLDivElement>(null),
    size = useRef<HTMLDivElement>(null);
  const gallery = useRef<ReturnType<typeof mountImageGallery> | undefined>(undefined);
  const detailsNavigation = useRef<SpaceDetailsNavigation>(null);
  const symbols = useRef<HTMLSpanElement>(null);
  const associationKey = visualAssociationKey(model.content.extensions);
  const visuals = useMemo(() => fileVisuals(model.content.extensions), [associationKey]);
  const currentVisuals = useRef(visuals);
  currentVisuals.current = visuals;
  const sizeControl = useRef<ReturnType<typeof mountGallerySizeControl> | undefined>(undefined);
  const [selected, setSelected] = useState(model.content.selected);
  const counts = useMemo(() => {
    const selection = new Set(selected);
    let totalBytes = 0,
      selectedCount = 0,
      selectedFiles = 0,
      selectedBytes = 0;
    for (const entry of model.content.entries) {
      if (!entry.directory) totalBytes += entry.bytes;
      if (selection.has(entry.key)) {
        selectedCount++;
        if (!entry.directory) {
          selectedFiles++;
          selectedBytes += entry.bytes;
        }
      }
    }
    return { totalBytes, selectedCount, selectedFiles, selectedBytes };
  }, [model.content.entries, selected]);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const pendingFirstFile = useRef(!selected.length);
  const cutIds = useRef<Set<string>>(undefined);
  cutIds.current = useMemo(
    () => new Set(model.content.cut.map(spaceIdentity)),
    [model.content.cut],
  );
  const anchor = useRef<string | undefined>(undefined);
  const [fileFocus, setFileFocus] = useState<{ key?: string; column: SpaceDetailsColumn }>({
    column: 'name',
  });
  // Keep the pressed row under the pointer until the browser has dispatched its click.
  const previewKey =
    fileFocus.key && selected.includes(fileFocus.key) ? fileFocus.key : selected.at(-1);
  const [pressedPreview, setPressedPreview] = useState<string | null>();
  const holdingPreview = pressedPreview !== undefined;
  const visiblePreview = holdingPreview ? pressedPreview : previewKey;
  useEffect(() => {
    if (!holdingPreview) return;
    let frame = 0;
    const release = () => setPressedPreview(undefined);
    const afterUp = () => {
      frame = requestAnimationFrame(release);
    };
    window.addEventListener('pointerup', afterUp, true);
    window.addEventListener('pointercancel', release, true);
    window.addEventListener('blur', release);
    window.addEventListener('keydown', release, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointerup', afterUp, true);
      window.removeEventListener('pointercancel', release, true);
      window.removeEventListener('blur', release);
      window.removeEventListener('keydown', release, true);
    };
  }, [holdingPreview]);
  const [menu, setMenu] = useState<Menu | undefined>(undefined);
  const [pendingMenu, setPendingMenu] = useState<
    { value: Menu; request: number; folder?: string; ready: boolean } | undefined
  >(undefined);
  const [edit, setEdit] = useState<Edit | undefined>(undefined);
  const manager = model.content.management;
  const managementOpener = useRef<HTMLElement | null>(null);
  const managing = !!manager;
  const previouslyManaging = useRef(false);
  useLayoutEffect(() => {
    if (managing) dropArmed.current = false;
    if (previouslyManaging.current && !managing) {
      const origin = managementOpener.current;
      const target = origin?.isConnected && origin.getClientRects().length
        ? origin
        : root.current?.querySelector<HTMLElement>('#space-work-view-bar:not([hidden]) [aria-pressed="true"]')
          ?? root.current?.querySelector<HTMLElement>('.space-toolbar [aria-controls="space-work-view-bar"]');
      target?.focus({ preventScroll: true });
    }
    previouslyManaging.current = managing;
  }, [managing]);
  const openingManagement = useRef(false);
  const [overlay, setOverlay] = useState<{ lease: string; node: ReactNode }>();
  const preview =
    overlay && model.content.extensions.some((item) => item.lease === overlay.lease)
      ? overlay
      : undefined;
  const [notice, setNotice] = useState<PageNoticeRequest>();
  const noticeEpoch = useRef(0);
  const noticeRequest = useRef(0);
  const [cardWidth, setCardWidth] = useState(model.content.view.cardWidth);
  const { workViews, view } = model.content;
  const workView = workViews.definitions.find((definition) => definition.id === workViews.selectedId)!;
  const displayScope = spaceWorkViewScopeKey(workView, 'display');
  const treePreview = view.view === 'tree-preview';
  const boundary = workView.displayFolder && spaceLocationId(workView.displayFolder);
  const scoped = !!(boundary || workView.displayRootIds);
  const leftMinimized = !treePreview && view.leftPaneMinimized === true;
  const rightPreview =
    !treePreview && model.content.view.previewPaneOpen !== false &&
    model.content.view.previewPanePlacement === 'right';
  const [previewSizes, setPreviewSize] = useOptimistic(
    { scope: displayScope, right: view.previewPaneWidthPercent ?? 50, bottom: view.previewPanePercent ?? 35 },
    (current, update: { scope: string; placement: 'right' | 'bottom'; percent: number }) =>
      current.scope === update.scope ? { ...current, [update.placement]: update.percent } : current,
  );
  const rightRequest = useRef<{ lease: string; actionId?: string } | undefined>(undefined);
  const [rightColumnOutlet, setRightColumnOutlet] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    noticeEpoch.current++;
    setNotice(undefined);
    return () => {
      noticeEpoch.current++;
    };
  }, [model.id, model.content.view.folder]);
  const { temporarySearchPane } = model.content;
  const searchBarOpen = model.content.view.searchBarOpen !== false || !!temporarySearchPane;
  const workViewBarOpen = model.content.view.workViewBarOpen !== false;
  const displayBarOpen = model.content.view.displayBarOpen !== false;
  const [folderTreeFocused, setFolderTreeFocused] = useState(false);
  const search = useRef<HTMLDivElement>(null);
  const focusSearch = useRef(false);
  useLayoutEffect(() => {
    if (searchBarOpen && focusSearch.current) search.current?.querySelector('input')?.focus();
    focusSearch.current = false;
  }, [searchBarOpen]);
  const nativeDragSource = useRef<'files' | 'tree' | undefined>(undefined),
    suppressContext = useRef(false);
  const arming = useRef(false);
  const dropArmed = useRef(false);
  const scheduleDropLayout = useRef<() => void>(() => {});
  const menuRequest = useRef(0);
  const openingEdit = useRef(false);
  const callbacks = useRef(
    {} as {
      select(keys: string[]): void;
      focusedId?: string;
      clickBackground(focusedId?: string): void;
      click(key: string, modifiers: ItemActivationModifiers): void;
      open(key: string): void;
      preview(key: string): void;
      context(key: string, event: MouseEvent | KeyboardEvent, opener: HTMLElement): void;
      drag(key: string, button: 1 | 2, tree?: boolean): void;
      act(action: Action): Promise<SpaceActionResult>;
    },
  );
  const entries = () => latest.current.content.entries;
  const fileIndex = useMemo(
    () => new Map(model.content.entries.map((entry) => [entry.key, entry])),
    [model.content.entries],
  );
  const singleEntry = selected.length === 1 ? fileIndex.get(selected[0]) : undefined;
  const selectedFile = singleEntry?.directory ? undefined : singleEntry;
  const indexed = useRef(new Map<string, SpaceEntry>());
  indexed.current = useMemo(() => {
    const items = new Map<string, SpaceEntry>();
    for (const folder of model.content.tree)
      for (const entry of folder.entries) items.set(entry.key, entry);
    for (const [key, entry] of fileIndex) items.set(key, entry);
    return items;
  }, [model.content.tree, fileIndex]);
  const writable = (id: string) => {
    const root = latest.current.content.roots.find((root) => root.id === spaceRootId(id));
    return root?.state === 'ready' && root.access === 'read-write';
  };
  const find = (key: string) => indexed.current.get(key);
  const selection = (keys = selectedRef.current) =>
    keys.flatMap((key) => {
      const entry = find(key);
      return entry ? [reference(entry)] : [];
    });
  const act = async (
    action: Action,
    source = document.activeElement as HTMLElement | null,
    quiet = false,
  ) => {
    const current = latest.current;
    const silent =
      quiet ||
      [
        'thumbnail',
        'details-metadata',
        'select',
        'drop-layout',
        'drop-hide',
        'undo-state',
        'edit-commit',
        'edit-close',
      ].includes(action.command);
    const epoch = noticeEpoch.current;
    const request = silent ? noticeRequest.current : ++noticeRequest.current;
    const active = () => epoch === noticeEpoch.current && request === noticeRequest.current;
    const report = (message: string) => {
      if (!silent && active()) setNotice({ message, anchor: source });
    };
    try {
      const request = spaceDomainAction({
        ...action,
        type: 'space',
        id: current.id,
        revision: current.revision,
      });
      switch (request.command) {
        case 'view':
        case 'details-column-width':
        case 'details-column-width-reset-all':
        case 'details-force-stacked':
        case 'details-column-visibility':
        case 'details-column-move':
          request.target ??= { id: workView.id, save: workView.save };
      }
      const raw = (await window.dock.pages.act(
        request,
      )) as
        | (Omit<SpaceActionResult, 'entries'> & {
            entries?: Parameters<typeof presentSpaceEntry>[0][];
          })
        | undefined;
      const result: SpaceActionResult = raw
        ? { ...raw, ...(raw.entries ? { entries: raw.entries.map(presentSpaceEntry) } : {}) }
        : {};
      if (result.error) report(result.error);
      else if (result.ok && !silent && active()) setNotice(undefined);
      return result;
    } catch {
      report(t('space.error.operation'));
      return { ok: false, error: t('space.error.operation') };
    }
  };
  const run = (action: Action) => {
    void act(action);
  };
  const searchFilter = useSpaceSearch(model, (edit) => {
    if (!edit.queryPane) {
      setSelected([]);
      selectedRef.current = [];
    }
    return act({ command: 'query', ...edit, folder: model.content.view.folder });
  });
  const { query } = searchFilter;
  const searchInFolderTree = searchFilter.queryPane === 'tree' || (!query && folderTreeFocused);
  const searchLabel = treePreview && scoped
    ? t('space.workViews.searchFolders')
    : t(searchInFolderTree && !treePreview ? 'space.searchPane.tree' : 'space.search');
  const openManagement = async (opener: HTMLElement, target?: import('../../shared/space-management').SpaceManagementTarget) => {
    if (model.content.busy || edit || preview || manager || openingManagement.current) return;
    openingManagement.current = true;
    try {
      managementOpener.current = opener;
      await act({ command: 'management-open', target }, opener);
    } finally {
      openingManagement.current = false;
    }
  };
  const manageWorkViews = (opener: HTMLElement) => openManagement(opener, opener.hasAttribute('data-space-manage')
    ? undefined : { section: 'work-views', viewId: opener.dataset.spaceWorkView ?? workViews.selectedId });
  const leftPane = useSpacePaneWidth(model.revision, spaceWorkViewScopeKey(workView, 'left'), {
    open: true,
    hidden: leftMinimized,
    title: t('space.folders'),
    showHeader: false,
    closable: false,
    width: view.sidebarWidth,
    minWidth: 160,
    widthLabel: t('space.sidebarWidth'),
    element: sidebar,
    className: 'space-folder-pane',
    children: null,
    saveWidth: (sidebarWidth) => act({ command: 'view', patch: { sidebarWidth } }),
  })!;
  useEffect(() => {
    if (selectedFile?.details?.state === 'unrequested')
      void act({ command: 'details-metadata', entries: [reference(selectedFile)] });
  }, [model.id, selectedFile]);
  useEffect(() => {
    // Keep the toolbar's Undo state current after file operations, including OLE drops.
    // The read-only Shell query remains independent of menu opening and page busy state.
    if (!model.content.busy) void act({ command: 'undo-state' });
  }, [model.id, model.content.busy]);
  const select = (keys: string[]) => {
    pendingFirstFile.current = false;
    selectedRef.current = keys;
    setSelected(keys);
    run({ command: 'select', keys });
  };
  const clickBackground = (id?: string) => {
    const entry = id && fileIndex.get(id);
    if (!view.selectFocusedFileOnBlankClick || !entry || entry.directory) {
      select([]);
      return;
    }
    anchor.current = entry.key;
    select([entry.key]);
    (detailsNavigation.current ?? gallery.current)?.focusItem(entry.key, false);
  };
  const click = (key: string, modifiers: ItemActivationModifiers, visibleOrder?: string[]) => {
    if (key === '..') {
      select([]);
      anchor.current = undefined;
      return;
    }
    if (modifiers.shiftKey && anchor.current) {
      const order = visibleOrder ?? entries().map((entry) => entry.key),
        from = order.indexOf(anchor.current),
        to = order.indexOf(key);
      const range = order.slice(Math.max(0, Math.min(from, to)), Math.max(from, to) + 1);
      select([...new Set([...(modifiers.ctrlKey ? selectedRef.current : []), ...range])]);
    } else if (modifiers.ctrlKey || modifiers.metaKey) {
      select(
        selectedRef.current.includes(key)
          ? selectedRef.current.filter((item) => item !== key)
          : [...selectedRef.current, key],
      );
      anchor.current = key;
    } else {
      select([key]);
      anchor.current = key;
    }
  };
  const openFile = (entry: SpaceEntry) => run({ command: 'open', entry: reference(entry) });
  const open = (key: string) => {
    if (key === '..') {
      run({ command: 'view', patch: { folder: spaceParent(latest.current.content.view.folder) } });
      return;
    }
    const entry = find(key);
    if (entry) openFile(entry);
  };
  const selectionSnapshot = {
    folder: model.content.view.folder,
    entries: selected.flatMap((key) => find(key) ?? []),
    primary: previewKey ? find(previewKey) : undefined,
  };
  const modules: MountedModule[] = spaceModuleUI.flatMap((ui) => {
    const module = model.content.extensions.find((item) => item.id === ui.id);
    if (!module?.enabled || !module.lease) return [];
    const lease = module.lease;
    const active = () => latest.current.content.extensions.some((item) => item.lease === lease);
    const ctx: ModuleContext = {
      module,
      model,
      t,
      root,
      selection: selectionSnapshot,
      active,
      call: (call, quiet, source) =>
        active()
          ? act({ command: 'extension-action', moduleId: ui.id, lease, call }, source, quiet)
          : Promise.resolve({ ok: false }),
      view: (patch) =>
        active() ? act({ command: 'view', patch }) : Promise.resolve({ ok: false }),
      openFile(entry) {
        if (active() && !latest.current.content.busy) openFile(entry);
      },
      filesFocused: () => treePreview
        ? !!document.activeElement?.closest('[data-tree-item]')?.querySelector('[data-space-tree-file]')
        : !!grid.current?.contains(document.activeElement),
      select(keys, notify) {
        if (!active()) return;
        if (notify) select(keys);
        else {
          selectedRef.current = keys;
          setSelected(keys);
        }
        anchor.current = keys.at(-1);
      },
      focus(key) {
        if (!find(key)) return null;
        if (treePreview) {
          const row = root.current?.querySelector<HTMLElement>(`[data-tree-item="${CSS.escape('folder:' + key)}"]`);
          row?.focus();
          return row ?? null;
        }
        if (!grid.current) return null;
        if (detailsNavigation.current) detailsNavigation.current.focusItem(key);
        else gallery.current?.focusItem(key);
        return document.activeElement as HTMLElement | null;
      },
      overlay(node) {
        if (active()) setOverlay(node ? { lease, node } : undefined);
      },
    };
    return [{ ui, ctx }];
  });
  const rightPanels = modules.flatMap(({ ui, ctx }) => {
    const panel = ui.right;
    if (!panel) return [];
    const actions = panel.actions(ctx);
    if (!actions.length) return [];
    const lease = ctx.module.lease!;
    const onClose = () => void toggleRight(lease);
    const pane = panel.pane(ctx, rightColumnOutlet, onClose);
    const slot = pane?.open && actions.some((action) => action.id === pane.actionId)
      ? { ...pane, onClose }
      : undefined;
    return [{ id: ui.id, lease, actions, slot, active: ctx.active, close: () => panel.close(ctx) }];
  });
  const right = rightPanels.find((item) => item.slot);
  const rightSlot = right?.slot;
  const pinned = view.extensionPanelPinned !== false;
  const floating = !pinned && !!rightSlot;
  const extensions = useSpaceExtensionOverlay(
    floating && !managing,
    rightSlot && JSON.stringify([right?.lease, rightSlot.actionId, rightSlot.openRevision]),
    !!model.content.dropActive,
    !!model.content.dropRevealExtensions,
  );

  async function toggleRight(lease: string, action?: SpacePanelAction) {
    const panel = rightPanels.find((item) => item.lease === lease);
    if (!panel?.active()) return;
    const previous = rightRequest.current;
    const activeId = previous?.lease === lease ? previous.actionId : panel.slot?.actionId;
    const opening = action && action.id !== activeId;
    const request = { lease, actionId: opening ? action.id : undefined };
    rightRequest.current = request;
    try {
      if (opening) {
        // Closing a different module also invalidates its still-pending open and drop targets.
        for (const other of rightPanels) {
          if (other.lease === lease || (!other.slot && previous?.lease !== other.lease)) continue;
          const result = await other.close();
          if (rightRequest.current !== request || (!result.ok && other.active())) return;
        }
        if (panel.active()) await action.open();
      } else {
        const source = document.activeElement;
        const result = await panel.close();
        if (
          result.ok && activeId && rightRequest.current === request &&
          (document.activeElement === source || document.activeElement === document.body)
        ) {
          root.current?.querySelector<HTMLElement>(
            `[data-space-panel-module="${CSS.escape(panel.id)}"][data-space-panel-action="${CSS.escape(activeId)}"]`,
          )?.focus({ preventScroll: true });
        }
      }
    } finally {
      if (rightRequest.current === request) rightRequest.current = undefined;
    }
  }

  const rightScope = right && `${right.lease}:${spaceWorkViewScopeKey(workView, 'right')}`;
  const rightPane = useSpacePaneWidth(model.revision, rightScope, rightSlot);
  const rightColumn = useSpacePaneWidth(
    model.revision,
    rightSlot?.column ? rightScope : undefined,
    rightSlot?.column,
  );
  const openPreview = async (
    key: string,
    opener = document.activeElement as HTMLElement | null,
  ) => {
    const entry = find(key);
    if (!entry || openingEdit.current || edit || preview) return;
    openingEdit.current = true;
    try {
      const module = await resolvePreview(previewCandidates(modules, entry), entry);
      if (module?.ctx.active()) await module.ui.open?.(module.ctx, entry, opener);
    } catch {
      setNotice({ message: t('space.error.preview'), anchor: opener });
    } finally {
      openingEdit.current = false;
    }
  };
  const showMenu = async (value: Menu, folder?: string) => {
    if (latest.current.content.busy || openingEdit.current) return;
    const request = ++menuRequest.current;
    setMenu(undefined);
    value.opener.focus({ preventScroll: true });
    value = { ...value, undo: { ...latest.current.content.undo, available: false } };
    setPendingMenu({ value, request, folder, ready: false });
    if (folder !== undefined && folder !== latest.current.content.view.folder) {
      const result = await act({ command: 'view', patch: { folder } });
      if (!result?.ok || request !== menuRequest.current) {
        setPendingMenu((pending) => (pending?.request === request ? undefined : pending));
        return;
      }
    }
    setPendingMenu((pending) =>
      pending?.request === request ? { ...pending, ready: true } : pending,
    );
    // Open immediately; only Undo waits for a fresh Shell state. Updating the
    // existing menu keeps its keyboard focus and captured operation targets.
    void act({ command: 'undo-state' }).then((result) => {
      if (request !== menuRequest.current) return;
      const undo = result?.ok ? result.undo : undefined;
      setPendingMenu((pending) =>
        pending?.request === request ? { ...pending, value: { ...pending.value, undo } } : pending,
      );
      setMenu((current) => (current ? { ...current, undo } : current));
    });
  };
  useEffect(
    () => () => {
      menuRequest.current++;
    },
    [],
  );
  useEffect(() => {
    if (!pendingMenu) return;
    const { opener } = pendingMenu.value;
    const document = opener.ownerDocument;
    const cancelOutside = (event: Event) => {
      const target = event.target as Node;
      if (opener.contains(target) || root.current?.querySelector('[role="menu"]')?.contains(target))
        return;
      menuRequest.current++;
      setPendingMenu(undefined);
    };
    document.addEventListener('pointerdown', cancelOutside, true);
    document.addEventListener('focusin', cancelOutside, true);
    return () => {
      document.removeEventListener('pointerdown', cancelOutside, true);
      document.removeEventListener('focusin', cancelOutside, true);
    };
  }, [pendingMenu]);
  const context = (key: string, event: MouseEvent | KeyboardEvent, opener: HTMLElement) => {
    if (key === '..') return;
    if (!selectedRef.current.includes(key)) select([key]);
    const targets = selection();
    void showMenu({
      opener,
      point:
        'clientX' in event && (event.clientX || event.clientY)
          ? { x: event.clientX, y: event.clientY }
          : undefined,
      selection: targets,
      item: targets.find((entry) => entry.key === key),
      destination: latest.current.content.view.folder,
    });
  };
  const dropLayout = (): SpaceDropLayout | undefined => {
    if (latest.current.content.management || !layout.current || !root.current) return;
    if (document.querySelector('dialog:modal'))
      return { bounds: root.current!.getBoundingClientRect().toJSON(), regions: [], targets: [] };
    gallery.current?.refreshViewport();
    const rect = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    const scroller = scroll.current;
    const scrollBounds = scroller?.getBoundingClientRect();
    const viewport = scroller && scrollBounds && {
      left: scrollBounds.left + scroller.clientLeft,
      top:
        scrollBounds.top +
        scroller.clientTop +
        (grid.current?.querySelector('thead')?.getBoundingClientRect().height ?? 0),
      right: scrollBounds.left + scroller.clientLeft + scroller.clientWidth,
      bottom: scrollBounds.top + scroller.clientTop + scroller.clientHeight,
    };
    const regions: SpaceDropLayout['regions'] = [];
    for (const element of root.current!.querySelectorAll<HTMLElement>('[data-space-folder]')) {
      const key = element.dataset.spaceFolder!;
      if (!element.getClientRects().length) continue;
      const bounds = rect(element.closest('[data-tree-item]') ?? element);
      const breadcrumb = element.closest('.folder-breadcrumb')?.getBoundingClientRect();
      if (breadcrumb) {
        const left = Math.max(bounds.x, breadcrumb.left),
          top = Math.max(bounds.y, breadcrumb.top);
        const right = Math.min(bounds.x + bounds.width, breadcrumb.right),
          bottom = Math.min(bounds.y + bounds.height, breadcrumb.bottom);
        if (right > left && bottom > top)
          regions.push({
            key,
            bounds: { x: left, y: top, width: right - left, height: bottom - top },
          });
      } else regions.push({ key, bounds });
    }
    for (const element of grid.current?.querySelectorAll<HTMLElement>('[data-image-id]') ?? []) {
      if (!viewport) break;
      const entry = find(element.dataset.imageId!);
      const parent = element.dataset.imageId === '..';
      if (!parent && !entry?.navigable) continue;
      const bounds = (
        element.querySelector('[data-space-name]') ?? element
      ).getBoundingClientRect();
      const left = Math.max(bounds.left, viewport.left),
        top = Math.max(bounds.top, viewport.top);
      const right = Math.min(bounds.right, viewport.right),
        bottom = Math.min(bounds.bottom, viewport.bottom);
      if (right > left && bottom > top)
        regions.push({
          key: parent ? spaceParent(latest.current.content.view.folder) : entry!.key,
          bounds: { x: left, y: top, width: right - left, height: bottom - top },
        });
    }
    const sameRecursiveList =
      nativeDragSource.current === 'files' && latest.current.content.view.includeSubfolders;
    if (viewport && !sameRecursiveList && viewport.bottom > viewport.top)
      regions.push({
        key: latest.current.content.view.folder,
        bounds: {
          x: viewport.left,
          y: viewport.top,
          width: viewport.right - viewport.left,
          height: viewport.bottom - viewport.top,
        },
      });
    // Windows receives drops through a separate surface. Clip the covered folders and
    // current-directory background too, including gaps between registered drop targets.
    const cover = floating && !extensions.hidden && extensions.panel.current?.getBoundingClientRect();
    for (let index = regions.length - 1; index >= 0; index--) {
      const { key, bounds } = regions[index];
      if (cover && bounds.y + bounds.height > cover.top && bounds.y < cover.bottom)
        bounds.width = Math.min(bounds.width, cover.left - bounds.x);
      if (bounds.width <= 0 || !writable(key)) regions.splice(index, 1);
    }
    return {
      bounds: rect(root.current!),
      extensionToolbar: floating && extensions.hidden && extensions.toolbar.current
        ? rect(extensions.toolbar.current) : undefined,
      regions,
      targets: visibleExtensionTargets(root.current!, latest.current.content.extensions),
    };
  };
  const drag = (key: string, button: 1 | 2, tree = false) => {
    const entry = find(key);
    if (!entry || nativeDragSource.current || latest.current.content.busy) return;
    const targets = tree
      ? [reference(entry)]
      : selectedRef.current.includes(key)
        ? selection()
        : [reference(entry)];
    if (!tree && !selectedRef.current.includes(key)) select([key]);
    let dragImage: import('../../shared/space-page').SpaceDragImage | undefined;
    const dragCard = createGalleryDragCard();
    try {
      const card = [...(grid.current?.querySelectorAll<HTMLElement>('[data-image-id]') ?? [])].find(
        (node) => node.dataset.imageId === key,
      );
      dragCard.preview(
        card?.querySelector<HTMLImageElement>('img') ?? undefined,
        entry.directory ? 'folder' : 'file',
      );
      dragCard.update({
        text: t('space.selection', { count: targets.length }),
        multiple: targets.length > 1,
      });
      dragImage = dragCard.snapshot();
    } catch {
      // A missing/undrawable preview must never prevent the Windows transfer.
    } finally {
      dragCard.dispose();
    }
    nativeDragSource.current = tree ? 'tree' : 'files';
    const drop = dropLayout();
    menuRequest.current++;
    setMenu(undefined);
    suppressContext.current = true;
    if (drop) {
      dropArmed.current = true;
      run({ command: 'drop-layout', layout: drop });
    }
    void act({
      command: 'file-operation',
      operation: { command: 'drag', selection: targets, button, dragImage },
    }).finally(() => {
      nativeDragSource.current = undefined;
      setPressedPreview(undefined);
      dropArmed.current = false;
    });
  };
  callbacks.current = {
    select, focusedId: fileFocus.key, clickBackground, click, open, preview: openPreview, context, drag, act,
  };
  const layoutCallback = useRef(dropLayout);
  layoutCallback.current = dropLayout;
  useLayoutEffect(() => {
    let frame = 0;
    scheduleDropLayout.current = () => {
      if ((!dropArmed.current && !latest.current.content.dropActive) || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const layout = layoutCallback.current();
        if (layout)
          void callbacks.current.act({ command: 'drop-layout', layout }).then((result) => {
            if (result?.active === false && !nativeDragSource.current) dropArmed.current = false;
          });
      });
    };
    const update = () => scheduleDropLayout.current();
    root.current!.addEventListener('scroll', update, { passive: true, capture: true });
    const observer = new ResizeObserver(update);
    observer.observe(root.current!);
    if (scroll.current) observer.observe(scroll.current);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      root.current?.removeEventListener('scroll', update, true);
      scheduleDropLayout.current = () => {};
    };
  }, [model.id, treePreview, managing]);
  useLayoutEffect(() => {
    const request = model.content.dropLayoutRequest;
    if (!request) return;
    // Layout effects run after the table and virtual rows commit, including final native hit tests.
    const layout = layoutCallback.current();
    if (layout)
      void callbacks.current
        .act({ command: 'drop-layout', layout: { ...layout, request } })
        .then((result) => {
          if (result?.ok === false || result?.active === false)
            void callbacks.current.act({ command: 'drop-hide' });
        });
    else void callbacks.current.act({ command: 'drop-hide' });
  }, [model.content.dropLayoutRequest]);
  const currentFolder = model.content.view.folder;
  const hasFolder = !!model.content.folderPath;
  const atBoundary = !!boundary && spaceIdentity(currentFolder) === spaceIdentity(boundary);
  const missingScope = scoped && model.content.folder.state === 'unavailable';
  const emptyFiles = model.content.folder.state === 'loading'
    ? ''
    : t(missingScope ? 'space.workViews.missingFolder' : hasFolder ? 'space.empty' : 'space.noVisibleFolders');
  const detailsView = model.content.view.view === 'details';
  const sortLabel = (key: SpaceSortKey) =>
    t('space.sort.keyLabel', {
      column: t(`space.sort.${key.sort}`),
      direction: t(`space.${key.direction}`),
    });
  const { secondarySort } = model.content.view;
  const treeSortDirection = model.content.view.treeSortDirection ?? 'ascending';
  const primaryLabel = sortLabel(model.content.view);
  const sortDescription = secondarySort
    ? t('space.sort.order', { primary: primaryLabel, secondary: sortLabel(secondarySort) })
    : primaryLabel;
  const filter = spaceWorkViewFilterKey(workView);
  const includeSubfolders = model.content.view.includeSubfolders;
  const itemRowHeight = model.content.view.compactMode === true ? 28 : 34;
  const showDetailsLocation = includeSubfolders && model.content.view.showDetailsLocation !== false;
  const detailRowHeight = itemRowHeight * (showDetailsLocation ? 2 : 1);
  useLayoutEffect(
    () => scheduleDropLayout.current(),
    [itemRowHeight, detailRowHeight, managing, leftMinimized, right?.lease, rightSlot?.actionId,
      floating, extensions.hidden, rightPane?.width, rightColumn?.width],
  );
  const showFolders = model.content.view.showFolders;
  const showHidden = model.content.view.showHidden === true;
  const scope = useRef({ folder: currentFolder, filter, showFolders, includeSubfolders, showHidden });
  const observedEntries = useRef(new Map<string, string>());
  const firstObservation = useRef(true);
  const lastTreeMode = useRef(treePreview);
  useLayoutEffect(() => {
    const previous = scope.current;
    if (
      previous.folder !== currentFolder ||
      previous.filter !== filter ||
      previous.showFolders !== showFolders ||
      previous.includeSubfolders !== includeSubfolders ||
      previous.showHidden !== showHidden
    ) {
      pendingFirstFile.current = previous.folder !== currentFolder;
      scope.current = { folder: currentFolder, filter, showFolders, includeSubfolders, showHidden };
      setFileFocus((previous) => ({ column: previous.column }));
      observedEntries.current.clear();
      setSelected([]);
      selectedRef.current = [];
      anchor.current = undefined;
      if (
        !pendingMenu ||
        pendingMenu.folder !== currentFolder ||
        previous.filter !== filter ||
        previous.showFolders !== showFolders ||
        previous.includeSubfolders !== includeSubfolders ||
        previous.showHidden !== showHidden
      )
        menuRequest.current++;
      setMenu(undefined);
    } else if (lastTreeMode.current !== treePreview) {
      selectedRef.current = model.content.selected;
      setSelected(model.content.selected);
      anchor.current = model.content.selected.at(-1);
    } else if (model.content.folder.state !== 'loading' && !firstObservation.current) {
      const current = fileIndex;
      const previousEntries = observedEntries.current;
      const retained = selectedRef.current.filter(
        (key) => current.has(key) &&
          (current.get(key)?.generation === previousEntries.get(key) ||
            model.content.selected.includes(key)),
      );
      if (retained.length !== selectedRef.current.length) setSelected(retained);
    }
    lastTreeMode.current = treePreview;
    firstObservation.current = false;
    if (model.content.folder.state === 'ready') observedEntries.current.clear();
    for (const entry of model.content.entries)
      observedEntries.current.set(entry.key, entry.generation);
  }, [
    currentFolder,
    filter,
    showFolders,
    includeSubfolders,
    showHidden,
    model.content.folder.revision,
    model.content.query,
    model.content.queryPane,
    treePreview,
    treePreview ? fileIndex : undefined,
  ]);
  useLayoutEffect(() => {
    if (!pendingMenu?.ready) return;
    if (pendingMenu.request !== menuRequest.current || !pendingMenu.value.opener.isConnected) {
      setPendingMenu(undefined);
      return;
    }
    if (
      model.content.busy ||
      (pendingMenu.folder !== undefined &&
        (currentFolder !== pendingMenu.folder || model.content.folder.state === 'loading'))
    )
      return;
    setPendingMenu(undefined);
    setMenu(pendingMenu.value);
  }, [pendingMenu, model]);
  useLayoutEffect(() => {
    setCardWidth(view.cardWidth);
    sizeControl.current?.setValue(view.cardWidth);
  }, [displayScope, view.cardWidth]);
  useLayoutEffect(() => {
    if (detailsView || treePreview) return;
    const scroller = scroll.current!,
      container = grid.current!;
    const enabled = () =>
      !latest.current.content.busy &&
      !root.current?.closest('[inert]') &&
      !nativeDragSource.current;
    gallery.current = mountImageGallery(container, {
      scrollElement: scroller,
      scrollAnchor: 'offset',
      virtualGrid: true,
      decorate: (node, item) => {
        node.dataset.spaceCut = String(cutIds.current?.has(spaceIdentity(item.id)) ?? false);
        node.dataset.spaceDrop = String(latest.current.content.dropHover === item.id);
      },
      frameSelection: true,
      size: cardSize,
      clickSelect: (key, event) => callbacks.current.click(key, event),
      select: (key, checked) =>
        callbacks.current.select(
          checked
            ? [...new Set([...selectedRef.current, key])]
            : selectedRef.current.filter((item) => item !== key),
        ),
      activate: (key) => callbacks.current.open(key),
      action: (key) => callbacks.current.preview(key),
      symbol: (item) => {
        const entry = indexed.current.get(item.id);
        const name = currentVisuals.current.icon(entry);
        return symbols.current?.querySelector(`[data-symbol="${name}"] svg`) ?? undefined;
      },
      context: (key, event, opener) => callbacks.current.context(key, event, opener),
      image: async (assetId, edge) => {
        const [key, generation] = JSON.parse(assetId);
        const result = await callbacks.current.act({
          command: 'thumbnail',
          entry: { rootId: spaceRootId(key), key, generation },
          edge,
        });
        if (!result?.source) throw Error('Thumbnail unavailable');
        return result.source;
      },
      navigation: {
        enabled,
        get filterMatch() {
          return latest.current.content.queryPane === 'files' ? (item: GalleryItem) => item.id !== '..' : undefined;
        },
        onNavigate: (item, modifiers) => {
          if (!modifiers.ctrlKey) callbacks.current.click(item.id, modifiers);
        },
      },
      interactions: {
        root: layout.current!,
        marqueeScrollArea: root.current!,
        enabled,
        viewport: () => scroller.getBoundingClientRect(),
        canReorder: () => false,
        beginDrag: async () => {
          throw Error('Native transfer required');
        },
        nativeDrag: (key, button) => callbacks.current.drag(key, button),
        drop: () => {},
        reorder: () => {},
        focusedId: () => gallery.current?.commandItem()?.id ?? callbacks.current.focusedId,
        clickBackground: (id) => callbacks.current.clickBackground(id),
        selectRange: (keys, additive) =>
          callbacks.current.select([
            ...new Set([...(additive ? selectedRef.current : []), ...keys]),
          ]),
        targets: () => [],
        scrollTargets: () => [scroller],
        more: () => {},
      },
    });
    return () => {
      gallery.current?.dispose();
      gallery.current = undefined;
    };
  }, [model.id, detailsView, treePreview]);
  useLayoutEffect(() => {
    sizeControl.current = mountGallerySizeControl(size.current!, {
      label: t('space.size'),
      hideLabel: true,
      range: cardSize,
      value: latest.current.content.view.cardWidth,
      change: setCardWidth,
      commit: (value) => {
        void act({ command: 'view', target: workView, patch: { cardWidth: value } }).then((result) => {
          const current = latest.current.content;
          if (!result.ok && current.workViews.selectedId === workView.id) {
            setCardWidth(current.view.cardWidth);
            sizeControl.current?.setValue(current.view.cardWidth);
          }
        });
      },
    });
    return () => {
      sizeControl.current?.dispose();
    };
  }, [model.id, displayScope, language]);
  useLayoutEffect(() => {
    const slider = size.current?.querySelector('input');
    if (slider) slider.disabled = model.content.busy;
  }, [model.id, displayScope, model.content.busy, language]);
  const filteringFiles = model.content.queryPane === 'files';
  const showParent = !filteringFiles && !atBoundary && hasFolder && showFolders && !spaceIsRoot(currentFolder);
  const thumbnailItems = useMemo(() => {
    if (detailsView || treePreview) return [];
    const labels: string[] = [],
      actions: GalleryItem['actions'] = [];
    const items: GalleryItem[] = model.content.entries.map((entry) => ({
      id: entry.key,
      assetId: visuals.assetId(entry),
      title: entry.name,
      description: spaceRelativeKey(entry.key),
      detail: '',
      labels,
      actions,
      state: 'ready',
    }));
    if (showParent)
      items.unshift({
        id: '..',
        assetId: '',
        title: '../',
        description: t('space.parentFolder'),
        detail: '',
        labels,
        actions,
        state: 'ready',
        selected: false,
        selectable: false,
        navigationOnly: true,
      });
    return items;
  }, [detailsView, treePreview, model.content.entries, showParent, language, visuals]);
  useLayoutEffect(() => {
    if (!thumbnailItems.length) return;
    const selectedIds = new Set(selected);
    for (const item of thumbnailItems) item.selected = selectedIds.has(item.id);
  }, [thumbnailItems, selected]);
  useLayoutEffect(() => {
    if (detailsView) return;
    gallery.current?.setModel({
      items: thumbnailItems,
      cardWidth,
      view: 'cards',
      fit: 'contain',
      selection: 'multiple',
      empty: emptyFiles,
    });
  }, [detailsView, model, thumbnailItems, selected, cardWidth, emptyFiles, language]);
  useLayoutEffect(() => {
    if (!detailsView && fileFocus.key) gallery.current?.setActiveItem(fileFocus.key);
  }, [detailsView, fileFocus.key, thumbnailItems]);
  useLayoutEffect(() => {
    // A folder can arrive in batches. Consume the request once, even for an empty folder.
    if (!pendingFirstFile.current) return;
    const { folder, entries } = model.content;
    if (
      treePreview ||
      !view.selectFirstFileOnOpen ||
      model.content.query ||
      selectedRef.current.length ||
      folder.state === 'unavailable'
    ) {
      pendingFirstFile.current = false;
      return;
    }
    if (folder.state !== 'ready') return;
    const media = spaceSortMedia(view);
    if (
      media.video &&
      entries.some(
        (entry) =>
          (entry.details?.state === 'unrequested' || entry.details?.state === 'loading') &&
          spaceDetailsNeededForSort(entry, media),
      )
    ) return;
    pendingFirstFile.current = false;
    const first = entries.find((entry) => !entry.directory);
    if (!first) return;
    anchor.current = first.key;
    select([first.key]);
    setFileFocus((previous) => ({ ...previous, key: first.key }));
    // Keep keyboard focus in the folder tree or toolbar when navigation started there.
    const navigation = detailsNavigation.current ?? gallery.current;
    if (grid.current?.contains(document.activeElement)) navigation?.focusItem(first.key);
    else {
      navigation?.setActiveItem(first.key);
      gallery.current?.reveal(first.key);
    }
  }, [model]);
  useEffect(() => {
    const area = sidebar.current;
    if (!area || model.content.view.treeDragLocked) return;
    let pressed: { key: string; x: number; y: number; button: 1 | 2 } | undefined;
    const down = (event: PointerEvent) => {
      suppressContext.current = false;
      const item = (event.target as Element).closest<HTMLElement>('[data-space-folder],[data-space-tree-file]');
      const id = item?.dataset.spaceFolder ?? item?.dataset.spaceTreeFile;
      if (id && id !== boundary && [0, 2].includes(event.button))
        pressed = {
          key: id,
          x: event.clientX,
          y: event.clientY,
          button: event.button === 2 ? 2 : 1,
        };
    };
    const move = (event: PointerEvent) => {
      if (!pressed) return;
      if (!(event.buttons & pressed.button)) {
        pressed = undefined;
        return;
      }
      if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < 6) return;
      const value = pressed;
      pressed = undefined;
      event.preventDefault();
      callbacks.current.drag(value.key, value.button, true);
    };
    const clear = () => {
      pressed = undefined;
    };
    area.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', clear, true);
    window.addEventListener('pointercancel', clear, true);
    window.addEventListener('blur', clear);
    return () => {
      area.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', clear, true);
      window.removeEventListener('pointercancel', clear, true);
      window.removeEventListener('blur', clear);
    };
  }, [leftMinimized, model.content.view.treeDragLocked, boundary]);
  const showMenuRef = useRef(showMenu);
  showMenuRef.current = showMenu;
  const treeIndex = useMemo(() => {
    const entries = new Map<string, SpaceEntry>();
    const folders = new Map<string, SpaceEntry[]>();
    for (const folder of model.content.tree) {
      const directories: SpaceEntry[] = [];
      for (const entry of folder.entries) {
        entries.set(entry.key, entry);
        directories.push(entry);
      }
      folders.set(folder.key, directories);
    }
    const roots = new Map(model.content.roots.map((root) => [root.id, root]));
    return { entries, folders, roots };
  }, [model.content.tree, model.content.roots]);
  const known = treeIndex.entries;
  const expandedTreeSet = useMemo(
    () => new Set(model.content.view.expanded),
    [model.content.view.expanded],
  );
  const cutTreeSet = useMemo(() => new Set(model.content.cut), [model.content.cut]);
  const buildTree = (key: string, dialog: boolean): TreeViewItem => {
    const entry = treeIndex.entries.get(key);
    const children = treeIndex.folders.get(key);
    const isRoot = spaceIsRoot(key) || key === boundary;
    const file = !!entry && !entry.directory;
    const rootEntry = isRoot ? treeIndex.roots.get(spaceRootId(key)) : undefined;
    const showIcon = isRoot || dialog || model.content.view.showSubfolderIcons !== false;
    return {
      id: `folder:${key}`,
      label: spaceIsRoot(key) ? (rootEntry?.name ?? key) : spaceName(key),
      title: spaceIsRoot(key) ? rootEntry?.path : spaceRelativeKey(key),
      icon: (file || showIcon) && (
        <Icon
          name={file ? visuals.icon(entry) : spaceIsRoot(key) && spaceRootId(key) !== standardSpaceRoot ? 'folder-external' : 'folder'}
          size={16}
        />
      ),
      status: isRoot
        ? rootEntry?.state === 'disconnected'
          ? t('folderSources.disconnected')
          : rootEntry?.state === 'unavailable'
            ? t('folderSources.unavailable')
            : rootEntry?.state === 'loading'
              ? t('folderSources.loading')
              : rootEntry?.access === 'read-only'
                ? t('folderSources.readOnlyShortLabel')
                : undefined
        : undefined,
      expanded: expandedTreeSet.has(key),
      expandable: !file && (!entry || entry.navigable),
      activationDisabled: !file && !!entry && !entry.navigable,
      onDoubleClick: file ? () => callbacks.current.open(key) : undefined,
      commands: file ? [{ key: 'Enter', run: () => callbacks.current.open(key) }] : undefined,
      contentAttributes: {
        [file ? 'data-space-tree-file' : 'data-space-folder']: key,
        'data-space-drop': String(model.content.dropHover === key),
        'data-space-cut': String(cutTreeSet.has(key)),
      },
      contextMenu: dialog
        ? undefined
        : (opener, point) => {
            if (file) callbacks.current.select([key]);
            const targets = entry && !isRoot ? [reference(entry)] : [];
            void showMenuRef.current(
              {
                opener,
                point,
                selection: targets,
                item: rootEntry?.state === 'ready'
                  ? { key, rootId: rootEntry.id, generation: rootEntry.generation }
                  : targets[0],
                destination: file ? currentFolder : key,
                tree: true,
              },
              !file && (!entry || entry.navigable) ? key : undefined,
            );
          },
      children: expandedTreeSet.has(key) ? children?.filter((child) => !dialog || child.directory).map((child) => buildTree(child.key, dialog)) : undefined,
    };
  };
  const searchRoot = treePreview && model.content.query.trim() && !workView.displayRootIds ? boundary ?? currentFolder : undefined;
  const treeRoots = (dialog: boolean) => {
    const base = (dialog ? undefined : searchRoot) ?? boundary;
    return base ? [buildTree(base, dialog)] : model.content.roots.map((root) => buildTree(root.id + ':', dialog));
  };
  const treeMatch = useMemo(() => model.content.queryPane && (treePreview || model.content.queryPane === 'tree')
    ? spaceNameMatcher(model.content.query) : undefined, [model.content.queryPane, model.content.query, treePreview]);
  const sidebarTreeItems = useMemo(
    () => {
      const rows = treeRoots(false);
      if (!treeMatch) return rows;
      if (!treePreview) return filterSpaceFolderRows(rows, treeMatch);
      return rows.filter((row) => treeMatch(row.label) || treeIndex.folders.get(row.id.slice(7))?.length);
    },
    [
      model.content.roots,
      treeIndex,
      treeMatch,
      treePreview,
      visuals,
      boundary,
      searchRoot,
      currentFolder,
      expandedTreeSet,
      cutTreeSet,
      model.content.dropHover,
      model.content.view.showSubfolderIcons,
      language,
    ],
  );
  const tree = (
    target = currentFolder,
    choose = (key: string) => run({ command: 'view', patch: { folder: key } }),
    dialog = false,
  ) => (
    <TreeView
      label={t('space.folders')}
      items={
        dialog ? treeRoots(true) : sidebarTreeItems
      }
      selectedId={`folder:${!dialog && treePreview && selected.length === 1 ? selected[0] : target}`}
      filterMatch={!dialog && treeMatch ? (item) => treeMatch(item.label) : undefined}
      onSelect={(id) => {
        const key = id.slice(7);
        if (!dialog && treePreview && known.get(key)?.directory === false) select([key]);
        else {
          if (!dialog && treePreview) select([]);
          choose(key);
        }
      }}
      onNavigate={!dialog && treePreview ? (id) => {
        const key = id.slice(7);
        select(known.get(key)?.directory === false ? [key] : []);
      } : undefined}
      onExpandedChange={(id, expanded) =>
        run({
          command: 'expand',
          key: id.slice(7),
          expanded,
          editToken: dialog ? edit?.token : undefined,
        })
      }
      expansionLabel={(item, expanded) =>
        t(expanded ? 'space.collapse' : 'space.expand', { name: item.label })
      }
    />
  );
  const openEdit = (
    kind: Edit['kind'],
    targets = selection(),
    destination = currentFolder,
    opener = document.activeElement as HTMLElement,
  ) => {
    if (
      openingEdit.current ||
      edit ||
      !writable(destination) ||
      targets.some((entry) => !writable(entry.key))
    )
      return;
    openingEdit.current = true;
    void act({ command: 'edit-open', edit: { kind, selection: targets, destination } })
      .then((result) => {
        if (result?.ok && result.editToken)
          setEdit({ token: result.editToken, kind, selection: targets, destination, opener });
      })
      .finally(() => {
        openingEdit.current = false;
      });
  };
  const operate = (operation: SpaceOperation) => {
    if (operation.command === 'paste' && !writable(operation.destination)) return;
    if (
      (operation.command === 'cut' || operation.command === 'operation') &&
      operation.selection.some((entry) => !writable(entry.key))
    )
      return;
    if (
      operation.command === 'operation' &&
      operation.destination !== undefined &&
      !writable(operation.destination)
    )
      return;
    run({ command: 'file-operation', operation });
  };
  const menuItems = (value: Menu) =>
    buildSpaceMenuItems({
      value,
      model,
      selected,
      includeSubfolders,
      modules,
      t,
      find,
      writable,
      open,
      run,
      operate,
      openEdit,
      manageWorkViews,
      openManagement,
      select,
    });
  const toolbarSelection = selection();
  const selectionReadOnly = toolbarSelection.some((entry) => !writable(entry.key));
  const explorer = (
    <section
      inert={managing}
      aria-hidden={managing || undefined}
      ref={root}
      className="space-page"
      style={{ '--space-item-row-height': itemRowHeight + 'px' } as CSSProperties}
      aria-label={t('space.title')}
      onFocusCapture={(event) => {
        const target = event.target as HTMLElement;
        setFolderTreeFocused(!!target.closest('.space-folder-scroll [role="tree"]'));
        const id = target.closest<HTMLElement>('[data-image-id]')?.dataset.imageId;
        if (id)
          setFileFocus((previous) => (previous.key === id ? previous : { ...previous, key: id }));
      }}
      onPointerDownCapture={(event) => {
        if (
          event.button === 0 &&
          event.isPrimary &&
          (event.target as Element).closest('[data-image-id]')
        )
          setPressedPreview(previewKey ?? null);
        if (!(event.target as Element).closest('[role="menu"]')) menuRequest.current++;
        if (!nativeDragSource.current) suppressContext.current = false;
      }}
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes('Files') || arming.current) return;
        event.preventDefault();
        const layout = dropLayout();
        if (layout) {
          dropArmed.current = true;
          arming.current = true;
          void act({ command: 'drop-layout', layout }).finally(() => {
            arming.current = false;
          });
        }
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'none';
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onContextMenuCapture={(event) => {
        if (suppressContext.current) {
          event.preventDefault();
          event.stopPropagation();
          suppressContext.current = false;
        }
      }}
      onKeyDownCapture={(event) => {
        if (!(event.target as Element).closest('[role="menu"]')) menuRequest.current++;
        if (
          event.nativeEvent.isComposing ||
          event.keyCode === 229 ||
          event.defaultPrevented ||
          edit ||
          manager ||
          preview ||
          menu ||
          model.content.busy
        )
          return;
        const target = event.target as Element;
        if (
          target.closest('.space-details thead') &&
          event.altKey &&
          event.shiftKey &&
          ['ArrowLeft', 'ArrowRight', 'Backspace'].includes(event.key)
        )
          return;
        if (
          target.closest(
            '[role="menu"],[role="dialog"],[data-space-module],[data-space-extension-pane]',
          )
        )
          return;
        if (target.closest('input:not([type="checkbox"]),textarea,select,[contenteditable="true"]'))
          return;
        if (searchFilter.handleKey(event)) return;
        const treeKey = target.closest<HTMLElement>('[data-tree-item]')?.dataset.treeItem?.slice(7);
        const targets =
          target.closest<HTMLElement>('[data-image-id]')?.dataset.imageId === '..'
            ? []
            : treeKey === undefined
              ? selection()
              : treeKey && known.has(treeKey)
                ? [reference(known.get(treeKey)!)]
                : [];
        const destination = !treePreview && treeKey && known.get(treeKey)?.directory !== false ? treeKey : currentFolder,
          ctrl = event.ctrlKey || event.metaKey,
          key = event.key.toLowerCase();
        let action: (() => void) | undefined;
        if (ctrl && !event.altKey) {
          if (key === 'c' || key === 'x')
            action = () => {
              if (targets.length) {
                if (key === 'c' && event.shiftKey) run({ command: 'copy-paths', entries: targets });
                else operate({ command: key === 'c' ? 'copy' : 'cut', selection: targets });
              }
            };
          if (key === 'v') action = () => operate({ command: 'paste', destination });
          if (key === 'z') action = () => run({ command: 'undo' });
          if (key === 'a' && !treePreview && treeKey === undefined)
            action = () => select(entries().map((entry) => entry.key));
          if (key === 'n' && event.shiftKey) action = () => openEdit('new-folder', [], destination);
        } else if (!ctrl) {
          if (event.altKey && event.key === 'ArrowLeft') action = () => run({ command: 'back' });
          if (event.altKey && event.key === 'ArrowRight')
            action = () => run({ command: 'forward' });
          if (event.key === 'F2' && targets.length)
            action = () => openEdit('rename', targets, destination);
          if (event.key === 'Delete' && targets.length)
            action = () =>
              event.shiftKey
                ? openEdit('permanent', targets, destination)
                : operate({ command: 'operation', kind: 'delete', selection: targets });
          if (event.key === 'F5') action = () => run({ command: 'refresh' });
          if (!atBoundary && ((event.altKey && event.key === 'ArrowUp') || event.key === 'Backspace'))
            action = () => run({ command: 'view', patch: { folder: spaceParent(currentFolder) } });
          if (event.key === 'Enter' && treeKey === undefined && target.closest('[data-image-id]'))
            action = () => open(target.closest<HTMLElement>('[data-image-id]')!.dataset.imageId!);
        }
        if (action) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) action();
        }
      }}
    >
      <span hidden ref={symbols}>
        {visuals.symbols.map((name) => <span key={name} data-symbol={name}><Icon name={name} size={96} /></span>)}
      </span>
      <SpaceLocation
        onManage={(opener) =>
          hasFolder || scoped ? manageWorkViews(opener) : openManagement(opener, { section: 'folder-sources' })
        }
        folder={currentFolder}
        boundary={boundary}
        rootName={
          model.content.roots.find((root) => root.id === spaceRootId(currentFolder))?.name ?? ''
        }
        path={model.content.folderPath}
        busy={model.content.busy}
        dropHover={model.content.dropHover}
        navigate={(folder) => run({ command: 'view', patch: { folder } })}
        open={() => run({ command: 'open-folder' })}
        copy={async () => {
          const result = await act({ command: 'copy-path' });
          return !!result?.ok;
        }}
      />
      <SpaceToolbar
        model={model}
        currentFolder={currentFolder}
        atBoundary={atBoundary}
        toolbarSelection={toolbarSelection}
        selectionReadOnly={selectionReadOnly}
        writable={writable}
        menu={menu}
        workViewBarOpen={workViewBarOpen}
        displayBarOpen={displayBarOpen}
        searchBarOpen={searchBarOpen}
        query={query}
        notice={notice}
        selection={selection}
        run={run}
        operate={operate}
        onToggleMenu={(opener) => {
          if (menu?.opener === opener) {
            menuRequest.current++;
            setPendingMenu(undefined);
            setMenu(undefined);
            opener.focus({ preventScroll: true });
            return;
          }
          void showMenu({
            opener,
            selection: selection(),
            destination: currentFolder,
            toolbar: true,
          });
        }}
        onToggleSearch={() => {
          focusSearch.current = !searchBarOpen;
          void act({ command: 'view', patch: { searchBarOpen: !searchBarOpen } }).then(
            (result) => {
              if (!result?.ok) focusSearch.current = false;
            },
          );
        }}
      />
      <SpaceWorkViewBar
        open={workViewBarOpen}
        workViews={workViews}
        busy={model.content.busy}
        onOpenWindow={(viewId) => run({ command: 'work-view-open-window', viewId })}
        onSelectWorkView={(viewId) => run({ command: 'work-view-select', viewId })}
        onManageWorkViews={manageWorkViews}
      />
      <SpaceDisplayBar
        leftPaneOpen={!leftMinimized}
        view={model.content.view}
        sortDescription={sortDescription}
        busy={model.content.busy}
        size={size}
        onView={(patch) => run({ command: 'view', patch })}
      />
      <div
        ref={search}
        id="space-search-panel"
        className="space-search-panel"
        hidden={!searchBarOpen}
      >
        <PageSearchField
          value={query}
          label={searchLabel}
          clearOnEscape
          disabled={model.content.busy}
          onSearch={(value) => {
            if (!value && temporarySearchPane) {
              const pane = temporarySearchPane === 'tree' || treePreview ? '.space-folder-scroll' : '.space-files';
              root.current?.querySelector<HTMLElement>(pane + ' [data-navigation-root]')?.focus({ preventScroll: true });
            }
            searchFilter.change(value);
          }}
        />
      </div>
      <SettingsStatusArea collapseWhenEmpty />
      <div className="space-panes" data-overlay={floating}>
        <PagePaneLayout
          element={layout}
          rightGroup={{
            overlay: floating,
            render: (panes) => (
              <div ref={extensions.panel} className="space-extension-panels" inert={extensions.hidden}>
                {panes}
              </div>
            ),
          }}
          additionalRight={
            right && rightColumn
              ? [
                  {
                    ...rightColumn,
                    id: right.lease,
                    children: (
                      <div
                        className="space-extension-contents"
                        data-space-module={right.id}
                        ref={setRightColumnOutlet}
                      >
                        {rightColumn.children}
                      </div>
                    ),
                  },
                ]
              : []
          }
          right={
            right && rightPane
              ? {
                  ...rightPane,
                  children: (
                    <div
                      className="space-extension-contents"
                      key={right.lease}
                      data-space-module={right.id}
                    >
                      {rightPane.children}
                    </div>
                  ),
                }
              : undefined
          }
          left={{
            ...leftPane,
            children: (
              <>
                <SpacePaneToolbar label={t('space.folders')} showHeading>
                  <SpacePaneToolbarButton
                    icon="settings"
                    label={t('folderSources.manage')}
                    disabled={model.content.busy}
                    onClick={(event) => void openManagement(event.currentTarget, { section: 'folder-sources' })}
                  />
                  <SpacePaneToolbarButton
                    icon="lock"
                    label={t('space.treeDragLock')}
                    aria-pressed={!!model.content.view.treeDragLocked}
                    disabled={model.content.busy}
                    onClick={() =>
                      run({
                        command: 'view',
                        patch: { treeDragLocked: !model.content.view.treeDragLocked },
                      })
                    }
                  />
                  <SpacePaneToolbarButton
                    icon={treeSortDirection === 'ascending' ? 'sort-ascending' : 'sort-descending'}
                    label={t('space.sort.keyLabel', {
                      column: t('space.treeSortDirection'), direction: t(`space.${treeSortDirection}`),
                    })}
                    disabled={model.content.busy}
                    onClick={() => run({
                      command: 'view',
                      patch: { treeSortDirection: treeSortDirection === 'ascending' ? 'descending' : 'ascending' },
                    })}
                  />
                </SpacePaneToolbar>
                <div className="space-navigation-frame">
                  <div className="space-folder-scroll">
                    {tree()}
                    {treeMatch && !sidebarTreeItems.length && emptyFiles && (
                      <p className="space-filter-empty">{emptyFiles}</p>
                    )}
                  </div>
                </div>
              </>
            ),
          }}
        >
          <div
            ref={previewLayout}
            className="space-preview-layout"
            data-placement={treePreview ? 'center' : rightPreview ? 'right' : 'bottom'}
          >
            {!treePreview && <div
              className="space-files-frame space-navigation-frame"
              data-space-drop={model.content.dropHover === currentFolder}
            >
              <div
                ref={scroll}
                className={detailsView ? 'space-files' : 'space-files space-files-thumbnails'}
                aria-label={t('space.files')}
                onContextMenu={(event) => {
                  if (event.defaultPrevented) return;
                  event.preventDefault();
                  void showMenu({
                    opener: grid.current!,
                    point: { x: event.clientX, y: event.clientY },
                    selection: selection(),
                    destination: currentFolder,
                  });
                }}
              >
                <div key={detailsView ? 'details' : 'gallery'} ref={grid}>
                  {detailsView && (
                    <SpaceDetailsView
                      key={spaceWorkViewScopeKey(workView, 'details')}
                      navigationRef={detailsNavigation}
                      fileIcon={visuals.icon}
                      entries={model.content.entries}
                      selected={selected}
                      cut={model.content.cut}
                      dropHover={model.content.dropHover}
                      parent={showParent}
                      folder={currentFolder}
                      view={model.content.view}
                      sortDescription={sortDescription}
                      showLocation={showDetailsLocation}
                      rowHeight={detailRowHeight}
                      scroll={scroll}
                      columnFitContainer={rightPreview ? previewLayout : undefined}
                      page={root}
                      suspended={model.content.busy || !!edit || !!preview || !!menu}
                      holdOrder={!!model.content.dropActive || !!model.content.dropLayoutRequest}
                      empty={emptyFiles}
                      filtering={filteringFiles}
                      initialFocus={fileFocus}
                      onFocus={(key, column) => {
                        setFileFocus((previous) =>
                          previous.key === key && previous.column === column
                            ? previous
                            : { key, column },
                        );
                      }}
                      onSelect={select}
                      onBackgroundClick={clickBackground}
                      onClick={click}
                      onOpen={open}
                      onContext={context}
                      onDrag={drag}
                      onView={(patch) => run({ command: 'view', patch })}
                      onColumnWidth={(column, width) =>
                        act({ command: 'details-column-width', column, width })
                      }
                      onResetColumnWidths={() => run({ command: 'details-column-width-reset-all' })}
                      onForceStackedChange={(forceStacked) =>
                        act({ command: 'details-force-stacked', forceStacked })
                      }
                      onColumnVisibility={(column, visible) =>
                        run({ command: 'details-column-visibility', column, visible })
                      }
                      onColumnMove={async (column, before) =>
                        (await act({ command: 'details-column-move', column, before })).ok === true
                      }
                      onMetadata={(entries) =>
                        act({ command: 'details-metadata', entries: entries.map(reference) })
                      }
                      onLayout={() => scheduleDropLayout.current()}
                    />
                  )}
                </div>
              </div>
            </div>}
            {!managing && <SpacePreviewPane
              central={treePreview}
              keepFrame={!treePreview && view.previewPaneOpen !== false && view.showEmptyPreviewPane === true}
              emptyText={missingScope || (treePreview && query.trim() && !model.content.tree.some((branch) => branch.entries.length)) ? emptyFiles : undefined}
              open={openFile}
              modules={modules}
              entry={
                (treePreview || model.content.view.previewPaneOpen !== false) && visiblePreview
                  ? find(visiblePreview)
                  : undefined
              }
              right={rightPreview}
              resizeScope={displayScope}
              percent={rightPreview ? previewSizes.right : previewSizes.bottom}
              resize={(percent) =>
                startTransition(async () => {
                  setPreviewSize({ scope: displayScope, placement: rightPreview ? 'right' : 'bottom', percent });
                  const patch = rightPreview
                    ? { previewPaneWidthPercent: percent }
                    : { previewPanePercent: percent };
                  await act({ command: 'view', patch });
                })
              }
            />}
          </div>
          <SpaceScopeFooter model={model} counts={counts} query={query} selectedFile={selectedFile} />
        </PagePaneLayout>
        {rightPanels.length > 0 && (
          <div
            className="space-extension-toolbar"
            ref={extensions.toolbar}
            role="group"
            aria-label={t('space.extensionToolbar')}
            {...buttonGroupProps('vertical')}
          >
            <IconButton
              icon="pin"
              label={t('space.extensionPanel.pinned')}
              hint={t(pinned ? 'space.extensionPanel.unpin' : 'space.extensionPanel.pin')}
              aria-pressed={pinned}
              disabled={model.content.busy}
              onClick={() => run({ command: 'view', patch: { extensionPanelPinned: !pinned } })}
            />
            {rightPanels.flatMap((panel) =>
              panel.actions.map((action) => (
                <IconButton
                  key={`${panel.lease}:${action.id}`}
                  icon={action.icon}
                  label={action.label}
                  data-space-panel-module={panel.id}
                  data-space-panel-action={action.id}
                  aria-pressed={right?.lease === panel.lease && rightSlot?.actionId === action.id}
                  onClick={() => void toggleRight(panel.lease, action)}
                />
              )),
            )}
          </div>
        )}
      </div>
      {menu && (
        <ContextMenu
          stableWidth
          title={
            menu.selection.length
              ? t('space.selection', { count: menu.selection.length })
              : t('space.actions')
          }
          {...menu}
          items={menuItems(menu)}
          close={() => setMenu(undefined)}
        />
      )}
      {edit && (
        <SpaceEditDialog
          value={edit}
          tree={(key, choose) => tree(key, choose, true)}
          title={t(
            `space.action.${edit.kind === 'new-folder' ? 'newFolder' : edit.kind}`,
            undefined,
            edit.kind,
          )}
          rootPath={model.content.rootPath}
          roots={model.content.roots}
          writable={writable}
          close={() => {
            run({ command: 'edit-close', editToken: edit.token });
            setEdit(undefined);
          }}
          submit={async (name, destination) => {
            const result = await act({
              command: 'edit-commit',
              editToken: edit.token,
              name,
              destination,
            });
            if (result?.ok) setEdit(undefined);
            return result?.ok ? '' : result?.error || t('space.error.operation');
          }}
        />
      )}
      {modules.map(({ ui, ctx }) => ui.status && <Fragment key={ui.id}>{ui.status(ctx)}</Fragment>)}
      {preview?.node}
      {!managing && modules.map(
        (m) => m.ui.selectionChanged && <SelectionObserver key={m.ctx.module.lease} mounted={m} />,
      )}
    </section>
  );
  return (
    <>
      {explorer}
      {manager && (
        <DeferredManagement>
          {(ManagementPage) => (
            <ManagementPage
              key={manager.token}
              manager={manager}
              revision={model.revision}
              definitions={workViews.definitions}
              activeId={workViews.selectedId}
              close={() => void act({ command: 'management-close', token: manager.token }, null, true)}
              answerLeave={(request, allowed) =>
                void act({ command: 'management-leave', token: manager.token, request, allowed }, null, true)
              }
              change={(action) => act({ ...action, token: manager.token }, null, true)}
            />
          )}
        </DeferredManagement>
      )}
    </>
  );
}
