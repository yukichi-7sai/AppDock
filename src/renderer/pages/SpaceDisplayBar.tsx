import { useState, type RefObject } from 'react';
import { spaceDetailsColumns, type SpaceViewSettings } from '../../shared/space';
import type { SpacePageAction } from './space-presentation';
import { IconButton } from '../ui/controls/IconButton';
import { FilterSelect } from '../ui/controls/FilterSelect';
import { useHostTranslation } from '../HostTranslation';
import { AdaptiveToolbar, AdaptiveToolbarGroup } from '../ui/page/AdaptiveToolbar';
import { ContextMenu } from '../ui/context-menu/ContextMenu';

type ViewPatch = Extract<SpacePageAction, { command: 'view' }>['patch'];

export function SpaceDisplayBar({
  leftPaneOpen,
  view,
  sortDescription,
  busy,
  size,
  onView,
}: {
  leftPaneOpen: boolean;
  view: Omit<SpaceViewSettings, 'folder' | 'expanded'>;
  sortDescription: string;
  busy: boolean;
  size: RefObject<HTMLDivElement | null>;
  onView(patch: ViewPatch): void;
}) {
  const { t } = useHostTranslation();
  const [viewOptions, setViewOptions] = useState<HTMLButtonElement>();
  if (viewOptions && (view.displayBarOpen === false || busy)) setViewOptions(undefined);
  return (
    <AdaptiveToolbar
      id="space-display-bar"
      className="space-display-bar"
      hidden={view.displayBarOpen === false}
      aria-label={t('space.viewSettings')}
    >
      <AdaptiveToolbarGroup aria-label={t('space.panels')}>
        <IconButton
          icon="panel-left"
          label={t('space.toolbar.showFolderTree')}
          aria-pressed={leftPaneOpen}
          disabled={view.view === 'tree-preview'}
          onClick={() => onView({ leftPaneMinimized: leftPaneOpen })}
        />
      </AdaptiveToolbarGroup>
      <AdaptiveToolbarGroup aria-label={t('space.view')} labelPriority={2}>
        <IconButton
          icon="table"
          label={t('space.details')}
          showLabel
          disabled={busy}
          aria-pressed={view.view === 'details'}
          onClick={() => onView({ view: 'details' })}
        />
        <IconButton
          icon="grid"
          label={t('space.cards')}
          showLabel
          disabled={busy}
          aria-pressed={view.view === 'cards'}
          onClick={() => onView({ view: 'cards' })}
        />
        <IconButton icon="folder-tree" label={t('space.tree-preview')} showLabel disabled={busy}
          aria-pressed={view.view === 'tree-preview'} onClick={() => onView({ view: 'tree-preview' })} />
        <div
          className="space-size-control"
          hidden={view.view !== 'cards'}
          ref={size}
          title={t('space.size')}
        />
        {view.view !== 'tree-preview' && (['bottom', 'right'] as const).map((placement) => {
          const pressed =
            view.previewPaneOpen !== false && (view.previewPanePlacement ?? 'bottom') === placement;
          return (
            <IconButton
              key={placement}
              icon={placement === 'bottom' ? 'split-horizontal' : 'split-vertical'}
              label={t(`space.previewPane.${placement}`)}
              disabled={busy}
              aria-pressed={pressed}
              onClick={() => onView({ previewPaneOpen: !pressed, previewPanePlacement: placement })}
            />
          );
        })}
      </AdaptiveToolbarGroup>
      <AdaptiveToolbarGroup aria-label={t('space.folders')} labelPriority={3}>
        <IconButton
          icon="folder"
          label={t('space.showFolders')}
          showLabel
          disabled={busy || view.view === 'tree-preview'}
          aria-pressed={view.showFolders}
          onClick={() => onView({ showFolders: !view.showFolders })}
        />
        <IconButton
          icon="files"
          label={t('space.includeSubfolders')}
          showLabel
          disabled={busy || view.view === 'tree-preview'}
          aria-pressed={view.includeSubfolders}
          onClick={() => onView({ includeSubfolders: !view.includeSubfolders })}
        />
        <IconButton
          icon="more"
          label={t('space.displayOptions')}
          className="space-display-options"
          showLabel
          disabled={busy}
          aria-haspopup="menu"
          aria-expanded={!!viewOptions}
          onPointerDown={(event) => {
            if (viewOptions) event.preventDefault();
          }}
          onKeyDown={(event) => {
            if (
              busy ||
              event.key !== 'ArrowDown' ||
              event.altKey ||
              event.ctrlKey ||
              event.metaKey ||
              event.nativeEvent.isComposing ||
              event.keyCode === 229
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            setViewOptions(event.currentTarget);
          }}
          onClick={(event) => {
            if (viewOptions) {
              setViewOptions(undefined);
              event.currentTarget.focus({ preventScroll: true });
            } else setViewOptions(event.currentTarget);
          }}
        />
        {viewOptions && (
          <ContextMenu
            title={t('space.displayOptions')}
            opener={viewOptions}
            items={[
              {
                label: t('space.showHidden'),
                checked: view.showHidden === true,
                disabled: busy,
                run: () => onView({ showHidden: !view.showHidden }),
              },
              {
                label: t('space.compactMode'),
                checked: view.compactMode === true,
                disabled: busy || view.view === 'tree-preview',
                run: () => onView({ compactMode: !view.compactMode }),
              },
              {
                label: t('space.showDetailsLocation'),
                checked: view.showDetailsLocation !== false,
                disabled: busy || view.view !== 'details' || !view.includeSubfolders,
                run: () => onView({ showDetailsLocation: view.showDetailsLocation === false }),
              },
              {
                label: t('space.showSubfolderIcons'),
                checked: view.showSubfolderIcons !== false,
                disabled: busy,
                run: () => onView({ showSubfolderIcons: view.showSubfolderIcons === false }),
              },
              {
                label: t('space.autoExpandCurrentFolder'),
                checked: view.autoExpandCurrentFolder !== false,
                disabled: busy,
                run: () => onView({ autoExpandCurrentFolder: view.autoExpandCurrentFolder === false }),
              },
              {
                label: t('space.previewPane.showEmpty'),
                checked: view.showEmptyPreviewPane === true,
                disabled: busy || view.view === 'tree-preview',
                run: () => onView({ showEmptyPreviewPane: !view.showEmptyPreviewPane }),
              },
              {
                label: t('space.selectFirstFileOnOpen'),
                checked: view.selectFirstFileOnOpen === true,
                disabled: busy || view.view === 'tree-preview',
                run: () => onView({ selectFirstFileOnOpen: !view.selectFirstFileOnOpen }),
              },
              {
                label: t('space.selectFocusedFileOnBlankClick'),
                checked: view.selectFocusedFileOnBlankClick === true,
                disabled: busy || view.view === 'tree-preview',
                run: () => onView({ selectFocusedFileOnBlankClick: !view.selectFocusedFileOnBlankClick }),
              },
            ]}
            close={() => setViewOptions(undefined)}
          />
        )}
      </AdaptiveToolbarGroup>
      <AdaptiveToolbarGroup aria-label={t('space.sort')}>
        <FilterSelect
          aria-label={t('space.sort')}
          title={sortDescription}
          aria-description={sortDescription}
          disabled={busy || view.view === 'tree-preview'}
          value={view.sort}
          allValue="name"
          onChange={(event) => onView({ sort: event.target.value as SpaceViewSettings['sort'] })}
        >
          {spaceDetailsColumns.map((sort) => (
            <option key={sort} value={sort}>
              {t(`space.sort.${sort}`)}
            </option>
          ))}
        </FilterSelect>
        <IconButton
          icon={view.direction === 'ascending' ? 'sort-ascending' : 'sort-descending'}
          label={t(view.direction === 'ascending' ? 'space.ascending' : 'space.descending')}
          hint={sortDescription}
          aria-description={sortDescription}
          disabled={busy || view.view === 'tree-preview'}
          onClick={() =>
            onView({ direction: view.direction === 'ascending' ? 'descending' : 'ascending' })
          }
        />
      </AdaptiveToolbarGroup>
    </AdaptiveToolbar>
  );
}
