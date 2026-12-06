import type { ContextMenuItem } from '../ui/context-menu/ContextMenu';
import type { MountedModule } from './space-extensions/types';
import type { SpaceEditState } from './SpaceEditDialog';
import {
  spaceIsRoot,
  spaceParent,
  spaceRootId,
  type SpaceEntry,
  type SpaceOperation,
  type SpacePageAction,
  type SpacePageModel,
  type SpaceSelection,
} from './space-presentation';

export type SpacePageCommand = SpacePageAction extends infer T
  ? T extends SpacePageAction
    ? Omit<T, 'id' | 'type' | 'revision'>
    : never
  : never;

export type SpaceMenuState = {
  opener: HTMLElement;
  point?: { x: number; y: number };
  selection: SpaceSelection;
  item?: SpaceSelection[number];
  destination: string;
  undo?: SpacePageModel['content']['undo'];
  tree?: boolean;
  toolbar?: boolean;
};

export function buildSpaceMenuItems({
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
}: {
  value: SpaceMenuState;
  model: SpacePageModel;
  selected: string[];
  includeSubfolders: boolean;
  modules: MountedModule[];
  t: (key: string, params?: Record<string, string | number>, fallback?: string) => string;
  find: (key: string) => SpaceEntry | undefined;
  writable: (id: string) => boolean;
  open: (key: string) => void;
  run: (action: SpacePageCommand) => void;
  operate: (operation: SpaceOperation) => void;
  openEdit: (
    kind: SpaceEditState['kind'],
    targets?: SpaceSelection,
    destination?: string,
    opener?: HTMLElement,
  ) => void;
  select: (keys: string[]) => void;
  manageWorkViews(opener: HTMLElement): void;
  openManagement(opener: HTMLElement, target: import('../../shared/space-management').SpaceManagementTarget): void;
}): ContextMenuItem[] {
  const targets = value.selection,
    has = targets.length > 0,
    busy = model.content.busy;
  const pointed = value.opener.closest<HTMLElement>('[data-image-id]')?.dataset.imageId;
  const item = value.item;
  const entries = targets.flatMap((target) => find(target.key) ?? []);
  return [
    {
      label: t('space.action.open'),
      icon: 'external-link',
      shortcut: 'Enter',
      disabled: !has || busy,
      run: () => open(targets[0].key),
    },
    ...(item ? [{
      label: t('space.openFolder'),
      icon: 'folder-external' as const,
      disabled: busy,
      run: () => run({ command: 'reveal', entry: item }),
    }] : []),
    ...modules.flatMap(({ ui, ctx }) => {
      if (!ui.menu) return [];
      const eligible = entries.filter((entry) =>
        ctx.module.kinds.includes(entry.directory ? 'folder' : 'file'),
      );
      return eligible.length ? ui.menu(ctx, eligible, pointed, value.opener, targets.length) : [];
    }),
    ...(includeSubfolders && targets.length === 1
      ? [
          {
            label: t('space.action.containingFolder'),
            icon: 'folder' as const,
            disabled: busy,
            run: () => run({ command: 'view', patch: { folder: spaceParent(targets[0].key) } }),
          },
        ]
      : []),
    {
      label: t('space.action.cut'),
      icon: 'cut',
      shortcut: 'Ctrl+X',
      disabled: !has || busy || targets.some((entry) => !writable(entry.key)),
      separator: true,
      run: () => operate({ command: 'cut', selection: targets }),
    },
    {
      label: t('space.action.copy'),
      icon: 'copy',
      shortcut: 'Ctrl+C',
      disabled: !has || busy,
      run: () => operate({ command: 'copy', selection: targets }),
    },
    {
      label: t('space.action.copyPaths'),
      icon: 'link',
      shortcut: 'Ctrl+Shift+C',
      disabled: !has || busy,
      run: () => run({ command: 'copy-paths', entries: targets }),
    },
    ...(targets.length === 1 && find(targets[0].key)?.media === 'image'
      ? [
          {
            label: t('space.action.copyImage'),
            icon: 'image' as const,
            disabled: busy,
            run: () => run({ command: 'copy-image', entries: targets }),
          },
        ]
      : []),
    {
      label: t('space.action.paste'),
      icon: 'download',
      shortcut: 'Ctrl+V',
      disabled: !model.content.canPaste || busy || !writable(value.destination),
      run: () => operate({ command: 'paste', destination: value.destination }),
    },
    {
      label: t('space.action.move'),
      icon: 'folder-move',
      disabled: !has || busy || targets.some((entry) => !writable(entry.key)),
      run: () => openEdit('move', targets, value.destination, value.opener),
    },
    {
      label: t('space.action.rename'),
      icon: 'edit',
      shortcut: 'F2',
      disabled: !has || busy || targets.some((entry) => !writable(entry.key)),
      run: () => openEdit('rename', targets, value.destination, value.opener),
    },
    {
      label: t('space.action.delete'),
      icon: 'trash',
      shortcut: 'Delete',
      danger: true,
      disabled: !has || busy || targets.some((entry) => !writable(entry.key)),
      run: () => operate({ command: 'operation', kind: 'delete', selection: targets }),
    },
    {
      label: t('space.action.permanent'),
      icon: 'trash',
      shortcut: 'Shift+Delete',
      danger: true,
      disabled: !has || busy || targets.some((entry) => !writable(entry.key)),
      run: () => openEdit('permanent', targets, value.destination, value.opener),
    },
    {
      label: t('space.action.newFolder'),
      icon: 'folder-plus',
      shortcut: 'Ctrl+Shift+N',
      separator: true,
      disabled: busy || !writable(value.destination),
      run: () => openEdit('new-folder', [], value.destination, value.opener),
    },
    ...(value.tree && !has && spaceIsRoot(value.destination) && model.content.folderPath
      ? [
          {
            label: t('folderSources.edit'),
            icon: 'settings' as const,
            disabled: busy,
            separator: true,
            run: () => openManagement(value.opener, { section: 'folder-sources', sourceId: spaceRootId(value.destination) }),
          },
        ]
      : []),
    {
      label: value.undo?.title || t('space.action.undo'),
      icon: 'undo',
      truncate: true,
      shortcut: 'Ctrl+Z',
      disabled: !value.undo?.available || busy,
      run: () => run({ command: 'undo' }),
    },
    {
      label: t('space.action.refresh'),
      icon: 'refresh',
      shortcut: 'F5',
      disabled: busy,
      run: () => run({ command: 'refresh' }),
    },
    ...(!value.tree
      ? [
          {
            label: t('space.action.selectAll'),
            icon: 'select-all' as const,
            shortcut: 'Ctrl+A',
            separator: true,
            disabled:
              busy ||
              !model.content.entries.length ||
              selected.length === model.content.entries.length,
            run: () => select(model.content.entries.map((entry) => entry.key)),
          },
          {
            label: t('space.action.clearSelection'),
            icon: 'clear-selection' as const,
            disabled: busy || !selected.length,
            run: () => select([]),
          },
        ]
      : []),
    ...(value.toolbar
      ? [
          {
            label: t('space.workViews.openWindow'),
            disabled: busy,
            run: () => run({ command: 'work-view-open-window', viewId: model.content.workViews.selectedId }),
          },
          {
            label: t('folderSources.manage'),
            separator: true,
            disabled: busy,
            run: () => openManagement(value.opener, { section: 'folder-sources' }),
          },
          {
            label: t('space.workViews.manage'),
            disabled: busy,
            run: () => manageWorkViews(value.opener),
          },
          {
            label: t('spaceExtensions.manage'),
            disabled: busy,
            run: () => openManagement(value.opener, { section: 'extensions' }),
          },
        ]
      : []),
  ];
}
