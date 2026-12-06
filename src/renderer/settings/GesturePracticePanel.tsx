import { useLayoutEffect, useRef, useState } from 'react';
import { gestureTitle } from '../../shared/gestures';
import { touchpadTitle } from '../../shared/touchpad-gestures';
import type {
  GesturePracticeBounds,
  GesturePracticeKind,
  GesturePracticeNotice,
} from '../../shared/gesture-practice';
import { useHostTranslation } from '../HostTranslation';
import { GestureStrokeIcon } from '../settings-ui/GestureStrokeIcon';
import { SettingsField } from '../settings-ui/SettingsSections';
import './gesture-practice.css';

// A partially scrolled panel owns only its visible pixels, including in nested settings panes.
function visibleBounds(element: HTMLElement, parents: HTMLElement[]): GesturePracticeBounds | null {
  if (document.hidden || !element.checkVisibility()) return null;
  const rect = element.getBoundingClientRect();
  let left = Math.max(0, rect.left),
    top = Math.max(0, rect.top);
  let right = Math.min(innerWidth, rect.right),
    bottom = Math.min(innerHeight, rect.bottom);
  for (const parent of parents) {
    const style = getComputedStyle(parent);
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
    const box = parent.getBoundingClientRect();
    if (style.overflowX !== 'visible') {
      left = Math.max(left, box.left + parent.clientLeft);
      right = Math.min(right, box.left + parent.clientLeft + parent.clientWidth);
    }
    if (style.overflowY !== 'visible') {
      top = Math.max(top, box.top + parent.clientTop);
      bottom = Math.min(bottom, box.top + parent.clientTop + parent.clientHeight);
    }
  }
  if (right <= left || bottom <= top) return null;
  const pixel = (v: number) => Math.ceil(v * window.devicePixelRatio);
  return { left: pixel(left), top: pixel(top), right: pixel(right), bottom: pixel(bottom) };
}

export function GesturePracticePanel({
  kind,
  threshold,
  inactive,
}: {
  kind: GesturePracticeKind;
  threshold: number;
  inactive?: 'connection' | 'device' | 'unavailable';
}) {
  const { t } = useHostTranslation();
  const panel = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState<GesturePracticeNotice>();
  const [armed, setArmed] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    const element = panel.current!;
    const api = window.dock.gesturePractice;
    const token = crypto.randomUUID();
    let current = true,
      layoutFrame = 0,
      paintFrame = 0,
      revision = 0;
    let last: string | undefined, pending: GesturePracticeNotice;
    const parents: HTMLElement[] = [];
    for (let p = element.parentElement; p; p = p.parentElement) parents.push(p);
    setNotice(undefined);
    setArmed(null);
    if (inactive) return;
    const unsubscribe = api.onUpdate((value) => {
      if (value.token !== token) return;
      if ('available' in value) {
        setArmed(value.available);
        return;
      }
      pending = value;
      if (!paintFrame)
        paintFrame = requestAnimationFrame(() => {
          paintFrame = 0;
          setNotice(pending);
        });
    });
    function measure() {
      layoutFrame = 0;
      const bounds = visibleBounds(element, parents);
      const key = JSON.stringify(bounds);
      if (key === last) return;
      last = key;
      const request = ++revision;
      void api
        .region(token, kind, bounds)
        .then((ready) => {
          if (current && request === revision) setArmed(ready);
        })
        .catch(() => {
          if (current && request === revision) setArmed(false);
        });
    }
    function schedule() {
      if (!layoutFrame) layoutFrame = requestAnimationFrame(measure);
    }
    const resize = new ResizeObserver(schedule);
    for (const node of [element, ...parents]) resize.observe(node);
    const intersection = new IntersectionObserver(schedule);
    intersection.observe(element);
    document.addEventListener('scroll', schedule, true);
    document.addEventListener('visibilitychange', measure);
    window.addEventListener('resize', schedule);
    element.addEventListener('pointerenter', measure);
    measure();
    return () => {
      current = false;
      resize.disconnect();
      intersection.disconnect();
      unsubscribe();
      document.removeEventListener('scroll', schedule, true);
      document.removeEventListener('visibilitychange', measure);
      window.removeEventListener('resize', schedule);
      element.removeEventListener('pointerenter', measure);
      cancelAnimationFrame(layoutFrame);
      cancelAnimationFrame(paintFrame);
      void api.region(token, kind, null).catch(() => {});
    };
  }, [kind, inactive]);

  const touch = kind === 'touchpad';
  const state =
    inactive ?? (armed === null ? 'preparing' : !armed ? 'unavailable' : (notice?.phase ?? 'idle'));
  const result = armed ? notice : undefined;
  const label = result?.gesture
    ? touch
      ? touchpadTitle(result.gesture)
      : gestureTitle(result.gesture)
    : result?.fingers
      ? t('settings.gesturePractice.fingers', { count: result.fingers })
      : '';
  const unit = touch ? 'mm' : 'px';
  const distance = result?.distance ?? 0;
  const limit = result?.threshold ?? threshold;
  const gesture = result?.gesture ?? '';
  const moving = touch
    ? gesture !== '' && !gesture.endsWith('.tap') && !gesture.endsWith('.click')
    : gesture.startsWith('move-');
  const directionRecognized =
    moving && (state === 'ready' || state === 'latched' || state === 'confirmed');
  return (
    <SettingsField
      title={t('settings.gesturePractice.title')}
      description={t(
        touch ? 'settings.gesturePractice.touchpadHint' : 'settings.gesturePractice.mouseHint',
      )}
    >
      <div
        ref={panel}
        className="gesture-practice"
        data-testid={kind + '-gesture-practice'}
        data-phase={state}
        onContextMenu={(event) => event.preventDefault()}
      >
        <div className="gesture-practice-icon">
          <GestureStrokeIcon
            kind={touch ? 'touchpad-gestures' : 'gestures'}
            input={result?.gesture ?? ''}
          />
        </div>
        <div role="status" className="gesture-practice-result">
          <strong>{t(`settings.gesturePractice.${state}`)}</strong>
          {label && (
            <span>
              {label}
              {result && result.count > 0 && ' × ' + result.count}
            </span>
          )}
        </div>
        {armed && (
          <div className="gesture-practice-distance">
            <progress
              aria-label={t('settings.gesturePractice.distance')}
              max={limit}
              value={directionRecognized ? limit : Math.min(distance, limit)}
            />
            <span className="gesture-practice-measure">
              {t('settings.gesturePractice.measure', {
                distance,
                threshold: limit,
                unit,
              })}
            </span>
          </div>
        )}
      </div>
    </SettingsField>
  );
}
