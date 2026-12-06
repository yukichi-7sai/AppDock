import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { GestureSettings } from '../../shared/gestures';
import type { GestureIndicatorTheme } from '../../shared/gesture-indicator-settings';
import { useHostTranslation } from '../HostTranslation';
import { GestureHtmlView } from '../gesture-indicator/GestureHtmlView';
import './gesture-indicator-preview.css';

/** A scaled local sample; choosing or viewing it never captures input or executes commands. */
export function GestureIndicatorPreview({
  style,
  opacity,
  hidden,
  touchpad = false,
  html = '',
  theme,
}: {
  style: GestureSettings['indicatorStyle'];
  opacity: number;
  hidden: boolean;
  touchpad?: boolean;
  html?: string;
  theme: GestureIndicatorTheme;
}) {
  const { t } = useHostTranslation();
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.7);
  const [htmlSize, setHtmlSize] = useState<{ width: number; previewScale?: number }>({ width: 0 });
  const htmlMeasured = useCallback((width: number, previewScale?: number) => {
    setHtmlSize((current) =>
      current.width === width && current.previewScale === previewScale
        ? current
        : { width, previewScale },
    );
  }, []);
  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    const width = htmlSize.width || 320;
    const maximum = htmlSize.previewScale || 0.85;
    const update = () =>
      setScale(Math.max(Number.EPSILON, Math.min(maximum, (element.clientWidth - 32) / width)));
    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => observer.disconnect();
  }, [style, html, htmlSize]);
  return (
    <div
      ref={stage}
      className="gesture-preview-stage"
      data-testid="gesture-indicator-preview"
      data-style={style}
      data-hidden={hidden}
      role="img"
      aria-label={
        hidden
          ? t('settings.gestureOptions.hidden')
          : t('settings.gestureOptions.previewLabel', { style: html })
      }
      style={
        { '--gesture-preview-opacity': opacity, '--gesture-preview-scale': scale } as CSSProperties
      }
    >
      {hidden ? (
        <span className="gesture-preview-hidden">{t('settings.gestureOptions.hidden')}</span>
      ) : (
        <PreviewContent
          html={html}
          onWidth={htmlMeasured}
          model={{
            x: 0,
            y: 0,
            style,
            theme,
            opacity,
            process: 'explorer.exe',
            directions: touchpad ? ['right'] : ['right', 'up'],
            ...(touchpad
              ? {
                  status: t('settings.touchpadIndicator.ready', { fingers: 3 }),
                  phase: 'ready' as const,
                }
              : {}),
            captions: [t('settings.gestureOptions.previewCommand')],
            captionRows: 1,
          }}
        />
      )}
    </div>
  );
}

function PreviewContent({
  model,
  html,
  onWidth,
}: {
  model: import('../../shared/gesture-indicator').GestureIndicatorModel;
  html: string;
  onWidth(width: number, previewScale?: number): void;
}) {
  return (
    <GestureHtmlView
      model={{ ...model, html }}
      reader={window.dock.gestureIndicators}
      preview
      onWidth={onWidth}
    />
  );
}
