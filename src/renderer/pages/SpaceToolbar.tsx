import { Icon } from '../Icon';
import {
  AdaptiveToolbar,
  AdaptiveToolbarGroup,
  AdaptiveToolbarLabel,
} from '../ui/page/AdaptiveToolbar';
import { ActionButton } from '../ui/controls/ActionButton';
import { IconButton } from '../ui/controls/IconButton';
import { PageNotice, type PageNoticeRequest } from '../ui/page/PageNotice';
import { useHostTranslation } from '../HostTranslation';
import { SpacePreviewStatus } from './SpacePreviewStatus';
import { fileSize } from '../../shared/file-metadata';
import type { SpaceMenuState, SpacePageCommand } from './space-context-menu';
import {
  spaceDimensions,
  spaceDuration,
  spaceFrameRate,
  spaceIsRoot,
  spaceParent,
  spaceSampleRate,
  type SpaceEntry,
  type SpaceOperation,
  type SpacePageModel,
  type SpaceSelection,
} from './space-presentation';

export function SpaceToolbar({
  model,
  currentFolder,
  atBoundary,
  toolbarSelection,
  selectionReadOnly,
  writable,
  menu,
  workViewBarOpen,
  displayBarOpen,
  searchBarOpen,
  query,
  notice,
  selection,
  run,
  operate,
  onToggleMenu,
  onToggleSearch,
}: {
  model: SpacePageModel;
  currentFolder: string;
  atBoundary: boolean;
  toolbarSelection: SpaceSelection;
  selectionReadOnly: boolean;
  writable(id: string): boolean;
  menu: SpaceMenuState | undefined;
  workViewBarOpen: boolean;
  displayBarOpen: boolean;
  searchBarOpen: boolean;
  query: string;
  notice: PageNoticeRequest | undefined;
  selection(): SpaceSelection;
  run(action: SpacePageCommand): void;
  operate(operation: SpaceOperation): void;
  onToggleMenu(opener: HTMLElement): void;
  onToggleSearch(): void;
}) {
  const { t } = useHostTranslation();
  return (
    <AdaptiveToolbar
      className="space-toolbar page-header"
      aria-label={t('space.toolbar')}
    >
      <AdaptiveToolbarGroup aria-label={t('space.navigation')} labelPriority={4}>
        <IconButton
          icon="arrow-left"
          label={t('space.back')}
          showLabel
          disabled={model.content.busy || !model.content.navigation.back}
          onClick={() => run({ command: 'back' })}
        />
        <IconButton
          icon="arrow-right"
          label={t('space.forward')}
          showLabel
          disabled={model.content.busy || !model.content.navigation.forward}
          onClick={() => run({ command: 'forward' })}
        />
        <IconButton
          icon="arrow-up"
          label={t('space.toolbar.up')}
          hint={t('space.parentFolder')}
          showLabel
          disabled={model.content.busy || !model.content.folderPath || atBoundary || spaceIsRoot(currentFolder)}
          onClick={() => run({ command: 'view', patch: { folder: spaceParent(currentFolder) } })}
        />
        <IconButton
          icon="refresh"
          label={t('space.toolbar.refresh')}
          hint={t('space.action.refresh')}
          showLabel
          disabled={model.content.busy}
          onClick={() => run({ command: 'refresh' })}
        />
      </AdaptiveToolbarGroup>
      <AdaptiveToolbarGroup aria-label={t('space.actions')} labelPriority={3}>
        <IconButton
          icon="cut"
          label={t('space.action.cut')}
          showLabel
          disabled={model.content.busy || !toolbarSelection.length || selectionReadOnly}
          onClick={() => operate({ command: 'cut', selection: selection() })}
        />
        <IconButton
          icon="copy"
          label={t('space.action.copy')}
          showLabel
          disabled={model.content.busy || !toolbarSelection.length}
          onClick={() => operate({ command: 'copy', selection: selection() })}
        />
        <IconButton
          icon="download"
          label={t('space.action.paste')}
          showLabel
          disabled={model.content.busy || !model.content.canPaste || !writable(currentFolder)}
          onClick={() => operate({ command: 'paste', destination: currentFolder })}
        />
        <IconButton
          icon="trash"
          label={t('space.action.delete')}
          showLabel
          disabled={model.content.busy || !toolbarSelection.length || selectionReadOnly}
          onClick={() => operate({ command: 'operation', kind: 'delete', selection: selection() })}
        />
        <IconButton
          icon="undo"
          label={t('space.action.undo')}
          hint={model.content.undo.title || t('space.action.undo')}
          showLabel
          disabled={model.content.busy || !model.content.undo.available}
          onClick={() => run({ command: 'undo' })}
        />
        <IconButton
          icon="more"
          label={t('space.actions')}
          showLabel
          data-space-actions
          aria-haspopup="menu"
          aria-expanded={!!menu?.opener.hasAttribute('data-space-actions')}
          disabled={model.content.busy}
          onPointerDown={(event) => {
            // Let a second click close the menu before focus leaves it.
            if (menu?.opener === event.currentTarget) event.preventDefault();
          }}
          onClick={(event) => onToggleMenu(event.currentTarget)}
        />
      </AdaptiveToolbarGroup>
      <AdaptiveToolbarGroup aria-label={t('space.viewSettings')} labelPriority={2}>
        <ActionButton
          disabled={model.content.busy}
          aria-pressed={workViewBarOpen}
          aria-expanded={workViewBarOpen}
          aria-label={t('space.workViews.title')}
          title={t('space.workViews.title')}
          aria-controls="space-work-view-bar"
          onClick={() => run({ command: 'view', patch: { workViewBarOpen: !workViewBarOpen } })}
        >
          <Icon name="files" size={16} />
          <AdaptiveToolbarLabel>{t('space.workViews.title')}</AdaptiveToolbarLabel>
        </ActionButton>
        <ActionButton
          disabled={model.content.busy}
          aria-pressed={displayBarOpen}
          aria-expanded={displayBarOpen}
          aria-label={t('space.toolbar.view')}
          title={t('space.toolbar.view')}
          aria-controls="space-display-bar"
          onClick={() => run({ command: 'view', patch: { displayBarOpen: !displayBarOpen } })}
        >
          <Icon name="settings" size={16} />
          <AdaptiveToolbarLabel>{t('space.toolbar.view')}</AdaptiveToolbarLabel>
        </ActionButton>
        <ActionButton
          className="space-search-toggle"
          aria-label={t('space.searchToggle')}
          title={t('space.searchToggle')}
          disabled={model.content.busy}
          aria-pressed={searchBarOpen}
          aria-expanded={searchBarOpen}
          aria-controls="space-search-panel"
          onClick={onToggleSearch}
        >
          <Icon name="search" size={16} />
          <AdaptiveToolbarLabel>{t('space.searchToggle')}</AdaptiveToolbarLabel>
          {!!query.trim() && (
            <span className="space-search-active">{t('space.searchActive')}</span>
          )}
        </ActionButton>
      </AdaptiveToolbarGroup>
      <PageNotice
        request={notice}
        busy={model.content.busy}
        label={t('space.notice')}
        refreshLabel={t('space.action.refresh')}
        status={
          model.content.error ||
          (model.content.folder.state === 'unavailable'
            ? t(
                model.content.folder.error === 'DISCONNECTED'
                  ? 'folderSources.disconnected'
                  : model.content.folder.error === 'BOUNDARY'
                    ? 'folderSources.unavailable'
                    : 'space.error.folder',
              )
            : model.content.folder.partial
              ? t('space.partial')
              : '')
        }
        refresh={() => run({ command: 'refresh' })}
      />
    </AdaptiveToolbar>
  );
}

