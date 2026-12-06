import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HostTranslationProvider, useHostTranslation } from '../HostTranslation';
import { hostText } from '../../shared/i18n';
import { NotificationDismissButton } from '../notifications/DismissButton';
import { hasAcknowledgementAction } from '../../shared/notifications';
import { NotificationAnnouncements } from '../../shared/notification-announcements';
import type {
  NotificationBannerApi,
  NotificationBannerModel,
  NotificationItem,
} from '../../shared/notifications';
import './notifications.css';
declare global {
  interface Window {
    appdockNotifications: NotificationBannerApi;
  }
}
const api = window.appdockNotifications;
const levelKeys = {
  info: 'workspace.notifications.info',
  warning: 'notifications.warning',
  error: 'notifications.error',
} as const;
function App() {
  const { t } = useHostTranslation();
  const [model, setModel] = useState<NotificationBannerModel>();
  const [session, setSession] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState('');
  const lane = useRef<HTMLDivElement>(null);
  const pendingBodyActions = useRef(new Set<string>());
  const focused = useRef<string | null>(null);
  const announced = useRef(new NotificationAnnouncements());
  const [announcement, setAnnouncement] = useState({ text: '', urgent: false });
  useEffect(() => {
    let live = true;
    const accept = (next: NotificationBannerModel) => {
      if (!live) return;
      const fresh = announced.current.accept(next);
      if (!fresh) return;
      document.documentElement.dataset.theme = next.dark ? 'dark' : 'light';
      setModel(next);
      if (fresh.length)
        setAnnouncement({
          text: fresh
            .map((i) =>
              hostText('workspace.notifications.announcement', {
                level: hostText(levelKeys[i.level]),
                title: i.title,
              }),
            )
            .join('。'),
          urgent: fresh.some((i) => i.level === 'error'),
        });
    };
    const stop = api.onChanged(accept);
    void api
      .connect()
      .then((c) => {
        accept(c.snapshot);
        if (live) setSession(c.sessionId);
      })
      .catch((e) => setError(String(e)));
    return () => {
      live = false;
      stop();
    };
  }, []);
  useLayoutEffect(() => {
    if (session && model) void api.ready(session).catch((e) => setError(String(e)));
  }, [session, !!model]);
  useLayoutEffect(() => {
    const element = lane.current;
    if (!element) return;
    const update = () =>
      void api
        .resize(Math.max(1, Math.ceil(element.getBoundingClientRect().height)))
        .catch(() => {});
    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => observer.disconnect();
  }, [model, expanded, error]);
  const act = (item: NotificationItem, type: 'invoke' | 'dismiss', actionId?: string) => {
    const isOneShot =
      type === 'invoke' &&
      item.actions.some((action) => action.id === actionId && action.bodyClick === 'acknowledge');
    if (isOneShot && pendingBodyActions.current.has(item.id)) return;
    if (isOneShot) pendingBodyActions.current.add(item.id);
    setError('');
    void api
      .act({
        notificationId: item.id,
        revision: item.revision,
        requestId: crypto.randomUUID(),
        type,
        actionId,
      })
      .catch((e) => setError(String(e)))
      .finally(() => {
        if (isOneShot) pendingBodyActions.current.delete(item.id);
      });
  };
  if (!model) return null;
  const all = model.items;
  const pinned = focused.current && all.findIndex((i) => i.id === focused.current) >= 3;
  const items = expanded || pinned ? all : all.slice(0, 3);
  return (
    <div
      ref={lane}
      className={'notification-lane ' + (model.surface === 'desktop' ? 'desktop-lane' : '')}
      style={{ maxHeight: model.viewport.maxHeight }}
      onFocusCapture={(e) => {
        focused.current =
          (e.target as HTMLElement).closest<HTMLElement>('[data-notification-id]')?.dataset
            .notificationId ?? null;
      }}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) focused.current = null;
      }}
      onKeyDown={(e) => {
        if (e.isDefaultPrevented() || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229)
          return;
        if (e.key === 'Escape') {
          e.preventDefault();
          void api.focusHost();
        }
        if (e.key === 'Tab') {
          const buttons = [
            ...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
          ];
          if (
            e.shiftKey
              ? document.activeElement === buttons[0]
              : document.activeElement === buttons.at(-1)
          ) {
            e.preventDefault();
            void api.focusHost();
          }
        }
      }}
    >
      <div
        className="sr-only"
        aria-live={announcement.urgent ? 'assertive' : 'polite'}
        aria-atomic="true"
      >
        {announcement.text}
      </div>
      {items.map((item) => (
        <section
          key={item.id}
          className={
            'notification-card level-' + item.level + (item.dismissible ? ' dismissible' : '')
          }
          data-notification-id={item.id}
          role="region"
          aria-label={item.title}
        >
          <div className="notification-copy">
            <span className="notification-level">
              <span aria-hidden="true">
                {item.level === 'info' ? 'ⓘ' : item.level === 'warning' ? '⚠' : '⛔'}
              </span>{' '}
              {t(levelKeys[item.level])}
            </span>
            <strong>{item.title}</strong>
            <p>{item.body}</p>
          </div>
          {item.actions.length > 0 && (
            <div className="notification-actions">
              {item.actions.map((action) => (
                <button
                  key={action.id}
                  className={
                    action.bodyClick === 'acknowledge'
                      ? 'notification-body-link'
                      : action.primary
                        ? 'primary'
                        : ''
                  }
                  aria-label={action.bodyClick === 'acknowledge' ? action.label : undefined}
                  data-body-action={action.bodyClick || undefined}
                  disabled={item.busy || action.disabled}
                  onClick={() => act(item, 'invoke', action.id)}
                >
                  {action.bodyClick !== 'acknowledge' &&
                    (item.busy && action.primary ? t('common.working') : action.label)}
                </button>
              ))}
            </div>
          )}
          {item.dismissible && (
            <NotificationDismissButton
              title={item.title}
              acknowledge={hasAcknowledgementAction(item)}
              disabled={item.busy}
              onClick={() => act(item, 'dismiss')}
            />
          )}
        </section>
      ))}
      {all.length > 3 && (
        <button className="notification-more" onClick={() => setExpanded(!expanded)}>
          {expanded
            ? t('workspace.notifications.collapse')
            : t('workspace.notifications.more', { count: all.length - 3 })}
        </button>
      )}
      {model.surface === 'desktop' && (
        <button
          className="notification-more"
          onClick={() => void api.openCenter().catch((e) => setError(String(e)))}
        >
          {t('workspace.notifications.openCenter', { count: all.length })}
        </button>
      )}
      {error && all.length > 0 && (
        <p className="notification-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(
  <HostTranslationProvider>
    <App />
  </HostTranslationProvider>,
);
