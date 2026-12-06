import { useEffect, useRef, useState } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { hostText } from '../../shared/i18n';
import { Icon } from '../../shared/ui-icons';
import type {
  TitlebarApi,
  TitlebarButton,
  TitlebarGroupView,
  TitlebarMenuAnchor,
  TitlebarMenuEntry,
  TitlebarMenuExit,
  WindowBarApi,
  WindowBarModel,
  WindowBarRegion,
} from '../../shared/window-bars';
import { buttonGroupProps } from '../ui/item-navigation/ButtonGroupNavigation';
import { AppDockMark } from '../ui/AppDockMark';
import { TitlebarButtonContent } from './TitlebarButtonContent';
import './bars.css';

declare global {
  interface Window {
    appdockBars: { titlebar: TitlebarApi; statusbar: WindowBarApi };
  }
}
const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const titlebarGroupSelector = 'button[data-titlebar-group]';
const visible = (element: HTMLElement) =>
  element.getClientRects().length && getComputedStyle(element).visibility === 'visible';

function restoreTitlebarFocus(root: HTMLElement, restore: { id: string; exit: TitlebarMenuExit }) {
  const button = root.querySelector<HTMLButtonElement>(
    `${titlebarGroupSelector}[data-titlebar-group="${CSS.escape(restore.id)}"]:not(:disabled)`,
  );
  if (!button || !visible(button)) return;
  if (restore.exit === 'opener') {
    button.focus({ preventScroll: true });
    return;
  }
  const tabOrder = [
    ...document.querySelectorAll<HTMLElement>(
      'button, input, select, textarea, a[href], summary, [tabindex], [contenteditable="true"]',
    ),
  ].filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(':disabled') &&
      !element.closest('[inert], [hidden]') &&
      visible(element),
  );
  const index = tabOrder.indexOf(button);
  const step = restore.exit === 'next' ? 1 : -1;
  const next = tabOrder[(index + step + tabOrder.length) % tabOrder.length];
  (next ?? button).focus();
}

