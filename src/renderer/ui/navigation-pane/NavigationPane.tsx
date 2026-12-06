import {
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type KeyboardEvent,
  type ToggleEvent,
  type ComponentPropsWithRef,
} from 'react';
import './navigation-pane.css';

export function useNavigationPane(
  root: RefObject<HTMLElement | null>,
  sidebar: RefObject<HTMLElement | null>,
  button: RefObject<HTMLButtonElement | null>,
  onResize?: () => void,
) {
  const [narrow, setNarrow] = useState(false),
    [drawer, setDrawer] = useState(false);
  const resize = useRef(onResize);
  resize.current = onResize;
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => {
      setNarrow(root.current!.clientWidth < 680);
      resize.current?.();
    });
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const pane = sidebar.current;
    if (!pane) return;
    if (narrow && drawer) {
      pane.showPopover();
      const bounds = root.current!.getBoundingClientRect();
      pane.style.left = bounds.left + 'px';
      pane.style.top = bounds.top + 'px';
      pane.style.height = bounds.height + 'px';
      pane.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    } else {
      if (pane.matches(':popover-open')) pane.hidePopover();
      if (!narrow) {
        pane.style.left = '';
        pane.style.top = '';
        pane.style.height = '';
      }
    }
  }, [narrow, drawer]);
  const close = () => {
    setDrawer(false);
    if (narrow) button.current?.focus({ preventScroll: true });
  };
  return {
    narrow,
    drawer,
    setDrawer,
    close,
    sidebarProps: {
      popover: narrow ? ('auto' as const) : undefined,
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        if (
          narrow &&
          e.key === 'Escape' &&
          !e.nativeEvent.isComposing &&
          e.nativeEvent.keyCode !== 229
        ) {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      },
      onToggle: (e: ToggleEvent<HTMLElement>) => {
        if (e.newState === 'closed') setDrawer(false);
      },
    },
  };
}

export function NavigationSplitter<T extends { sidebarWidth: number }>({
  layout,
  label,
  className = '',
  sidebar,
  narrow,
  dragging,
  onChange,
  onCommit,
}: {
  layout: RefObject<T>;
  label: string;
  className?: string;
  sidebar: RefObject<HTMLElement | null>;
  narrow: boolean;
  dragging: RefObject<boolean>;
  onChange(value: T): void;
  onCommit(value: T): void;
}) {
  const splitter = useRef<HTMLDivElement>(null);
  const [maximum, setMaximum] = useState(160);
  useLayoutEffect(() => {
    const container = sidebar.current!.parentElement!;
    const measure = () => {
      const reserve = parseFloat(
        getComputedStyle(container).getPropertyValue('--navigation-content-min-width'),
      );
      setMaximum(
        Math.max(160, Math.floor(container.clientWidth - splitter.current!.offsetWidth - reserve)),
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(splitter.current!);
    measure();
    return () => observer.disconnect();
  }, []);
  const displayedWidth = Math.min(maximum, layout.current.sidebarWidth);
  const cancel = (element: HTMLElement) => {
    dragging.current = false;
    onChange({ ...layout.current, sidebarWidth: Number(element.dataset.original) || 220 });
  };
  return (
    <div
      ref={splitter}
      className={`navigation-splitter ${className}`}
      role="separator"
      tabIndex={narrow ? -1 : 0}
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={160}
      aria-valuemax={maximum}
      aria-valuenow={displayedWidth}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.focus();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragging.current = true;
        e.currentTarget.dataset.original = String(layout.current.sidebarWidth);
      }}
      onPointerMove={(e) => {
        if (!dragging.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        onChange({
          ...layout.current,
          sidebarWidth: Math.max(
            160,
            Math.min(
              maximum,
              Math.round(e.clientX - sidebar.current!.getBoundingClientRect().left),
            ),
          ),
        });
      }}
      onPointerUp={(e) => {
        if (!dragging.current) return;
        dragging.current = false;
        e.currentTarget.releasePointerCapture(e.pointerId);
        onCommit(layout.current);
      }}
      onPointerCancel={(e) => cancel(e.currentTarget)}
      onLostPointerCapture={(e) => {
        if (dragging.current) cancel(e.currentTarget);
      }}
      onKeyDown={(e) => {
        if (
          e.nativeEvent.isComposing ||
          e.nativeEvent.keyCode === 229 ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey
        )
          return;
        const values: Record<string, number> = {
          ArrowLeft: displayedWidth - 8,
          ArrowRight: displayedWidth + 8,
          Home: 160,
          End: maximum,
        };
        if (values[e.key] !== undefined) {
          e.preventDefault();
          onCommit({
            ...layout.current,
            sidebarWidth: Math.max(160, Math.min(maximum, values[e.key])),
          });
        }
      }}
    />
  );
}

export function NavigationLayout({ className = '', ...props }: ComponentPropsWithRef<'div'>) {
  return <div {...props} className={`navigation-layout ${className}`} />;
}
export function NavigationPane({ className = '', ...props }: ComponentPropsWithRef<'aside'>) {
  return <aside {...props} className={`navigation-sidebar ${className}`} />;
}
