import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type {
  SettingsIndexModel,
  SettingsPageModel,
  SettingsPageOperation,
  SettingsPageRequest,
} from '../../shared/settings-page';
import { SettingsViewClient } from './runtime';
import { HostTranslationProvider } from '../HostTranslation';
import { registerSettingsInputs } from '../settings-input-flush';
import { isManagementSettingsContext } from '../../shared/settings-page';
import { SettingsControlsProvider } from '../settings-ui/api';
import { CommandReferencesProvider } from '../settings-ui/CommandLink';
import { PageReferencesProvider } from '../settings-ui/PageLink';
import { CommandSelectionPins } from '../settings-ui/CommandSelectionDialog';
import { SettingsHintsContext } from '../settings-ui/SettingsHints';
import { SettingsMcpAccessProvider } from '../settings-ui/SettingsMcpAccess';
import '../settings-ui/controls.css';
import './settings.css';

export function useSettingsConnection(
  ready: boolean,
  context: SettingsPageRequest['context'],
  pageId?: string,
  sidebarWidth = 280,
  onReady?: () => void,
) {
  const [model, setModel] = useState<SettingsPageModel>();
  const [error, setError] = useState('');
  const client = useRef<SettingsViewClient | null>(null);
  const pendingNavigation = useRef<SettingsPageOperation[]>([]);
  const [pendingPage, setPendingPage] = useState<string>();
  const [controls, setControls] = useState<ReturnType<SettingsViewClient['controls']>>();
  const loaded = !!(ready && model && client.current && controls);
  const [showLoading, setShowLoading] = useState(false);
  useEffect(() => {
    setShowLoading(false);
    if (loaded) return;
    const timer = setTimeout(() => setShowLoading(true), 1000);
    return () => clearTimeout(timer);
  }, [loaded]);
  const rendered = loaded || (isManagementSettingsContext(context) && ready && !!error);
  useLayoutEffect(() => {
    if (rendered) onReady?.();
  }, [rendered, model?.id, onReady]);
  useEffect(() => {
    // Restored local navigation can render before startup and main-side routing are ready.
    if (!ready) return;
    setError('');
    let live = true;
    let connectionId: string | undefined;
    const transport = window.dock.settingsPage;
    const unsubscribe = transport.onChanged((connection) => {
      if (live && connection.connectionId === connectionId)
        client.current?.accept(connection.snapshot);
    });
    void transport
      .open({
        id: crypto.randomUUID(),
        kind: 'settings',
        route: isManagementSettingsContext(context)
          ? 'system-management'
          : context === 'full'
            ? 'settings'
            : 'extensions',
        context,
        pageId,
        sidebarWidth,
        hostWidth: window.innerWidth,
      })
      .then(async (connection) => {
        connectionId = connection.connectionId;
        if (!live) {
          void transport.close(connectionId);
          return;
        }
        const c = new SettingsViewClient(setModel, setError, transport, connectionId);
        client.current = c;
        c.accept(connection.snapshot);
        while (live && pendingNavigation.current.length) {
          await c.act(pendingNavigation.current.shift()!).catch(() => {});
        }
        if (!live) return;
        setPendingPage(undefined);
        setControls(c.controls());
        // Refresh after binding to cover changes arriving during open.
        void transport
          .get(connectionId)
          .then((m) => {
            if (live) c.accept(m);
          })
          .catch((e) => {
            if (live) setError(String(e));
          });
      })
      .catch((e) => {
        if (live) setError(String(e));
      });
    const flush = registerSettingsInputs(() => client.current?.flush() ?? Promise.resolve());
    const resize = () => {
      const c = client.current;
      if (c) void c.act({ kind: 'viewport', width: window.innerWidth }).catch(() => {});
    };
    window.addEventListener('resize', resize);
    return () => {
      live = false;
      pendingNavigation.current = [];
      setModel(undefined);
      setControls(undefined);
      setPendingPage(undefined);
      unsubscribe();
      flush();
      window.removeEventListener('resize', resize);
      if (connectionId) void transport.close(connectionId);
      client.current = null;
    };
  }, [ready, context, pageId]);
  return {
    client,
    model,
    setModel,
    error,
    setError,
    controls,
    loaded,
    showLoading,
    pendingNavigation,
    pendingPage,
    setPendingPage,
  };
}

export function SettingsConnectionProviders({
  model,
  controls,
  language,
  children,
}: {
  model?: SettingsPageModel;
  controls?: ReturnType<SettingsViewClient['controls']>;
  language?: SettingsIndexModel['language'];
  children: ReactNode;
}) {
  return (
    <HostTranslationProvider language={model?.content.language ?? language}>
      <SettingsControlsProvider api={controls ?? window.dock}>
        <CommandSelectionPins.Provider value={model?.content.auxiliary.commandPins}>
          <CommandReferencesProvider references={model?.content.auxiliary.commandReferences}>
            <PageReferencesProvider references={model?.content.auxiliary.pageReferences}>
              <SettingsMcpAccessProvider
                value={controls ? model?.content.auxiliary.mcpAccess : undefined}
              >
                <SettingsHintsContext.Provider value={model?.content.showHints ?? true}>
                  {children}
                </SettingsHintsContext.Provider>
              </SettingsMcpAccessProvider>
            </PageReferencesProvider>
          </CommandReferencesProvider>
        </CommandSelectionPins.Provider>
      </SettingsControlsProvider>
    </HostTranslationProvider>
  );
}