export function SpaceScopeFooter({
  model,
  counts,
  query,
  selectedFile,
}: {
  model: SpacePageModel;
  counts: {
    totalBytes: number;
    selectedCount: number;
    selectedFiles: number;
    selectedBytes: number;
  };
  query: string;
  selectedFile?: SpaceEntry;
}) {
  const { t, language } = useHostTranslation();
  const details = selectedFile?.details;
  let summary = '';
  if (details?.state === 'ready') {
    const { duration, width, height, videoCodec, audioCodec, frameRate, sampleRate } = details;
    summary = [
      duration !== undefined && spaceDuration(duration),
      width && height && spaceDimensions(width, height),
      videoCodec && t('space.details.videoCodec', { codec: videoCodec }),
      audioCodec && t('space.details.audioCodec', { codec: audioCodec }),
      frameRate && spaceFrameRate(frameRate, language),
      sampleRate && spaceSampleRate(sampleRate, language),
    ]
      .filter(Boolean)
      .join(' · ');
  }
  return (
    <footer className="space-scope" title={model.content.rootPath}>
      <span>
        {t(
          model.content.folder.state === 'loading' ? 'space.loadingCountSize' : 'space.countSize',
          {
            count: model.content.entries.length,
            size: fileSize(counts.totalBytes),
          },
        )}
        {counts.selectedCount > 0 && (
          <>
            {' · '}
            {t(counts.selectedFiles ? 'space.selectedCountSize' : 'space.selectedCount', {
              count: counts.selectedCount,
              size: fileSize(counts.selectedBytes),
            })}
          </>
        )}
        <SpacePreviewStatus />
      </span>
      {!!query.trim() && <span>{t('space.searchActive')}</span>}
      {summary && <span className="space-scope-metadata">{summary}</span>}
      {model.content.busy && <span className="space-scope-description">{t('space.busy')}</span>}
    </footer>
  );
}
