import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../../shared/ui-icons';
import { buttonGroupProps } from '../item-navigation/ButtonGroupNavigation';
import {
  navigationBackgroundClick,
  navigationBackgroundPointerDown,
} from '../item-navigation/background';
import './split-scroll.css';
import { SectionScroll, type SectionScrollProps } from './SectionScroll';
import { CollapseButton } from './CollapseButton';
import { ColumnSplitButton } from './ColumnSplitButton';
import type { ComponentProps } from 'react';

export interface SplitScrollPane {
  label: string;
  actions?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Supply the active scroll owner to a virtualized body when the split mode changes. */
  onScrollViewport?(viewport: HTMLDivElement | null): void;
}

export interface SplitScrollColumn {
  open: boolean;
  outlet: HTMLElement | null;
  splitLabel: string;
  joinLabel: string;
  onToggle(): void;
}

/** Current scroll owners, including the toolbar-only fallback in very short containers. */
export function splitScrollTargets(container: HTMLElement | null): HTMLElement[] {
  return container
    ? [...container.querySelectorAll<HTMLElement>('[data-split-scroll-viewport="true"]')]
    : [];
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const interactive = 'button,input,select,textarea,a,[contenteditable="true"]';

/** Stable pane contents with one shared viewport or two independently scrolling bodies. */
export function SplitScrollContainer(
  props: ComponentProps<typeof PairedSplitScroll> | SectionScrollProps,
) {
  return 'sections' in props ? <SectionScroll {...props} /> : <PairedSplitScroll {...props} />;
}

export function PairedSplitScroll({
  mode,
  ratio,
  onRatioChange,
  onModeChange,
  modeLabels,
  first,
  second,
  secondCollapse,
  resizeLabel,
  resizeHint,
  disabled = false,
  showFirstToolbar = true,
  toolbarClassName = '',
  paneClassName = '',
  secondColumn,
}: {
  mode: 'unified' | 'split';
  ratio: number;
  onRatioChange(value: number): void;
  onModeChange?(value: 'unified' | 'split'): void;
  modeLabels?: { split: string; unified: string };
  first: SplitScrollPane;
  second: SplitScrollPane;
  secondCollapse?: { minimized: boolean; onChange(minimized: boolean): void };
  resizeLabel: string;
  resizeHint: string;
  disabled?: boolean;
  showFirstToolbar?: boolean;
  toolbarClassName?: string;
  paneClassName?: string;
  secondColumn?: SplitScrollColumn;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const firstToolbar = useRef<HTMLDivElement>(null);
  const secondToolbar = useRef<HTMLDivElement>(null);
  const firstFooter = useRef<HTMLDivElement>(null);
  const secondFooter = useRef<HTMLDivElement>(null);
  const firstBody = useRef<HTMLDivElement>(null);
  const secondBody = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLDivElement>(null);
  const columnRoot = useRef<HTMLDivElement>(null);
  const columnButton = useRef<HTMLButtonElement>(null);
  const columnFocus = useRef<boolean | undefined>(undefined);
  const [secondHost] = useState(() => secondColumn && document.createElement('section'));
  const [sizes, setSizes] = useState({
    height: 0,
    width: 0,
    first: 0,
    second: 0,
    firstFooter: 0,
    secondFooter: 0,
  });
  const [preview, setPreview] = useState<number | null>(null);
  const [localMinimized, setLocalMinimized] = useState(false);
  const secondMinimized = secondCollapse?.minimized ?? localMinimized;
  const setSecondMinimized = secondCollapse?.onChange ?? setLocalMinimized;
  const value = secondMinimized ? 1 : (preview ?? ratio);
  const outlet = secondColumn?.open ? secondColumn.outlet : null;
  const separated = !!outlet;
  const split = mode === 'split' && !separated;
  const independent = split || separated;
  const toggle = !separated && onModeChange && modeLabels && (
    <button
      type="button"
      className="split-scroll-mode-toggle"
      aria-label={modeLabels.split}
      title={split ? modeLabels.unified : modeLabels.split}
      aria-pressed={split}
      disabled={disabled}
      onClick={() => onModeChange(split ? 'unified' : 'split')}
    >
      <Icon name="split-horizontal" size={16} />
    </button>
  );
  const available = Math.max(
    0,
    sizes.height - sizes.first - sizes.second - sizes.firstFooter - sizes.secondFooter,
  );
  const cramped =
    independent &&
    sizes.height <
      sizes.first + sizes.firstFooter + (separated ? 0 : sizes.second + sizes.secondFooter);
  const firstViewport = first.onScrollViewport;
  const secondViewport = second.onScrollViewport;
  useLayoutEffect(() => {
    const separate = independent && !cramped;
    firstViewport?.(separate ? firstBody.current : root.current);
    secondViewport?.(separated || separate ? secondBody.current : root.current);
    return () => {
      firstViewport?.(null);
      secondViewport?.(null);
    };
  }, [firstViewport, secondViewport, independent, separated, cramped]);
  const firstHidden = split && (value === 0 || available === 0);
  const secondHidden = secondMinimized || (split && (value === 1 || available === 0));
  const resizeDisabled = disabled || secondMinimized;
  const scroll = useRef({ unified: 0, first: 0, second: 0, secondLeft: 0 });
  const openUnified = useRef<{ top: number; left: number } | undefined>(undefined);
  const previous = useRef({ independent, separated, firstHidden, secondHidden });
  const expanded = useRef(0.5);
  const drag = useRef<{ pointer: number; y: number; ratio: number; value: number } | null>(null);
  const latest = useRef({ onRatioChange, available });
  latest.current = { onRatioChange, available };

  const finish = (commit: boolean) => {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    if (secondToolbar.current?.hasPointerCapture(current.pointer))
      secondToolbar.current.releasePointerCapture(current.pointer);
    setPreview(null);
    if (commit && current.value !== current.ratio) latest.current.onRatioChange(current.value);
  };

  useLayoutEffect(() => {
    if (!secondHost) return;
    secondHost.className = `split-scroll-pane ${paneClassName}`;
    secondHost.setAttribute('aria-label', second.label);
  }, [secondHost, paneClassName, second.label]);

  useLayoutEffect(() => {
    if (!secondHost) return;
    const parent = (outlet ? columnRoot : root).current!;
    if (secondHost.parentElement !== parent) {
      if (secondHost.isConnected && parent.isConnected && typeof parent.moveBefore === 'function')
        parent.moveBefore(secondHost, null);
      else parent.append(secondHost);
    }
    if (columnFocus.current === separated) {
      columnFocus.current = undefined;
      columnButton.current?.focus({ preventScroll: true });
      columnButton.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [outlet, secondHost, separated]);

  useLayoutEffect(() => {
    const measure = () => {
      const next = {
        height: root.current!.clientHeight,
        width: root.current!.clientWidth,
        first: firstToolbar.current!.getBoundingClientRect().height,
        second: secondToolbar.current!.getBoundingClientRect().height,
        firstFooter: firstFooter.current!.getBoundingClientRect().height,
        secondFooter: secondFooter.current!.getBoundingClientRect().height,
      };
      setSizes((old) =>
        old.height === next.height &&
        old.width === next.width &&
        old.first === next.first &&
        old.firstFooter === next.firstFooter &&
        old.secondFooter === next.secondFooter &&
        old.second === next.second
          ? old
          : next,
      );
    };
    const observer = new ResizeObserver(measure);
    for (const element of [
      root.current!,
      firstToolbar.current!,
      secondToolbar.current!,
      firstFooter.current!,
      secondFooter.current!,
    ])
      observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    finish(false);
  }, [mode, ratio, resizeDisabled, separated]);

  useLayoutEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (!drag.current || event.key !== 'Escape' || event.isComposing || event.keyCode === 229)
        return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    };
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, []);

  useLayoutEffect(() => {
    const before = previous.current;
    const changedMode = before.independent !== independent;
    if (changedMode) {
      root.current!.scrollTop = independent ? 0 : scroll.current.unified;
      if (independent) {
        firstBody.current!.scrollTop = scroll.current.first;
      }
    }
    if (independent && (changedMode || before.separated !== separated)) {
      secondBody.current!.scrollTop = scroll.current.second;
      secondBody.current!.scrollLeft = scroll.current.secondLeft;
    }
    if (split && before.firstHidden && !firstHidden)
      firstBody.current!.scrollTop = scroll.current.first;
    if (split && before.secondHidden && !secondHidden) {
      secondBody.current!.scrollTop = scroll.current.second;
      secondBody.current!.scrollLeft = scroll.current.secondLeft;
    }
    if (!independent && !secondMinimized && openUnified.current) {
      root.current!.scrollTo(openUnified.current);
      openUnified.current = undefined;
    }
    const active = document.activeElement;
    if (
      (firstHidden && firstBody.current!.contains(active)) ||
      (secondHidden && secondBody.current!.contains(active))
    )
      handle.current!.focus({ preventScroll: true });
    else if (
      changedMode &&
      !independent &&
      active instanceof HTMLElement &&
      root.current!.contains(active)
    ) {
      const viewport = root.current!.getBoundingClientRect(),
        rect = active.getBoundingClientRect();
      if (rect.top < viewport.top) root.current!.scrollTop += rect.top - viewport.top;
      else if (rect.bottom > viewport.bottom)
        root.current!.scrollTop += rect.bottom - viewport.bottom;
    }
    previous.current = { independent, separated, firstHidden, secondHidden };
  }, [independent, separated, firstHidden, secondHidden, secondMinimized, split]);

  const secondContents = (
    <>
      <div
        ref={secondToolbar}
        {...buttonGroupProps()}
        className={`split-scroll-toolbar ${separated ? '' : 'split-scroll-divider'} ${toolbarClassName}`}
        data-navigation-ignore=""
        data-resize-handle={split && !resizeDisabled}
        onPointerDownCapture={(e) => {
          if (
            !split ||
            resizeDisabled ||
            e.button !== 0 ||
            (e.target as Element).closest(interactive)
          )
            return;
          e.preventDefault();
          e.stopPropagation();
          handle.current!.focus({ preventScroll: true });
          drag.current = { pointer: e.pointerId, y: e.clientY, ratio, value: ratio };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const current = drag.current;
          if (!current || current.pointer !== e.pointerId) return;
          current.value = clamp(
            current.ratio + (e.clientY - current.y) / Math.max(1, latest.current.available),
          );
          setPreview(current.value);
        }}
        onPointerUp={() => finish(true)}
        onPointerCancel={() => finish(false)}
        onLostPointerCapture={() => finish(false)}
        onDoubleClick={(e) => {
          if (!split || resizeDisabled || (e.target as Element).closest(interactive)) return;
          onRatioChange(0.5);
        }}
      >
        <div
          ref={handle}
          className="split-scroll-handle"
          role={split ? 'separator' : undefined}
          tabIndex={split && !resizeDisabled ? 0 : undefined}
          aria-orientation={split ? 'horizontal' : undefined}
          aria-label={split ? resizeLabel : undefined}
          title={split ? resizeHint : undefined}
          aria-valuemin={split ? 0 : undefined}
          aria-valuemax={split ? 100 : undefined}
          aria-valuenow={split ? Math.round(value * 100) : undefined}
          aria-controls={split ? id : undefined}
          aria-disabled={split ? resizeDisabled : undefined}
          onKeyDown={(e) => {
            if (
              !split ||
              resizeDisabled ||
              e.nativeEvent.isComposing ||
              e.nativeEvent.keyCode === 229 ||
              e.altKey ||
              e.ctrlKey ||
              e.metaKey
            )
              return;
            const values: Record<string, number> = {
              ArrowUp: ratio - 0.05,
              ArrowDown: ratio + 0.05,
              Home: 0,
              End: 1,
            };
            let next = values[e.key];
            if (e.key === 'Enter') {
              if (ratio > 0) {
                expanded.current = ratio;
                next = 0;
              } else next = expanded.current;
            }
            if (next === undefined) return;
            e.preventDefault();
            e.stopPropagation();
            onRatioChange(clamp(Math.round(next * 10000) / 10000));
          }}
        >
          {split && <Icon name="grip-horizontal" size={14} />}
          <strong>{second.label}</strong>
        </div>
        {second.actions}
        {secondColumn && (
          <ColumnSplitButton
            ref={columnButton}
            direction="left"
            separated={separated}
            label={separated ? secondColumn.joinLabel : secondColumn.splitLabel}
            disabled={disabled}
            onClick={() => {
              columnFocus.current = !separated;
              secondColumn.onToggle();
            }}
          />
        )}
        {toggle}
        {(toggle || separated) && (
          <CollapseButton
            label={second.label}
            bodyId={`${id}-second`}
            minimized={secondMinimized}
            disabled={disabled}
            onClick={({ currentTarget }) => {
              if (!independent && !secondMinimized) {
                const { scrollTop, scrollLeft } = root.current!;
                openUnified.current = { top: scrollTop, left: scrollLeft };
              }
              currentTarget.focus({ preventScroll: true });
              setSecondMinimized(!secondMinimized);
            }}
          />
        )}
      </div>
      <div
        ref={secondBody}
        id={`${id}-second`}
        className="split-scroll-body"
        data-navigation-scope=""
        inert={secondHidden}
        hidden={secondMinimized}
        data-collapsed={secondHidden}
        data-split-scroll-viewport={independent && !secondHidden}
        onScroll={(e) => {
          if (independent && !secondHidden) {
            scroll.current.second = e.currentTarget.scrollTop;
            scroll.current.secondLeft = e.currentTarget.scrollLeft;
          }
        }}
      >
        {second.children}
      </div>
      <div ref={secondFooter} className="split-scroll-footer">
        {second.footer}
      </div>
    </>
  );
  const gridTemplateRows = separated
    ? `minmax(${sizes.first + sizes.firstFooter}px, 1fr)`
    : split
      ? `${sizes.first + sizes.firstFooter + available * value}px minmax(${sizes.second + sizes.secondFooter}px, 1fr)`
      : undefined;
  return (
    <>
      <div
        ref={root}
        onClick={navigationBackgroundClick}
        onPointerDownCapture={navigationBackgroundPointerDown}
        className="split-scroll-container"
        data-mode={independent ? 'split' : 'unified'}
        data-split-scroll-viewport={!independent || cramped}
        style={
          {
            '--split-scroll-viewport-width': sizes.width ? `${sizes.width}px` : undefined,
            scrollPaddingTop: sizes.first,
            gridTemplateRows,
          } as CSSProperties
        }
        onScroll={(e) => {
          if (!independent && e.target === e.currentTarget)
            scroll.current.unified = e.currentTarget.scrollTop;
        }}
      >
        <section className={`split-scroll-pane ${paneClassName}`} aria-label={first.label}>
          <div
            ref={firstToolbar}
            className={`split-scroll-toolbar ${toolbarClassName}`}
            hidden={!showFirstToolbar}
            data-navigation-ignore=""
            {...buttonGroupProps()}
          >
            {showFirstToolbar && (
              <>
                <strong>{first.label}</strong>
                {first.actions}
              </>
            )}
          </div>
          <div
            ref={firstBody}
            id={id}
            className="split-scroll-body"
            data-navigation-scope=""
            inert={firstHidden}
            data-collapsed={firstHidden}
            data-split-scroll-viewport={independent && !firstHidden && !cramped}
            onScroll={(e) => {
              if (independent && !firstHidden) scroll.current.first = e.currentTarget.scrollTop;
            }}
          >
            {first.children}
          </div>
          <div ref={firstFooter} className="split-scroll-footer">
            {first.footer}
          </div>
        </section>
        {!secondHost && (
          <section className={`split-scroll-pane ${paneClassName}`} aria-label={second.label}>
            {secondContents}
          </section>
        )}
      </div>
      {outlet &&
        createPortal(
          <div ref={columnRoot} className="split-scroll-container" data-mode="split" />,
          outlet,
        )}
      {secondHost && createPortal(secondContents, secondHost)}
    </>
  );
}