function visibleGroupAnchors(root: HTMLElement): TitlebarMenuAnchor[] {
  return [...root.querySelectorAll<HTMLButtonElement>(`${titlebarGroupSelector}:not(:disabled)`)]
    .filter(visible)
    .flatMap((button) => {
      const rect = button.getBoundingClientRect();
      const rail = button.parentElement!.getBoundingClientRect();
      const x = Math.max(rect.left, rail.left);
      const width = Math.min(rect.right, rail.right) - x;
      return width > 0 ? [{ id: button.dataset.titlebarGroup!, x, width }] : [];
    });
}
export function WindowBar({ region }: { region: WindowBarRegion }) {
  const api = window.appdockBars[region];
  const root = useRef<HTMLDivElement>(null);
  const { t } = useHostTranslation();
  const [model, setModel] = useState<WindowBarModel>();
  const [session, setSession] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [menuId, setMenuId] = useState<string | null>(null);
  const titlebarApi = region === 'titlebar' ? window.appdockBars.titlebar : undefined;
  const latest = useRef<WindowBarModel | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const accept = (next: WindowBarModel) => {
      if (
        !live ||
        (latest.current?.region === next.region && latest.current.revision > next.revision)
      )
        return;
      if (latest.current?.update.busy !== next.update.busy) setError('');
      latest.current = next;
      setModel(next);
    };
    const unsubscribe = api.onChanged(accept);
    void api
      .connect()
      .then((connection) => {
        if (live) {
          accept(connection.snapshot);
          setSession(connection.sessionId);
        }
      })
      .catch(() => setError(hostText('workspace.bars.connectFailed')));
    const focus = api.onFocus((edge) => {
      const items = [
        ...(root.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []),
      ].filter(visible);
      (edge === 'first' ? items[0] : items.at(-1))?.focus();
    });
    const menu = titlebarApi?.onMenuChanged((state) => {
      setMenuId(state.id);
      if ('restore' in state && state.restore && root.current)
        restoreTitlebarFocus(root.current, state.restore);
    });
    return () => {
      live = false;
      unsubscribe();
      focus();
      menu?.();
    };
  }, []);
  useEffect(() => {
    if (session && model)
      void api.ready(session).catch(() => setError(hostText('workspace.bars.readyFailed')));
  }, [session, !!model]);
  const act = (operation: keyof WindowBarModel['actions']) => {
    const actionId = model?.actions[operation];
    if (!actionId || pending) return;
    setError('');
    setPending(true);
    void api
      .invoke({ sessionId: session, actionId, requestId: crypto.randomUUID() })
      .catch(() => setError(hostText('workspace.bars.operationFailed')))
      .finally(() => setPending(false));
  };
  const menu = (type: 'toggle' | 'open' | 'hover', id: string, entry: TitlebarMenuEntry) => {
    if (!titlebarApi || !session || !root.current) return;
    void titlebarApi
      .menu({ sessionId: session, type, id, entry, anchors: visibleGroupAnchors(root.current) })
      .catch(() => setError(hostText('workspace.bars.operationFailed')));
  };
  const dismissMenu = () => {
    if (menuId && session)
      void titlebarApi?.menu({ sessionId: session, type: 'dismiss' }).catch(() => {});
  };
  if (!model) return null;
  const progress = model.update.progress;
  const updateOperation = model.update.busy && (
    <section
      className={`update-operation${error ? ' has-error' : ''}`}
      aria-label={t('workspace.bars.updateProgress')}
    >
      <Icon name="refresh" size={14} />
      <span
        className="update-operation-message"
        role={error ? 'alert' : 'status'}
        title={error || model.update.phase}
      >
        {error || model.update.phase}
      </span>
      {progress && (
        <>
          <progress
            aria-label={t('workspace.bars.downloadProgress', { name: progress.name })}
            max={progress.totalBytes ?? 1}
            value={
              progress.totalBytes
                ? Math.min(progress.receivedBytes, progress.totalBytes)
                : undefined
            }
          />
          <small>
            {progress.index}/{progress.count} · {megabytes(progress.receivedBytes)}
            {progress.totalBytes ? ` / ${megabytes(progress.totalBytes)}` : ''}
          </small>
        </>
      )}
      <button
        className="text-button"
        disabled={!model.actions.cancel}
        onClick={() => {
          const actionId = model.actions.cancel;
          if (actionId)
            void api
              .invoke({ sessionId: session, actionId, requestId: crypto.randomUUID() })
              .catch(() => setError(hostText('workspace.bars.cancelFailed')));
        }}
      >
        {t('common.cancel')}
      </button>
    </section>
  );
  const renderButton = (item: TitlebarButton) => {
    const { id, title, operation } = item;
    if (item.icon || item.assetId || item.displayStyle !== undefined) {
      return (
        <button
          key={id}
          className="titlebar-command titlebar-decorated"
          title={title}
          aria-label={title}
          data-active={
            (operation === 'notifications' && model.activeNotificationCount > 0) || undefined
          }
          aria-pressed={operation === 'soundToggle' ? model.speechPlaybackEnabled : undefined}
          disabled={pending || !model.actions[operation]}
          onClick={() => act(operation)}
        >
          <TitlebarButtonContent item={item} fallback="extensions" asset={titlebarApi!.asset} />
        </button>
      );
    }
    if (operation === 'back' || operation === 'forward') {
      const direction = operation;
      return (
        <button
          key={id}
          className="titlebar-nav-button"
          data-direction={direction}
          disabled={!model.actions[direction]}
          aria-label={direction === 'back' ? t('navigation.back') : t('navigation.forward')}
          title={direction === 'back' ? t('navigation.back') : t('navigation.forward')}
          onClick={() => act(direction)}
        >
          <Icon name="arrow" size={22} />
        </button>
      );
    }
    if (operation === 'ribbonToggle')
      return (
        <button
          key={id}
          className="titlebar-nav-button"
          data-testid="ribbon-display-mode-toggle"
          disabled={pending || !model.actions.ribbonToggle}
          aria-label={t('commands.setting.toggleTitle', {
            title: t('settings.ribbonSettings.expandOnHover'),
          })}
          title={t('commands.setting.toggleTitle', {
            title: t('settings.ribbonSettings.expandOnHover'),
          })}
          onClick={() => act('ribbonToggle')}
        >
          <Icon name="ribbon-fold" size={20} />
        </button>
      );
    if (operation === 'palette')
      return (
        <button
          key={id}
          disabled={pending || !model.actions.palette}
          className="titlebar-search"
          onClick={() => act('palette')}
        >
          <Icon name="search" size={15} />
          <span>{t('commands.palette.search')}</span>
          {model.paletteKey && <kbd>{model.paletteKey}</kbd>}
        </button>
      );
    if (operation === 'notifications')
      return (
        <button
          key={id}
          disabled={pending || !model.actions.notifications}
          className="titlebar-notifications"
          data-testid="notification-center"
          data-active={model.activeNotificationCount > 0 || undefined}
          aria-label={t('workspace.bars.openNotifications', {
            count: model.activeNotificationCount,
          })}
          title={t('workspace.bars.notifications', { count: model.activeNotificationCount })}
          onClick={() => act('notifications')}
        >
          <Icon name="bell" size={17} />
        </button>
      );
    if (operation === 'soundToggle')
      return (
        <button
          key={id}
          className="titlebar-sound"
          data-testid="sound-toggle"
          data-muted={!model.speechPlaybackEnabled || undefined}
          disabled={pending || !model.actions.soundToggle}
          aria-label={t('commands.setting.toggleTitle', { title: t('sound.speech.enabled') })}
          aria-pressed={model.speechPlaybackEnabled}
          title={t(
            model.speechPlaybackEnabled ? 'workspace.bars.soundOn' : 'workspace.bars.soundMuted',
          )}
          onClick={() => act('soundToggle')}
        >
          <Icon name={model.speechPlaybackEnabled ? 'volume' : 'volume-off'} size={17} />
        </button>
      );
    return (
      <button
        key={id}
        className="titlebar-command"
        title={title}
        disabled={pending || !model.actions[operation]}
        onClick={() => act(operation)}
      >
        {title}
      </button>
    );
  };
  const layout = model.titlebar;
  const renderItem = (item: TitlebarButton | TitlebarGroupView) =>
    'children' in item ? (
      <button
        key={item.id}
        type="button"
        className="titlebar-group-button"
        data-titlebar-group={item.id}
        title={item.title}
        aria-label={item.title}
        aria-haspopup="menu"
        aria-expanded={menuId === item.id}
        disabled={model.update.busy || item.children.every((child) => 'separator' in child)}
        onClick={(event) => menu('toggle', item.id, event.detail ? 'pointer' : 'first')}
        onPointerEnter={(event) => {
          if (menuId && menuId !== item.id && event.pointerType === 'mouse')
            menu('hover', item.id, 'pointer');
        }}
        onKeyDown={(event) => {
          if (
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            event.nativeEvent.isComposing ||
            event.keyCode === 229 ||
            (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')
          )
            return;
          event.preventDefault();
          menu('open', item.id, event.key === 'ArrowDown' ? 'first' : 'last');
        }}
      >
        <TitlebarButtonContent item={item} fallback="folder" asset={titlebarApi!.asset} />
        {item.displayStyle !== 'text' && <Icon name="chevron-down" size={13} />}
      </button>
    ) : (
      renderButton(item)
    );
  const content =
    model.region === 'titlebar' && layout ? (
      <header
        className="titlebar"
        data-workspace-theme="titlebar"
        data-menu-open={menuId ? true : undefined}
        {...buttonGroupProps('horizontal')}
        onPointerDownCapture={(event) => {
          if (!(event.target as Element).closest(titlebarGroupSelector)) dismissMenu();
        }}
      >
        <div
          className="titlebar-navigation titlebar-items"
          data-titlebar-side="left"
          onScroll={dismissMenu}
        >
          {layout.left.map(renderItem)}
        </div>
        {(layout.showName || layout.showMark) && (
          <div className="title-brand">
            {layout.showMark && <AppDockMark />}
            {layout.showName && (
              <span>
                AppDock<span className="muted">.at365</span>
              </span>
            )}
          </div>
        )}
        <div
          className="titlebar-actions titlebar-items"
          data-titlebar-side="right"
          onScroll={dismissMenu}
        >
          {error && !model.update.busy && (
            <span className="bar-error" role="alert" title={error}>
              {error}
            </span>
          )}
          {layout.right.map(renderItem)}
        </div>
        <div className="window-controls">
          {(['minimize', 'maximize', 'close'] as const).map((operation, i) => (
            <button
              key={operation}
              aria-label={
                [
                  t('workspace.bars.minimize'),
                  model.maximized ? t('workspace.bars.restore') : t('workspace.bars.maximize'),
                  t('common.close'),
                ][i]
              }
              className={operation === 'close' ? 'window-close' : ''}
              onClick={() => act(operation)}
            >
              <Icon name={(['minus', 'square', 'close'] as const)[i]} size={14} />
            </button>
          ))}
        </div>
        {updateOperation}
      </header>
    ) : (
      <footer className="statusbar" data-workspace-theme="statusbar">
        <span
          className="statusbar-jobs"
          data-attention={model.jobs.attention > 0}
          title={t('generationJobs.countDetails', model.jobs)}
          role="group"
          aria-label={t('jobs.title')}
        >
          <span>{t('jobs.job')}</span>
          {(
            [
              ['jobsActive', 'jobs.group.active', model.jobs.active],
              ['jobsEnded', 'jobs.group.ended', model.jobs.ended],
              ['jobsAttention', 'jobs.group.attention', model.jobs.attention],
            ] as const
          ).map(
            ([op, label, count]) =>
              (op !== 'jobsAttention' || count > 0) && (
                <button
                  key={op}
                  type="button"
                  className="text-button"
                  disabled={!model.actions[op]}
                  onClick={() => act(op)}
                >
                  {t(label)} {count}
                </button>
              ),
          )}
        </span>
        <span className="statusbar-activity">
          <i />
          {t('workspace.bars.runningApplets', { count: model.runningApplets })}
        </span>
        {error && !model.update.busy && (
          <span className="bar-error" role="alert" title={error}>
            {error}
          </span>
        )}
        <span className="statusbar-version">
          AppDock.at365 <span className="muted">v{model.version}</span>
        </span>
      </footer>
    );
  return (
    <div className="workspace-bar" ref={root}>
      {content}
    </div>
  );
}
