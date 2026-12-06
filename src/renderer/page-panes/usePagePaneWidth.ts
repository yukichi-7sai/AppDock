import { useState } from 'react';
import type { PagePaneSlot } from './PagePaneLayout';

/** Keep the drag preview local and pass committed widths to the page. */
export function usePagePaneWidth(
  width: number,
  commitWidth: (width: number) => void,
): Pick<PagePaneSlot, 'width' | 'onWidth' | 'onResizing'> {
  const [preview, setPreview] = useState<number>();
  return {
    width: preview ?? width,
    onResizing(active) {
      if (!active) setPreview(undefined);
    },
    onWidth(next, commit) {
      if (!commit) setPreview(next);
      else if (next !== width) commitWidth(next);
    },
  };
}
