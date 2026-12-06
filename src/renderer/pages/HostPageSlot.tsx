import { createDeferredPage } from './DeferredPage';
import { createHostPageRecovery, type HostPageRecoveryOptions } from './host-page-recovery';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { HostPageModel, HostPageRequest, LogScope } from '../../shared/host-pages';

const DeferredLogPage = createDeferredPage(() =>
  import('../system-management/LogsView').then((module) => module.LogsView),
);
const DeferredCatalogPage = createDeferredPage(() =>
  import('../system-management/CommandSetsView').then((module) => module.CommandSetsView),
);
const DeferredCorePluginsPage = createDeferredPage(() =>
  import('../system-management/CorePluginsView').then((module) => module.CorePluginsView),
);
const DeferredJobPage = createDeferredPage(() =>
  import('../system-management/JobsView').then((module) => module.JobsView),
);
const DeferredNotificationPage = createDeferredPage(() =>
  import('../system-management/NotificationsView').then((module) => module.NotificationsView),
);
function RenderedPage({ children, onReady }: { children: ReactNode; onReady?(): void }) {
  useLayoutEffect(() => onReady?.(), [onReady]);
  return children;
}

/** Pages share the host DOM, keyboard routing, theme and native dialog stack. */
export function HostPageSlot({
  kind,
  scope = { type: 'all' },
  source = '',
  navigationRequest,
  headerActions,
  onReady,
  applyDelta,
  renderPage,
  children,
}: {
  kind: HostPageRequest['kind'];
  scope?: LogScope;
  source?: string;
  navigationRequest: number;
  headerActions?: HTMLDivElement | null;
  onReady?(): void;
  applyDelta?: HostPageRecoveryOptions['applyDelta'];
  renderPage?(
    model: HostPageModel | undefined,
    afterRender: (page: ReactNode) => ReactNode,
  ): ReactNode;
  children?(model: HostPageModel | undefined, onError: (message: string) => void): ReactNode;
}) {
  const [pageId] = useState(() => crypto.randomUUID());
  const [model, setModel] = useState<HostPageModel>();
  const [error, setError] = useState('');
  const current = useRef<HostPageModel | undefined>(undefined);
  const request: HostPageRequest =
    kind === 'space'
      ? { id: pageId, kind, route: 'space' }
      : kind === 'logs'
        ? {
            id: pageId,
            kind,
            route: scope.type === 'all' ? 'system-management' : 'extensions',
            scope,
            source,
          }
        : { id: pageId, kind, route: 'system-management' };
  const signature = JSON.stringify(request);
  const accept = (next: HostPageModel | null) => {
    if (!next || next.id !== pageId) return;
    if (current.current && next.revision < current.current.revision) return;
    current.current = next;
    setModel(next);
  };
  useEffect(() => {
    const recovery = createHostPageRecovery({
      pageId,
      getCurrent: () => current.current,
      accept,
      applyDelta,
      fetchFull: (id) => window.dock.pages.get(id),
      onError: setError,
    });
    const off = window.dock.pages.onChanged((update) => recovery.handleUpdate(update));
    return () => {
      recovery.dispose();
      off();
      void window.dock.pages.close(pageId).catch(() => {});
    };
  }, [pageId, applyDelta]);
  useEffect(() => {
    let live = true;
    void window.dock.pages
      .open(JSON.parse(signature) as HostPageRequest)
      .then((next) => {
        if (live) {
          accept(next);
          setError('');
        }
      })
      .catch((e) => {
        if (live) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      live = false;
    };
  }, [signature, navigationRequest]);
  const afterRender = (page: ReactNode) => (
    <RenderedPage key={model?.id} onReady={onReady}>
      {page}
    </RenderedPage>
  );
  return (
    <div className="host-page-slot" data-page={kind}>
      {children?.(model, setError)}
      {error && (
        <RenderedPage onReady={!model ? onReady : undefined}>
          <p role="alert">{error}</p>
        </RenderedPage>
      )}
      {model?.kind === 'logs' && (
        <DeferredLogPage key={kind} onFailure={onReady}>
          {(LogsView) => afterRender(<LogsView initialModel={model} />)}
        </DeferredLogPage>
      )}
      {model?.kind === 'command-sets' && (
        <DeferredCatalogPage key={kind} onFailure={onReady}>
          {(Page) => afterRender(<Page model={model} headerActions={headerActions} />)}
        </DeferredCatalogPage>
      )}
      {model?.kind === 'core-plugins' && (
        <DeferredCorePluginsPage key={kind} onFailure={onReady}>
          {(Page) => afterRender(<Page model={model} headerActions={headerActions} />)}
        </DeferredCorePluginsPage>
      )}
      {model?.kind === 'jobs' && (
        <DeferredJobPage key={kind} onFailure={onReady}>
          {(JobsView) =>
            afterRender(
              <JobsView key={navigationRequest} model={model} headerActions={headerActions} />,
            )
          }
        </DeferredJobPage>
      )}
      {model?.kind === 'notifications' && (
        <DeferredNotificationPage key={kind} onFailure={onReady}>
          {(NotificationsView) => afterRender(<NotificationsView initialModel={model} />)}
        </DeferredNotificationPage>
      )}
      {renderPage?.(model, afterRender)}
    </div>
  );
}
