import { useLayoutEffect, useRef, useState } from 'react';

/** A reveal never invokes the extension's open/close actions or changes the saved layout. */
export function useSpaceExtensionOverlay(
  floating: boolean,
  openRequest: string | undefined,
  dropActive: boolean,
  dropReveal: boolean,
) {
  const toolbar = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [revealed, setRevealed] = useState(false);
  const dragging = useRef(false);

  useLayoutEffect(() => {
    if (!floating) return;
    const bar = toolbar.current!;
    const panes = panel.current!;
    const inside = (target: EventTarget | null) =>
      target instanceof Node && (bar.contains(target) || panes.contains(target));
    const hovering = () => bar.matches(':hover') || panes.matches(':hover');
    const modal = () => document.querySelector('dialog:modal');
    let pressed = false;
    let editing = false;
    const hide = () => {
      if (pressed || dragging.current || modal()) return;
      // Opening a form focuses its input automatically. Only intentional typing, focus
      // navigation or a direct press in the field should hold it beyond pointer leave.
      const active = document.activeElement;
      if (inside(active) && (editing || active?.matches('button:focus-visible, [role="separator"]:focus-visible')))
        return;
      setRevealed(false);
    };
    const enter = () => setRevealed(true);
    const leave = (event: PointerEvent) => {
      if (!inside(event.relatedTarget)) hide();
    };
    const down = (event: PointerEvent) => {
      if (modal()) return;
      pressed = inside(event.target);
      editing = pressed && event.target instanceof Element &&
        !!event.target.closest('textarea, input, select, [contenteditable="true"]');
      if (!pressed && !dragging.current && !hovering()) setRevealed(false);
    };
    const up = (event: PointerEvent) => {
      if (!pressed) return;
      pressed = false;
      // A splitter can still own pointer capture outside the overlay.
      if (!inside(document.elementFromPoint(event.clientX, event.clientY))) hide();
    };
    const edit = () => { editing = true; };
    const focus = (event: FocusEvent) => {
      if (inside(event.target)) enter();
      else if (!hovering() && !pressed && !dragging.current && !modal()) {
        editing = false;
        setRevealed(false);
      }
    };
    setRevealed(hovering() || inside(document.activeElement));
    const controller = new AbortController();
    const { signal } = controller;
    const capture = { capture: true, signal };
    for (const node of [bar, panes]) {
      node.addEventListener('pointerenter', enter, { signal });
      node.addEventListener('pointerleave', leave, { signal });
      node.addEventListener('keydown', edit, capture);
      node.addEventListener('input', edit, capture);
      node.addEventListener('compositionstart', edit, capture);
    }
    document.addEventListener('pointerdown', down, capture);
    document.addEventListener('pointerup', up, capture);
    document.addEventListener('pointercancel', up, capture);
    document.addEventListener('focusin', focus, { signal });
    return () => controller.abort();
  }, [floating]);

  useLayoutEffect(() => {
    if (openRequest) setRevealed(true);
  }, [openRequest]);
  useLayoutEffect(() => {
    if (dragging.current && !dropActive && floating)
      setRevealed(!!toolbar.current?.matches(':hover') || !!panel.current?.matches(':hover'));
    dragging.current = dropActive;
  }, [dropActive, floating]);

  return { toolbar, panel, hidden: floating && !revealed && !dropReveal };
}
