import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useHostTranslation } from '../HostTranslation';
import type { SpaceEntry } from './space-presentation';
import { SpacePreviewPreparing } from './SpacePreviewStatus';
import { SpacePaneToolbar, SpacePaneToolbarButton } from './SpacePaneToolbar';
import { ActionButton } from '../ui/controls/ActionButton';
import { acceptsPreview, previewCandidates, type MountedModule } from './space-extensions/types';
function PreviewHandle({
  right,
  extent,
  min,
  max,
  percent,
  target,
  onChange,
  onCommit,
}: {
  right: boolean;
  extent: number;
  min: number;
  max: number;
  percent: number;
  target: string;
  onChange(value: number | undefined): void;
  onCommit(value: number): void;
}) {
  const { t } = useHostTranslation();
  const drag = useRef<{ origin: number; start: number; value: number } | null>(null);
  const clamp = (value: number) => Math.min(max, Math.max(min, Math.round(value)));
  const cancel = () => {
    drag.current = null;
    onChange(undefined);
  };
  useEffect(() => () => onChange(undefined), [onChange]);
  return (
    <div
      className="space-preview-divider"
      role="separator"
      aria-orientation={right ? 'vertical' : 'horizontal'}
      aria-label={t(right ? 'space.previewPane.width' : 'space.previewPane.height')}
      aria-controls={target}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={percent}
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        if (!extent) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          origin: right ? event.clientX : event.clientY,
          start: percent,
          value: percent,
        };
      }}
      onPointerMove={(event) => {
        const current = drag.current;
        if (!current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const position = right ? event.clientX : event.clientY;
        current.value = clamp(current.start + (100 * (current.origin - position)) / extent);
        onChange(current.value);
      }}
      onPointerUp={(event) => {
        const current = drag.current;
        if (!current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        cancel();
        event.currentTarget.releasePointerCapture(event.pointerId);
        if (current.value !== current.start) onCommit(current.value);
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={(event) => {
        if (
          event.nativeEvent.isComposing ||
          event.nativeEvent.keyCode === 229 ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey
        )
          return;
        if (event.key === 'Escape' && drag.current) {
          cancel();
          event.preventDefault();
          return;
        }
        const values: Record<string, number> = {
          [right ? 'ArrowLeft' : 'ArrowUp']: percent + 2,
          [right ? 'ArrowRight' : 'ArrowDown']: percent - 2,
          Home: min,
          End: max,
        };
        if (values[event.key] === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        onCommit(clamp(values[event.key]));
      }}
    />
  );
}

function PreviewFrame({
  right,
  resizable,
  percent,
  resizeScope,
  resize,
  children,
}: {
  right: boolean;
  resizable: boolean;
  percent: number;
  resizeScope: string;
  resize(value: number): void;
  children: ReactNode;
}) {
  const { t } = useHostTranslation();
  const pane = useRef<HTMLElement>(null);
  const region = useId();
  const [extent, setExtent] = useState(0);
  const [drag, setDrag] = useState<number>();
  useLayoutEffect(() => {
    if (!resizable) return;
    const layout = pane.current!.parentElement!;
    const measure = () => setExtent(right ? layout.clientWidth : layout.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(layout);
    return () => observer.disconnect();
  }, [right, resizable]);
  // Leave room for a file name beside the pane, or a heading and file rows above it.
  const min = extent ? Math.min(50, Math.ceil((100 * (right ? 160 : 100)) / extent)) : 1;
  const max = extent
    ? Math.max(50, Math.min(99, Math.floor((100 * (extent - (right ? 128 : 80))) / extent)))
    : 99;
  const displayed = Math.min(max, Math.max(min, drag ?? percent));
  return (
    <section
      ref={pane}
      id={region}
      className="space-preview-pane"
      data-space-extension-pane=""
      aria-label={t('space.previewPane')}
      style={resizable ? { flexBasis: displayed + '%' } : undefined}
    >
      {resizable && (
        <PreviewHandle
          key={`${resizeScope}:${right}`}
          right={right}
          extent={extent}
          min={min}
          max={max}
          percent={displayed}
          target={region}
          onChange={setDrag}
          onCommit={resize}
        />
      )}
      <div className="space-preview-body">{children}</div>
    </section>
  );
}

type ProbeStatus = 'supported' | 'unsupported' | 'failed';

function usePreviewOptions(modules: MountedModule[], entry?: SpaceEntry) {
  const candidates = entry ? previewCandidates(modules, entry) : [];
  const file = JSON.stringify([entry?.rootId, entry?.key, candidates.map((m) => m.ctx.module.lease)]);
  const identity = JSON.stringify([file, entry?.generation]);
  const [selection, setSelection] = useState<{
    file: string;
    identity: string;
    chosen?: string;
    statuses: Partial<Record<string, ProbeStatus>>;
  }>({ file, identity, statuses: {} });
  if (selection.identity !== identity) {
    setSelection({
      file,
      identity,
      chosen: selection.file === file ? selection.chosen : undefined,
      statuses: {},
    });
  }

  useEffect(() => {
    if (!entry || !candidates.some((m) => m.ui.probe)) return;
    const controller = new AbortController();
    const record = (id: string, status: ProbeStatus) => {
      if (controller.signal.aborted) return;
      setSelection((previous) => previous.identity === identity
        ? { ...previous, statuses: { ...previous.statuses, [id]: status } }
        : previous);
    };
    for (const candidate of candidates) {
      if (candidate.ui.probe) {
        void acceptsPreview(candidate, entry, controller.signal).then(
          (supported) => record(candidate.ui.id, supported ? 'supported' : 'unsupported'),
          () => record(candidate.ui.id, 'failed'),
        );
      }
    }
    return () => controller.abort();
  }, [identity]);

  const status = (m: MountedModule) => m.ui.probe ? selection.statuses[m.ui.id] ?? 'pending' : 'supported';
  const available = candidates.filter((m) => status(m) === 'supported');
  // A slower, higher-ranked probe still owns the initial choice until it answers.
  const first = candidates.find((m) => status(m) === 'supported' || status(m) === 'pending');
  const primary = available.find((m) => m.ui.id === selection.chosen)
    ?? (first && status(first) === 'supported' ? first : undefined);
  return {
    available,
    primary,
    select: (chosen: string) => setSelection((previous) => ({ ...previous, chosen })),
    probing: !primary && !!first,
    failed: !first && candidates.some((m) => status(m) === 'failed'),
  };
}

export function SpacePreviewPane({
  modules,
  entry,
  central = false,
  keepFrame = false,
  emptyText,
  open,
  right,
  percent,
  resizeScope,
  resize,
}: {
  modules: MountedModule[];
  central?: boolean;
  keepFrame?: boolean;
  emptyText?: string;
  open?(entry: SpaceEntry): void;
  entry?: SpaceEntry;
  right: boolean;
  percent: number;
  resizeScope: string;
  resize(value: number): void;
}) {
  const { t } = useHostTranslation(),
    panelId = useId();
  const { available, primary, select, probing, failed } = usePreviewOptions(modules, entry);
  const shown = modules.filter((m) => m.ui.bottom && (m === primary || m.ui.persistent?.(m.ctx)));
  if (!central && !keepFrame && !shown.length && !failed) return probing ? <SpacePreviewPreparing /> : null;
  const toolbarContent = primary && entry && primary.ui.previewToolbar?.(primary.ctx, entry);
  const switchable = available.length > 1;
  const showToolbar = !!toolbarContent || switchable;
  const showHeading = central && (entry
    ? !primary?.ui.hidePreviewHeading
    : emptyText !== '');
  return (
    <PreviewFrame
      right={right}
      resizable={!central && (keepFrame || right || !!primary?.ui.resizeBottom)}
      percent={percent}
      resizeScope={resizeScope}
      resize={resize}
    >
      {probing && <SpacePreviewPreparing />}
      {showToolbar && (
        <SpacePaneToolbar label={t('space.previewPane.toolbar')}>
          {showHeading && entry && <strong className="space-preview-file-name" title={entry.name}>{entry.name}</strong>}
          {toolbarContent && <div className="space-preview-tools media-section-heading">{toolbarContent}</div>}
          {switchable && (
            <div className="space-preview-providers media-section-heading" role="group" aria-label={t('space.previewPane.providers')}>
              {available.map((m) => (
                <SpacePaneToolbarButton
                  key={m.ui.id}
                  icon={m.ctx.module.icon}
                  label={t(m.ctx.module.nameKey)}
                  aria-pressed={m === primary}
                  onClick={() => select(m.ui.id)}
                />
              ))}
            </div>
          )}
        </SpacePaneToolbar>
      )}
      {keepFrame && !primary && !failed && !probing && (
        <div className="space-central-preview-heading" role="status">
          {t(entry ? 'space.treePreview.unsupported' : 'space.previewPane.choose')}
        </div>
      )}
      {showHeading && !showToolbar && <div className="space-central-preview-heading">
        {entry && <strong>{entry.name}</strong>}
        {!entry && <span role="status">{emptyText ?? t('space.treePreview.choose')}</span>}
        {entry && !primary && !failed && !probing && <>
          <span>{t('space.treePreview.unsupported')}</span>
          <ActionButton pendingIndicator="center" onClick={() => open?.(entry)}>{t('space.action.open')}</ActionButton>
        </>}
      </div>}
      {failed && <span role="status">{t('space.error.preview')}</span>}
      {shown.map((m) => {
        const Panel = m.ui.bottom!;
        return (
          <div
            key={m.ctx.module.lease}
            className="space-extension-contents"
            data-space-module={m.ui.id}
          >
            <Panel ctx={m.ctx} entry={m === primary ? entry : undefined} panelId={panelId} />
          </div>
        );
      })}
    </PreviewFrame>
  );
}
