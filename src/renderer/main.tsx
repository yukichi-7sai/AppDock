import { Ribbon } from './workspace/Ribbon';
import { KeyRecordingProviderId, SettingsControlsProvider } from './settings-ui/api';
import { HostTranslationProvider } from './HostTranslation';
import { SpacePageSlot } from './core-plugins/space';
import { WindowBarSlot } from './WindowBarSlot';
import { viewportReporter } from './viewport-reporter';
import { createDeferredPage } from './pages/DeferredPage';
import { Icon } from './Icon';
import { OperationFeedbackHost } from './operation-feedback/OperationFeedbackHost';
import { buttonGroupProps } from './ui/item-navigation/ButtonGroupNavigation';
import { corePluginForSettingsPage } from '../shared/core-plugins/catalog';
import { hostText } from '../shared/i18n';
import { useHostTranslation } from './HostTranslation';
import { flushSettingsPageInputs } from './settings-input-flush';
import type { SettingsIndexModel } from '../shared/settings-page';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { DockApi, HostSnapshot } from '../shared/contracts';
import './style.css';
import { shortcutKeysFromEvent } from '../shared/commands';
import { useSettingsEditor } from './useSettingsEditor';
import { useRestartView } from './useRestartView';
import { defaultNavigation, isPageRoute, type PageRoute } from '../shared/navigation';
import { managementRoute, managementViews, type ManagementView } from '../shared/system-management';
import { spaceManagementRouteSection, validSpaceManagementSection } from '../shared/space-management';
import { startPageState } from '../shared/start-page';
import { useAppletSidebar } from './useAppletSidebar';
import { ribbonDisplayWidth } from '../shared/ribbon';

