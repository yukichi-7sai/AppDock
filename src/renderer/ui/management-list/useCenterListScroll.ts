import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { VirtualAnchor } from '../../settings-ui/VirtualRows';

type CenterScroll = { signature: string; top: number; anchor?: { key: string; delta: number } };
export type CenterListPositions = Map<string, CenterScroll>;
const listScroll: CenterListPositions = new Map();

export function useCenterListScroll(
  view: string,
  viewport: RefObject<HTMLElement | null>,
  signature: string,
  keys: readonly string[],
  positions = listScroll,
  targetAnchor?: VirtualAnchor,
) {
  const latestKeys = useRef(keys);
  latestKeys.current = keys;
  const [initial] = useState(() =>
    positions.get(view)?.signature === signature ? positions.get(view) : undefined,
  );
  const initialAnchor = initial?.anchor ?? targetAnchor;
  const [atTop, setAtTop] = useState(!initial?.top);
  const mounting = useRef(true);
  useLayoutEffect(() => {
    const node = viewport.current;
    if (!node) return;
    const restore = mounting.current ? initial : undefined;
    const keepAnchor = mounting.current && !!initialAnchor;
    mounting.current = false;
    if (!keepAnchor) node.scrollTop = restore?.top ?? 0;
    const remember = () => {
      if (!node.clientHeight) return;
      setAtTop(node.scrollTop === 0);
      const bounds = node.getBoundingClientRect();
      const top = Math.max(
        bounds.top,
        node.querySelector('thead')?.getBoundingClientRect().bottom ?? bounds.top,
      );
      const row = [...node.querySelectorAll<HTMLElement>('[data-virtual-row]')].find((el) => {
        const rect = el.getBoundingClientRect();
        return rect.bottom > top && rect.top < bounds.bottom;
      });
      const key = row && latestKeys.current[Number(row.dataset.virtualRow)];
      positions.set(view, {
        signature,
        top: node.scrollTop,
        ...(row &&
          key &&
          node.scrollTop > 0 && {
            anchor: { key, delta: bounds.top - row.getBoundingClientRect().top },
          }),
      });
    };
    node.addEventListener('scroll', remember);
    return () => {
      remember();
      node.removeEventListener('scroll', remember);
    };
  }, [view, viewport, signature, initial, initialAnchor, positions]);
  return { initialAnchor, preserveScrollOffset: atTop };
}
