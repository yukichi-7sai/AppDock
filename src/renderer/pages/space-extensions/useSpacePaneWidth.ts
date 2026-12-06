import { useLayoutEffect, useState } from 'react';
import type { PagePaneSlot } from '../../page-panes/PagePaneLayout';
import type { SpaceRightPane } from './types';

export function useSpacePaneWidth(
  revision: number,
  scope: string | undefined,
  slot: SpaceRightPane | undefined,
) {
  const [preview, setPreview] = useState<{ scope: string; width: number }>();
  const [pending, setPending] = useState<{ scope: string; width: number; viewRevision?: number }>();

  useLayoutEffect(() => {
    setPreview((current) => (current?.scope === scope ? current : undefined));
  }, [scope]);

  useLayoutEffect(() => {
    // A successful save and the corresponding renderer model can arrive in either order.
    if (
      pending &&
      (pending.scope !== scope ||
        (pending.viewRevision !== undefined && revision >= pending.viewRevision))
    )
      setPending(undefined);
  }, [scope, pending, revision]);

  if (!slot || !scope) return;
  const { saveWidth, ...pane } = slot;
  const resized: PagePaneSlot = {
    ...pane,
    resizeScope: scope,
    width:
      (preview?.scope === scope ? preview.width : undefined) ??
      (pending?.scope === scope ? pending.width : pane.width),
    onResizing(active) {
      if (!active) setPreview(undefined);
      pane.onResizing?.(active);
    },
    onWidth(width, commit) {
      if (!commit) {
        setPreview({ scope, width });
        return;
      }
      const request = { scope, width };
      setPending(request);
      void saveWidth(width).then(({ ok, viewRevision }) => {
        setPending((current) => {
          if (current !== request) return current;
          return ok && viewRevision !== undefined ? { ...request, viewRevision } : undefined;
        });
      });
    },
  };
  return resized;
}
