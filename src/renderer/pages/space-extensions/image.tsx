import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { imageWheel } from '../../space-image-wheel';
import { isGifName } from '../../../shared/space-extensions';
import { useHostTranslation } from '../../HostTranslation';
import { isOriginalImageUrl } from '../../ui/image-gallery';
import type { SpaceEntry } from '../space-presentation';
import { SpacePreviewPreparing } from '../SpacePreviewStatus';
import { reference, type ModuleContext, type SpaceModuleUI } from './types';
function SelectedImage({
  ctx,
  entry,
  pending,
}: {
  ctx: ModuleContext;
  entry: SpaceEntry;
  pending: RefObject<Promise<void>>;
}) {
  const { t } = useHostTranslation();
  const [source, setSource] = useState<string | null>();
  const [loaded, setLoaded] = useState(false);
  const reader = useRef({ ctx, entry });
  reader.current = { ctx, entry };
  useEffect(() => {
    let active = true;
    const { ctx, entry } = reader.current;
    if (isGifName(entry.name)) {
      const token = crypto.randomUUID();
      void ctx
        .call({ operation: 'read-pane', entry: reference(entry), token }, true)
        .then(({ source }) => {
          if (active) setSource(source && isOriginalImageUrl(source) ? source : null);
        })
        .catch(() => {
          if (active) setSource(null);
        });
      return () => {
        active = false;
        void ctx.call({ operation: 'close-pane', token }, true).catch(() => {});
      };
    }
    const frame = requestAnimationFrame(() => {
      // While a decode is running, skip selections already superseded by keyboard navigation.
      pending.current = pending.current
        .then(async () => {
          if (!active) return;
          const { source: value } = await ctx.call({ operation: 'read-static', entry: reference(entry) }, true);
          if (active) setSource(value?.startsWith('data:image/png;base64,') ? value : null);
        })
        .catch(() => {
          if (active) setSource(null);
        });
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
    };
  }, [pending]);
  if (source === null) return <span role="status">{t('space.error.preview')}</span>;
  return (
    <>
      {!loaded && <SpacePreviewPreparing />}
      {source && (
        <img
          src={source}
          alt={entry.name}
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={() => setSource(null)}
          onDoubleClick={(event) => {
            if (event.button !== 0) return;
            // The image element fills the panel; its letterboxing belongs to the background.
            const image = event.currentTarget;
            const box = image.getBoundingClientRect();
            const scale = Math.min(
              box.width / image.naturalWidth,
              box.height / image.naturalHeight,
            );
            const x = Math.abs(event.clientX - (box.left + box.width / 2));
            const y = Math.abs(event.clientY - (box.top + box.height / 2));
            if (x < (image.naturalWidth * scale) / 2 && y < (image.naturalHeight * scale) / 2)
              void open(ctx, entry, document.activeElement as HTMLElement | null);
          }}
        />
      )}
    </>
  );
}

async function open(ctx: ModuleContext, entry: SpaceEntry, opener: HTMLElement | null) {
  const result = await ctx.call({ operation: 'open', entry: reference(entry) }, false, opener);
  const token = result.previewToken;
  if (!result.ok || !token) return;
  const entries = result.entries ?? [];
  const index = entries.findIndex((item) => item.key === entry.key);
  if (!ctx.active() || index < 0) {
    await ctx.call({ operation: 'close', token }, true);
    return;
  }
  if (!result.selectedOnly) ctx.select([entry.key], false);
  const response = await ctx.call({ operation: 'present', token, index }, false, opener);
  if (!response.ok) await ctx.call({ operation: 'close', token }, true);
  if (!ctx.active()) return;
  const last = typeof response.index === 'number' ? (entries[response.index] ?? entry) : entry;
  if (!result.selectedOnly) ctx.select([last.key], false);
  if (!ctx.focus(last.key)) opener?.focus();
}
const matches = (entry: SpaceEntry) => !entry.directory && entry.media === 'image';
export const imageUI: SpaceModuleUI = {
  id: 'image-preview',
  accepts: matches,
  hidePreviewHeading: true,
  open,
  status: (ctx) =>
    (ctx.module.data as { preparing?: boolean })?.preparing ? <SpacePreviewPreparing /> : null,
  resizeBottom: true,
  menu(ctx, entries, pointed, opener) {
    const target = entries.find((e) => e.key === pointed && matches(e)) ?? entries.find(matches);
    if (!target) return [];
    return [
      {
        label: ctx.t('space.action.preview'),
        icon: 'eye',
        disabled: ctx.model.content.busy,
        run: () => void open(ctx, target, opener),
      },
    ];
  },
  bottom: function ImagePane({ ctx, entry, panelId }) {
    const pending = useRef(Promise.resolve());
    const area = useRef<HTMLDivElement>(null);
    const cursor = useRef(entry?.key);
    useLayoutEffect(() => { cursor.current = entry?.key; }, [entry?.key]);
    const current = useRef({ ctx, entry });
    current.current = { ctx, entry };
    useEffect(() => {
      if (!area.current) return;
      return imageWheel(area.current, (direction) => {
        const { ctx, entry } = current.current;
        if (!entry || !ctx.active() || ctx.model.content.busy) return;
        const multiple = ctx.selection.entries.length > 1;
        const selected = new Set(ctx.selection.entries.map((item) => item.key));
        const images = ctx.model.content.entries.filter(
          (item) => matches(item) && (!multiple || selected.has(item.key)),
        );
        const index = images.findIndex((item) => item.key === cursor.current);
        const next = index >= 0 ? images[index + direction] : undefined;
        if (!next) return;
        cursor.current = next.key;
        if (!multiple) ctx.select([next.key], true);
        ctx.focus(next.key);
      });
    }, [!!entry]);
    if (!entry) return null;
    return (
      <div
        className="space-extension-contents"
        onMouseDown={(event) => {
          if (
            event.button === 0 &&
            !(event.target as Element).closest('button') &&
            ctx.filesFocused()
          )
            event.preventDefault();
        }}
      >
        <div className="space-preview-image" id={panelId} ref={area}>
          <SelectedImage
            key={JSON.stringify(reference(entry))}
            ctx={ctx}
            entry={entry}
            pending={pending}
          />
        </div>
      </div>
    );
  },
};
