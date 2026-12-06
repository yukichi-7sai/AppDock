import { applySpacePageDelta } from '../../shared/space-page-update';
import { createDeferredPage } from '../pages/DeferredPage';
import { HostPageSlot } from '../pages/HostPageSlot';

const DeferredSpacePage = createDeferredPage(() =>
  import('../pages/SpacePage').then((module) => module.SpacePage),
);

export function SpacePageSlot({
  navigationRequest,
  onReady,
}: {
  navigationRequest: number;
  onReady(): void;
}) {
  return (
    <HostPageSlot
      kind="space"
      navigationRequest={navigationRequest}
      onReady={onReady}
      applyDelta={applySpacePageDelta}
      renderPage={(model, afterRender) =>
        model?.kind === 'space' && (
          <DeferredSpacePage onFailure={onReady}>
            {(SpacePage) => afterRender(<SpacePage model={model} />)}
          </DeferredSpacePage>
        )
      }
    />
  );
}