declare global {
  interface Window {
    dock: DockApi;
  }
}
type Page = PageRoute;
const DeferredSettingsPage = createDeferredPage(() =>
  import('./settings/SettingsPage').then((module) => module.SettingsPage),
);
const DeferredSystemManagementPage = createDeferredPage(() =>
  import('./system-management/SystemManagementPage').then((module) => module.SystemManagementPage),
);
function App() {
  const { t } = useHostTranslation();
  const blockedHostKeys = useRef(new Set<string>());
  const appletSidebar = useAppletSidebar();
  useEffect(() => window.dock.onSettingsSidebarWidth(appletSidebar.resize), []);
  const [snapshot, setSnapshot] = useState<HostSnapshot>();
  // Hover changes only the ribbon surface; the page keeps its compact reservation.
  const ribbonLayoutMode = snapshot?.settings.value.host.ribbonExpandOnHover
    ? 'compact'
    : snapshot?.ribbonDisplayMode;
  const ribbonExpandedWidth = snapshot?.settings.value.host.ribbonExpandedWidth;
  const [settingsIndex, setSettingsIndex] = useState<SettingsIndexModel>();
  const [overlayState, setOverlayState] = useState<HostSnapshot['overlay']>();
  useEffect(() => window.dock.onOverlayState(setOverlayState), []);
  const mainRef = useRef<HTMLElement>(null);
  const zoom = snapshot?.settings.value.host.zoomFactor;
  useLayoutEffect(() => {
    const page = mainRef.current;
    const report = viewportReporter((bounds) => window.dock.overlayViewport(bounds), (e) => setError(String(e)));
    const update = () => {
      const rect = page?.getBoundingClientRect();
      report(
        rect && rect.height > 0
          ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
          : null,
      );
    };
    update();
    const observer = new ResizeObserver(update);
    if (page) observer.observe(page);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [ribbonLayoutMode, zoom, snapshot?.windowVisible]);
  const dialogNavigation = useRef(snapshot?.navigation.request);
  useLayoutEffect(() => {
    const changed = dialogNavigation.current !== snapshot?.navigation.request;
    dialogNavigation.current = snapshot?.navigation.request;
    if (changed)
      document.dispatchEvent(new CustomEvent('appdock:dialog-dismiss', { detail: snapshot?.navigation.request }));
  }, [snapshot?.navigation.request]);
  const [pagePlacementRevision, setPagePlacementRevision] = useState(0);
  // Capture this before useRestartView replaces a retired/invalid saved route.
  const [restoredRoute] = useState(() => {
    if (new URLSearchParams(location.search).get('restoreView') !== '1') return undefined;
    try {
      const route: unknown = JSON.parse(localStorage.getItem('appdock.restart-view.page') ?? 'null');
      if (route === 'settings' && JSON.parse(localStorage.getItem('appdock.restart-view.category') ?? 'null') === 'applets') return 'applet-management';
      if (route === 'space') {
        const section = localStorage.getItem('appdock.restart-view.spaceManagement');
        if (validSpaceManagementSection(section)) return `space-${section}` as const;
      }
      return isPageRoute(route) ? route : undefined;
    } catch {
      return undefined;
    }
  });
  const [page, setLocalPage] = useRestartView<Page>('page', defaultNavigation.route, isPageRoute);
  useEffect(() => {
    if (!snapshot?.uiReady || page !== 'settings') return;
    let live = true;
    void window.dock.settingsPage
      .index()
      .then((index) => {
        if (live) setSettingsIndex(index);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [snapshot?.uiReady, page, snapshot?.settings.value.host.language]);
  const [restartView, setRestartView] = useRestartView<ManagementView>(
    'managementView',
    'jobs',
    managementViews,
  );
  const setPage = (next: Page) => {
    setPendingPage(null);
    void window.dock.navigate(next).catch((e) => setError(String(e)));
  };
  const openDefaultPage = () => {
    setPendingPage(null);
    void window.dock.navigate(null).catch((e) => setError(String(e)));
  };
  const ribbonSlot = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      window.dock.onRibbonFocusHost((edge) => {
        const selector =
          edge === 'before'
            ? '.shell-bar-slot[data-region="titlebar"] button'
            : '.sidebar button, main button, main input, main select, main summary';
        const elements = [...document.querySelectorAll<HTMLElement>(selector)].filter(
          (e) => e.getClientRects().length && !e.matches(':disabled'),
        );
        const target = edge === 'before' ? elements.at(-1) : elements[0];
        if (target) target.focus();
        else {
          const main = document.querySelector('main');
          if (main) {
            main.tabIndex = -1;
            main.focus();
          }
        }
      }),
    [],
  );
  const navigationSeen = useRef(-1);
  useLayoutEffect(() => {
    const nav = snapshot?.navigation;
    if (!nav || nav.request === navigationSeen.current) return;
    navigationSeen.current = nav.request;
    if (nav.request === 0) {
      if (new URLSearchParams(location.search).get('restoreView') !== '1') {
        setLocalPage(nav.route as Page);
        if (nav.route.startsWith('page:')) setPendingPage(nav.route);
      } else {
        const restoreManagement = restoredRoute === 'applet-management' || spaceManagementRouteSection(restoredRoute);
        const destination = restoreManagement && restoredRoute
          ? restoredRoute : page === 'system-management' ? managementRoute(restartView) : page;
        if (destination !== nav.route)
          void window.dock.navigate(destination, true).catch((error) => setError(String(error)));
      }
      return;
    }
    setLocalPage(nav.route as Page);
    try {
      if (nav.spaceManagement) localStorage.setItem('appdock.restart-view.spaceManagement', nav.spaceManagement.section);
      else localStorage.removeItem('appdock.restart-view.spaceManagement');
    } catch {}
    if (nav.managementView) setRestartView(nav.managementView);
    if (nav.route !== pendingPage) setPendingPage(null);
  }, [snapshot?.navigation]);
  const [pendingPage, setPendingPage] = useState<string | null>(
    page.startsWith('page:') ? page : null,
  );
  const restoringPage = pendingPage === page;
  const openingRestoredPage = useRef(false);
  const [error, setError] = useState('');
  const hostUiRendered = React.useCallback(() => {
    void window.dock.hostUiRendered().catch((e) => setError(String(e)));
  }, []);
  useEffect(() => {
    if (snapshot?.uiReady && (page.startsWith('page:') || page === 'extensions')) hostUiRendered();
  }, [snapshot?.uiReady, page, hostUiRendered]);
  const appletPageRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const report = viewportReporter((bounds) => window.dock.ribbonViewport(bounds), (e) => setError(String(e)));
    const update = () => {
      const r = ribbonSlot.current?.getBoundingClientRect();
      report(
        r
          ? {
              x: Math.round(r.x),
              y: Math.round(r.y),
              width: Math.round(r.width),
              height: Math.round(r.height),
            }
          : null,
      );
    };
    update();
    const observer = new ResizeObserver(update);
    if (ribbonSlot.current) observer.observe(ribbonSlot.current);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
    // Native Applet views can cover this renderer; mode changes must not wait for an observer frame.
  }, [!!snapshot, snapshot?.ribbonDisplayMode, zoom, snapshot?.windowVisible]);
  const settingsPageReady = snapshot?.uiReady === true && snapshot.navigation.route === page;
  const editor = useSettingsEditor(snapshot?.settings);
  const settingsViewRestored = useRef(false);
  useEffect(() => {
    if (!snapshot?.uiReady || !editor.sessionId) return;
    const key = 'appdock.restart-view.category';
    if (!settingsViewRestored.current) {
      settingsViewRestored.current = true;
      if (restoredRoute) {
        try {
          const saved: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
          if (typeof saved === 'string' && saved.length < 200 && saved !== 'applets') {
            const category = saved === 'codex' || saved === 'antigravity' ? 'ai-tools' : saved;
            const owner = corePluginForSettingsPage(category);
            const available = !owner || snapshot.corePlugins.some(
              (plugin) => plugin.id === owner && plugin.savedEnabled && plugin.status !== 'unsupported',
            );
            if (available && category === 'ai-tools' && restoredRoute === 'settings') {
              const tab = saved === category ? localStorage.getItem('appdock.restart-view.aiTool') : saved;
              const command = tab === 'antigravity' ? 'appdock.settings.antigravity.open' : 'appdock.settings.codex.open';
              void window.dock.executeCommand(command).catch((reason) => setError(String(reason)));
              return;
            }
            if (available && category !== editor.pageId) {
              editor.selectPage(category);
              return;
            }
          }
        } catch {}
      }
    }
    try {
      localStorage.setItem(key, JSON.stringify(editor.pageId));
    } catch {}
  }, [snapshot?.uiReady, editor.sessionId, editor.pageId]);
  useEffect(
    () =>
      window.dock.onFlushSettingsInputs((id) => {
        void Promise.all([editor.flush(), flushSettingsPageInputs()])
          .then(() => window.dock.settingsInputsFlushed(id))
          .catch((e) => setError(String(e)));
      }),
    [editor.flush],
  );
  const snapshotRevision = useRef<number | undefined>(undefined);
  const load = async () => {
    try {
      const next = await window.dock.snapshot(snapshotRevision.current);
      if (
        next &&
        (snapshotRevision.current === undefined || next.revision > snapshotRevision.current)
      ) {
        snapshotRevision.current = next.revision;
        setSnapshot(next);
      }
    } catch (e) {
      setError(String(e));
    }
  };
  useEffect(() => {
    void load();
    return window.dock.onChanged(() => void load());
  }, []);
  useEffect(() => {
    return window.dock.onHostCommand((id) => {
      void execute(id);
    });
  }, []);
  useEffect(
    () =>
      window.dock.onAppletPage(() => {
        // Main already owns navigation. Re-selecting the route can cancel its pending
        // input drain; the same route still needs fresh bounds after a Window move.
        setPagePlacementRevision((revision) => revision + 1);
      }),
    [],
  );
  useEffect(() => {
    if (!restoringPage || !snapshot?.startupReady || openingRestoredPage.current) return;
    if (!page.startsWith('page:')) {
      setPendingPage(null);
      return;
    }
    const [, id, pageId] = page.split(':');
    const state = startPageState(page, snapshot.settings.value, snapshot.extensions);
    if (state === 'fallback') {
      openDefaultPage();
      return;
    }
    if (state === 'wait') return;
    openingRestoredPage.current = true;
    void window.dock
      .openAppletPage(id, pageId, snapshot.navigation.request)
      .catch((error) => {
        setError(String(error));
      })
      .finally(() => setPendingPage((current) => (current === page ? null : current)));
  }, [snapshot, page, restoringPage]);
  useLayoutEffect(() => {
    if (restoringPage) return;
    const key = page.startsWith('page:') ? page : null;
    const report = viewportReporter((bounds) => window.dock.pageViewport(key, bounds), (e) => setError(String(e)));
    const update = () => {
      const rect = appletPageRef.current?.getBoundingClientRect();
      report(
        key && rect
          ? {
              x: Math.round(rect.x),
              y: Math.round(rect.y),
              width: Math.max(1, Math.round(rect.width)),
              height: Math.max(1, Math.round(rect.height)),
            }
          : null,
      );
    };
    update();
    const observer = new ResizeObserver(update);
    if (appletPageRef.current) observer.observe(appletPageRef.current);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [
    page,
    error,
    !!snapshot,
    restoringPage,
    pagePlacementRevision,
    zoom,
    snapshot?.windowVisible,
    snapshot?.navigation.request,
    ribbonLayoutMode,
  ]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const code = e.code || e.key;
      if (e.type === 'keyup' || e.repeat) {
        if (blockedHostKeys.current.has(code)) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        if (e.type === 'keyup') blockedHostKeys.current.delete(code);
        return;
      }
      blockedHostKeys.current.delete(code);
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        (e.target instanceof Element && e.target.closest('[data-shortcut-recorder]'))
      )
        return;
      const shortcut = shortcutKeysFromEvent(e);
      if (!shortcut.length || shortcut.some((key) => window.dock.ownsGlobalShortcut(key))) return;
      if (
        !e.ctrlKey &&
        !e.altKey &&
        e.target instanceof Element &&
        e.target.closest('input, textarea, select, [contenteditable="true"]')
      )
        return;
      if (window.dock.acceptLocalShortcut(shortcut, code)) {
        blockedHostKeys.current.add(code);
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    document.addEventListener('keydown', handler, true);
    document.addEventListener('keyup', handler, true);
    return () => {
      document.removeEventListener('keydown', handler, true);
      document.removeEventListener('keyup', handler, true);
    };
  }, []);
  useEffect(
    () => window.dock.onLocalShortcutFailed(() => setError(hostText('workspace.shortcutPartial'))),
    [],
  );
  useEffect(() => {
    document.documentElement.dataset.theme = snapshot?.dark ? 'dark' : 'light';
  }, [snapshot?.dark]);
  async function action(work: () => Promise<unknown>) {
    setError('');
    try {
      await work();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  async function execute(id: string) {
    if (id === 'appdock.settings.open') {
      setPage('settings');
      return;
    }
    await action(() => window.dock.executeCommand(id));
  }
  return (
    <div
      className="shell"
      data-palette-open={
        (overlayState ?? snapshot?.overlay)?.kind === 'command-palette' || undefined
      }
      data-route={page}
      style={
        {
          '--applet-sidebar-width': `${appletSidebar.width}px`,
          '--ribbon-width': `min(${ribbonDisplayWidth(ribbonLayoutMode, ribbonExpandedWidth)}px, 100vw)`,
          '--ribbon-display-width': `min(${ribbonDisplayWidth(snapshot?.ribbonDisplayMode, ribbonExpandedWidth)}px, 100vw)`,
          '--statusbar-height':
            snapshot?.settings.value.host.showStatusBar === false ? '0px' : '28px',
        } as React.CSSProperties
      }
    >
      <WindowBarSlot region="titlebar" />
      <OperationFeedbackHost navigation={snapshot?.navigation.request} />
      <div className="shell-ribbon-slot" ref={ribbonSlot}>
        <Ribbon embedded />
      </div>
      <main
        ref={mainRef}
        className={
          page === 'settings' || page === 'system-management' || page === 'space'
            ? 'host-page-main'
            : page.startsWith('page:')
              ? 'applet-page-main'
              : undefined
        }
      >
        {error && (
          <div className="error-banner" role="alert">
            {error}
            <button aria-label={t('workspace.closeError')} onClick={() => setError('')}>
              <Icon name="close" size={14} />
            </button>
          </div>
        )}
        {!snapshot ? (
          <div className="loading">{t('workspace.connecting')}</div>
        ) : (
          <KeyRecordingProviderId.Provider value={snapshot.keyRecordingProvider}>
            <div className="page-content">
              {page.startsWith('page:') && (
                <div className="applet-page-body">
                  {restoringPage && (
                    <div className="loading">{hostText('renderer.startup.restoringApplet')}</div>
                  )}
                  {snapshot.extensions
                    .filter((a) => !!snapshot.webPages[a.id] && `page:${a.id}:main` === page)
                    .map((a) => (
                      <div className="web-page-toolbar" {...buttonGroupProps()} key={a.id}>
                        <strong>{a.name}</strong>
                        <button
                          disabled={!snapshot.webPages[a.id]?.canGoBack}
                          onClick={() => void action(() => window.dock.webNavigate(a.id, 'back'))}
                        >
                          {t('navigation.back')}
                        </button>
                        <button
                          disabled={!snapshot.webPages[a.id]?.canGoForward}
                          onClick={() => void action(() => window.dock.webNavigate(a.id, 'forward'))}
                        >
                          {t('navigation.forward')}
                        </button>
                        <button
                          onClick={() => void action(() => window.dock.webNavigate(a.id, 'reload'))}
                        >
                          {t('services.pageCollections.reload')}
                        </button>
                        <button
                          onClick={() => void action(() => window.dock.webNavigate(a.id, 'home'))}
                        >
                          {t('services.pageCollections.home')}
                        </button>
                        <span>
                          {snapshot.webPages[a.id]?.loading
                            ? t('workspace.loading')
                            : snapshot.webPages[a.id]?.error || snapshot.webPages[a.id]?.origin}
                        </span>
                      </div>
                    ))}
                  <div
                    className="applet-page-viewport"
                    ref={appletPageRef}
                    aria-label={t('workspace.appletPage')}
                  />
                </div>
              )}
              <div className="settings-page" hidden={page !== 'settings'}>
                {page === 'settings' && (
                  <DeferredSettingsPage onFailure={hostUiRendered}>
                    {(SettingsPage) => (
                      <SettingsPage
                        ready={settingsPageReady}
                        index={settingsIndex}
                        sidebarWidth={appletSidebar.width}
                        onReady={hostUiRendered}
                      />
                    )}
                  </DeferredSettingsPage>
                )}
              </div>
              {page === 'system-management' && (
                <DeferredSystemManagementPage onFailure={hostUiRendered}>
                  {(Page) => (
                    <Page
                      view={snapshot.navigation.managementView ?? 'jobs'}
                      settingsReady={settingsPageReady}
                      navigationRequest={snapshot.navigation.request}
                      onReady={hostUiRendered}
                    />
                  )}
                </DeferredSystemManagementPage>
              )}
              {page === 'space' && snapshot.corePlugins.some(({ id, status }) => id === 'space' && status === 'active') && (
                <SpacePageSlot
                  navigationRequest={snapshot.navigation.request}
                  onReady={hostUiRendered}
                />
              )}
            </div>
          </KeyRecordingProviderId.Provider>
        )}
      </main>
      {snapshot?.settings.value.host.showStatusBar !== false && (
        <WindowBarSlot region="statusbar" />
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(
  <HostTranslationProvider>
    <SettingsControlsProvider api={window.dock}>
      <App />
    </SettingsControlsProvider>
  </HostTranslationProvider>,
);
