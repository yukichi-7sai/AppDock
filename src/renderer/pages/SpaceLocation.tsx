import { useLayoutEffect, useRef, useState } from 'react';
import { spaceName, spaceRelativeKey, spaceRootId, spaceIsRoot } from './space-presentation';
import { FolderBreadcrumb } from '../ui/page/FolderBreadcrumb';
import { SettingsCopyButton } from '../settings-ui/SettingsCopyButton';
import { ActionButton } from '../ui/controls/ActionButton';
import { ContextMenu } from '../ui/context-menu/ContextMenu';
import { buttonGroupProps } from '../ui/item-navigation/ButtonGroupNavigation';
import { useHostTranslation } from '../HostTranslation';
import { Icon } from '../Icon';
import { standardSpaceRoot } from '../../shared/space';

export function SpaceLocation({
  folder,
  rootName,
  boundary,
  path,
  busy,
  dropHover,
  navigate,
  open,
  copy,
  onManage,
}: {
  folder: string;
  rootName: string;
  boundary?: string;
  path: string;
  busy: boolean;
  dropHover?: string;
  navigate(folder: string): void;
  open(): void;
  copy(): Promise<boolean>;
  onManage(opener: HTMLElement): void;
}) {
  const { t } = useHostTranslation();
  const root = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  const [opener, setOpener] = useState<HTMLElement>();
  const rootKey = boundary ?? spaceRootId(folder) + ':';
  const keys = [
    rootKey,
    ...spaceRelativeKey(folder).slice(boundary ? spaceRelativeKey(boundary).length : 0)
      .split('/')
      .filter(Boolean)
      .map((_, i, parts) => rootKey + (spaceIsRoot(rootKey) ? '' : '/') + parts.slice(0, i + 1).join('/')),
  ];
  const keep = width >= 700 ? 3 : width >= 450 ? 2 : 1;
  const hidden = keys.length > keep + 1 ? keys.slice(1, -keep) : [];
  const visible = hidden.length ? [rootKey, '...', ...keys.slice(-keep)] : keys;
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => setWidth(root.current!.clientWidth));
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => setOpener(undefined), [folder, busy, width]);
  return (
    <header ref={root} className="space-location page-header" {...buttonGroupProps()}>
      {path && (
        <>
          <Icon
            name={
              spaceIsRoot(folder) && spaceRootId(folder) !== standardSpaceRoot
                ? 'folder-external'
                : 'folder'
            }
            size={19}
          />
          <FolderBreadcrumb
            className="space-breadcrumb"
            label={t('space.location')}
            openLabel={t('space.openFolder')}
            disabled={busy}
            items={visible.map((key) => ({
              key,
              label: key === '...' ? '…' : spaceIsRoot(key) ? rootName : spaceName(key),
            }))}
            itemAttributes={(key) =>
              key === '...'
                ? {
                    'data-space-ancestors': '',
                    'aria-label': t('space.ancestors'),
                    'aria-haspopup': 'menu',
                    'aria-expanded': String(!!opener),
                  }
                : { 'data-space-folder': key, 'data-space-drop': String(dropHover === key) }
            }
            onNavigate={(key) =>
              key === '...'
                ? setOpener(root.current!.querySelector<HTMLElement>('[data-space-ancestors]')!)
                : navigate(key)
            }
            onOpen={open}
          />
          <SettingsCopyButton
            label={t('space.copyPath')}
            disabled={busy}
            feedbackKey={path}
            onCopy={copy}
          />
        </>
      )}
      <ActionButton icon data-space-manage="" className="space-manage-button" disabled={busy}
        onClick={(event) => onManage(event.currentTarget)}>
        <Icon name="settings" size={16} />{t(path ? 'space.management.open' : 'folderSources.manage')}
      </ActionButton>
      {opener && (
        <ContextMenu
          title={t('space.ancestors')}
          opener={opener}
          items={hidden.map((key) => ({ label: spaceName(key), run: () => navigate(key) }))}
          close={() => setOpener(undefined)}
        />
      )}
    </header>
  );
}
