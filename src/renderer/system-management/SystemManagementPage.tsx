import './management-display.css';
import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ManagementView } from '../../shared/system-management';
import {
  CenterPageHeader,
  LogHeaderActions,
  LogHeaderFile,
  NotificationHeaderContext,
} from './CenterPageHeader';
import { HostPageSlot } from '../pages/HostPageSlot';
import { ManagementViewInteractive } from './ManagementViewInteractive';
import { ManagementDisplay, ManagementListActionsTarget } from '../ui/management-list/ManagementDisplay';

import { createDeferredPage } from '../pages/DeferredPage';
const AppletsPage = createDeferredPage(() =>
  import('./AppletsWorkspace').then((module) => module.AppletsWorkspace),
);
const AssignmentPage = createDeferredPage(() =>
  import('./AssignmentWorkspace').then((module) => module.AssignmentWorkspace),
);

export function SystemManagementPage({
  view,
  navigationRequest,
  onReady,
  settingsReady,
}: {
  view: ManagementView;
  navigationRequest: number;
  onReady?(): void;
  settingsReady: boolean;
}) {
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  const [titleContext, setTitleContext] = useState<HTMLDivElement | null>(null);
  const [listActions, setListActions] = useState<HTMLDivElement | null>(null);
  const [shown, setShown] = useState({ view, request: navigationRequest });
  const switching = shown.request !== navigationRequest;
  const rendered = useCallback(() => {
    setShown((previous) =>
      previous.request === navigationRequest ? previous : { view, request: navigationRequest },
    );
    onReady?.();
  }, [view, navigationRequest, onReady]);
  const target = { view, request: navigationRequest };
  function renderView(page: typeof target, preparing: boolean, ready?: () => void) {
    const header = preparing ? null : actions;
    const contextSlot = preparing ? null : titleContext;
    if (page.view === 'applet-management')
      return (
        <AppletsPage onFailure={ready}>
          {(Workspace) => (
            <Workspace ready={settingsReady} headerActions={header} onReady={ready} />
          )}
        </AppletsPage>
      );
    if (
      page.view === 'commands' ||
      page.view === 'gesture-assignments' ||
      page.view === 'custom-commands'
    ) {
      const context = page.view === 'commands' ? 'command-center' : page.view;
      return (
        <AssignmentPage onFailure={ready}>
          {(Workspace) => (
            <Workspace
              context={context}
              ready={settingsReady}
              headerActions={header}
              onReady={ready}
            />
          )}
        </AssignmentPage>
      );
    }
    return (
      <HostPageSlot
        kind={page.view}
        headerActions={header}
        navigationRequest={page.request}
        onReady={ready}
      >
        {(model, onError) => (
          <>
            {page.view === 'notifications' &&
              contextSlot &&
              createPortal(
                <NotificationHeaderContext
                  model={model?.kind === 'notifications' ? model : undefined}
                />,
                contextSlot,
              )}
            {page.view === 'logs' &&
              contextSlot &&
              createPortal(
                <LogHeaderFile model={model?.kind === 'logs' ? model : undefined} />,
                contextSlot,
              )}
            {page.view === 'logs' &&
              header &&
              createPortal(
                <LogHeaderActions
                  model={model?.kind === 'logs' ? model : undefined}
                  onError={onError}
                />,
                header,
              )}
          </>
        )}
      </HostPageSlot>
    );
  }
  return (
    <div className="navigation-page">
      <CenterPageHeader
        view={shown.view}
        managed
        titleAside={
          <div
            className="center-header-context"
            data-log={shown.view === 'logs' || undefined}
            ref={setTitleContext}
            inert={switching}
          />
        }
        actionsRef={setActions}
        actionsInert={switching}
      />
      <ManagementDisplay switching={switching} listActionsRef={setListActions}>
        <ManagementViewInteractive.Provider value={!switching}>
          <div className="management-view-stack">
            {(switching ? [shown, target] : [target]).map((page) => {
              const preparing = page.request !== shown.request;
              const ready = page.request === navigationRequest ? rendered : undefined;
              return (
                <div
                  key={page.request}
                  className="management-view"
                  data-preparing={preparing || undefined}
                  inert={switching}
                >
                  <ManagementListActionsTarget.Provider value={preparing ? null : listActions}>
                    {renderView(page, preparing, ready)}
                  </ManagementListActionsTarget.Provider>
                </div>
              );
            })}
          </div>
        </ManagementViewInteractive.Provider>
      </ManagementDisplay>
    </div>
  );
}
