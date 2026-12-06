import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { GestureIndicatorModel } from '../../shared/gesture-indicator';
import {
  gestureHtmlUrl,
  defaultGestureHtml,
  resolveGestureHtml,
  type GestureHtmlCatalog,
  type GestureHtmlReader,
} from '../../shared/gesture-html';
import { useHostTranslation } from '../HostTranslation';

export function useGestureHtmlCatalog(reader: GestureHtmlReader) {
  const [catalog, setCatalog] = useState<GestureHtmlCatalog>();
  useEffect(() => {
    let active = true;
    let request = 0;
    const refresh = () => {
      const current = ++request;
      return reader
        .list()
        .then((value) => {
          if (active && current === request) setCatalog(value);
        })
        .catch(() => {
          if (active && current === request)
            setCatalog({ revision: -1, items: [], unavailable: true });
        });
    };
    const stop = reader.onChanged(() => {
      void refresh();
    });
    void refresh();
    return () => {
      active = false;
      stop();
    };
  }, [reader]);
  return catalog;
}

export function GestureHtmlView({
  model,
  reader,
  preview = false,
  onWidth,
}: {
  model: GestureIndicatorModel;
  reader: GestureHtmlReader;
  preview?: boolean;
  onWidth?(width: number, previewScale?: number): void;
}) {
  const catalog = useGestureHtmlCatalog(reader);
  const id = resolveGestureHtml(model.html, model.style);
  const entry = catalog?.items.find((item) => item.id === id);
  const key = `${catalog?.revision}:${id}`;
  const [failed, setFailed] = useState('');
  const unavailable =
    !!catalog && (!entry || entry.unavailable || catalog.unavailable || failed === key);
  const { t } = useHostTranslation();
  useEffect(() => {
    if (unavailable) {
      reader.report(id);
    }
  }, [unavailable, reader, id, key, onWidth]);
  if (!catalog) return null;
  if (unavailable)
    return (
      <div style={{ display: 'contents' }}>
        {preview && unavailable && <span role="status">{t('gestureHtml.fallback')}</span>}
        <HtmlFrame
          key={`fallback:${key}`}
          model={model}
          url={gestureHtmlUrl(defaultGestureHtml, catalog.revision, true)}
          title={t('settings.gestureOptions.styleCompact')}
          failed={() => {}}
          onWidth={onWidth}
        />
      </div>
    );
  return (
    <HtmlFrame
      key={key}
      model={model}
      url={gestureHtmlUrl(id, catalog.revision)}
      title={entry!.title}
      failed={() => setFailed(key)}
      onWidth={onWidth}
    />
  );
}

function HtmlFrame({
  model,
  url,
  title,
  failed,
  onWidth,
}: {
  model: GestureIndicatorModel;
  url: string;
  title: string;
  failed(): void;
  onWidth?(width: number, previewScale?: number): void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(model);
  latest.current = model;
  const fail = useRef(failed);
  fail.current = failed;
  const [size, setSize] = useState<{
    width: number;
    height: number;
    fitted: boolean;
    previewScale?: number;
  }>({ width: 1, height: 1, fitted: false });
  useLayoutEffect(() => {
    if (size.width > 1) onWidth?.(size.width, size.previewScale);
  }, [size.width, size.previewScale, onWidth]);
  const ready = useRef(false);
  const sequence = useRef(0);
  const send = useRef(() => {});
  useLayoutEffect(() => {
    const publish = () => {
      if (!ready.current) return;
      const model = latest.current;
      const preference = model.theme;
      const root = document.documentElement;
      const override =
        preference && preference !== 'appdock'
          ? window.appdockAppearance.colorSchemeStyle(preference)
          : undefined;
      sequence.current++;
      frame.current?.contentWindow?.postMessage(
        {
          type: 'gesture-html:model',
          sequence: sequence.current,
          model,
          theme: override ? preference : root.dataset.theme,
          css: override ?? root.style.cssText,
        },
        '*',
      );
    };
    send.current = publish;
    const receive = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const value = event.data;
      if (value?.type === 'gesture-html:ready') {
        ready.current = true;
        publish();
      }
      if (value?.type === 'gesture-html:error') fail.current();
      if (
        value?.type === 'gesture-html:size' &&
        value.sequence === sequence.current &&
        Number.isSafeInteger(value.width) &&
        Number.isSafeInteger(value.height) &&
        value.width > 0 &&
        value.height > 0
      ) {
        const fitted = value.fitted === true;
        const previewScale =
          Number.isFinite(value.previewScale) && value.previewScale > 0
            ? value.previewScale
            : undefined;
        setSize((previous) =>
          previous.width === value.width &&
          previous.height === value.height &&
          previous.previewScale === previewScale &&
          (previous.fitted || !fitted)
            ? previous
            : {
                width: value.width,
                height: value.height,
                fitted: previous.fitted || fitted,
                previewScale,
              },
        );
      }
    };
    addEventListener('message', receive);
    const stopAppearance = window.appdockAppearance.onChanged(publish);
    return () => {
      removeEventListener('message', receive);
      stopAppearance();
      ready.current = false;
    };
  }, []);
  useEffect(() => send.current(), [model]);
  useLayoutEffect(() => {
    // Hidden native windows may not run a rendering cycle. Flush the parent's
    // layout so the child receives a real viewport before it measures content.
    frame.current?.getBoundingClientRect();
    frame.current?.contentWindow?.postMessage({ type: 'gesture-html:viewport' }, '*');
  }, [size.width, size.height]);
  return (
    <div
      className="gesture-html-wrapper"
      data-gesture-ready={size.fitted}
      style={{
        position: 'relative',
        width: `calc(${size.width}px * var(--gesture-preview-scale, 1))`,
        height: `calc(${size.height}px * var(--gesture-preview-scale, 1))`,
        visibility: size.fitted ? 'visible' : 'hidden',
      }}
    >
      <iframe
        ref={frame}
        src={url}
        title={title}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        className="gesture-html-indicator"
        style={{
          width: size.width,
          height: size.height,
          border: 0,
          display: 'block',
          pointerEvents: 'none',
          position: 'absolute',
          inset: 0,
          colorScheme: model.theme === 'appdock' ? undefined : model.theme,
          transform: 'scale(var(--gesture-preview-scale, 1))',
          transformOrigin: 'top left',
        }}
        onError={() => fail.current()}
      />
    </div>
  );
}
