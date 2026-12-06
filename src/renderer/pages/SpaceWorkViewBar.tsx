import { useState } from 'react';
import type { SpacePageModel } from '../../shared/space-page';
import type { IconName } from '../Icon';
import { useHostTranslation } from '../HostTranslation';
import { ContextMenu } from '../ui/context-menu/ContextMenu';
import { IconButton } from '../ui/controls/IconButton';
import { AdaptiveToolbar, AdaptiveToolbarGroup } from '../ui/page/AdaptiveToolbar';
import { spaceWorkViewName } from '../../shared/space';

const builtInIcons: ReadonlyMap<string, IconName> = new Map([
  ['all', 'files'], ['image', 'image'], ['sound', 'music'], ['video', 'video'],
]);

export function SpaceWorkViewBar({
  open,
  workViews,
  busy,
  onSelectWorkView,
  onManageWorkViews,
  onOpenWindow,
}: {
  open: boolean;
  workViews: SpacePageModel['content']['workViews'];
  busy: boolean;
  onSelectWorkView(id: string): void;
  onManageWorkViews(opener: HTMLElement): void;
  onOpenWindow(id: string): void;
}) {
  const { t } = useHostTranslation();
  const [workViewMenu, setWorkViewMenu] = useState<{
    viewId: string;
    opener: HTMLButtonElement;
    point?: { x: number; y: number };
  }>();
  if (workViewMenu && (!open || busy)) setWorkViewMenu(undefined);
  return (
    <AdaptiveToolbar
      id="space-work-view-bar"
      className="space-work-view-bar"
      hidden={!open}
      aria-label={t('space.workViews.title')}
    >
      <AdaptiveToolbarGroup aria-label={t('space.workViews.title')} labelPriority={1}>
        {workViews.definitions.filter((definition) => definition.visible).map((definition) => (
          <IconButton
            key={definition.id}
            icon={builtInIcons.get(definition.id) ?? 'list'}
            label={spaceWorkViewName(definition, t)}
            showLabel
            collapseLabel={builtInIcons.has(definition.id) && definition.name === undefined}
            disabled={busy}
            data-space-work-view={definition.id}
            aria-pressed={definition.id === workViews.selectedId}
            onClick={() => onSelectWorkView(definition.id)}
            onContextMenu={(event) => {
              event.preventDefault();
              if (!busy) setWorkViewMenu({
                viewId: definition.id,
                opener: event.currentTarget,
                point: event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined,
              });
            }}
            onKeyDown={(event) => {
              if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
              event.preventDefault();
              event.stopPropagation();
              if (!busy) setWorkViewMenu({ viewId: definition.id, opener: event.currentTarget });
            }}
          />
        ))}
        {workViewMenu && (
          <ContextMenu
            title={t('space.workViews.title')}
            {...workViewMenu}
            items={[{
              label: t('space.workViews.openWindow'),
              icon: 'external-link',
              run: () => onOpenWindow(workViewMenu.viewId),
            }, {
              label: t('space.workViews.manage'),
              icon: 'settings',
              run: () => onManageWorkViews(workViewMenu.opener),
            }]}
            close={() => setWorkViewMenu(undefined)}
          />
        )}
      </AdaptiveToolbarGroup>
    </AdaptiveToolbar>
  );
}
