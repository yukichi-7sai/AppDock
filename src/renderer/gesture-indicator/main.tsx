import { useEffect, useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { GestureIndicatorFrame } from '../../shared/gesture-indicator';
import { GestureHtmlView } from './GestureHtmlView';
import '../settings-ui/controls.css';
import './window.css';
function Indicator() {
  const [frame, setFrame] = useState<GestureIndicatorFrame>({
    sequence: 0,
    model: null,
    followCursor: false,
  });
  useEffect(() => {
    const receive = (next: GestureIndicatorFrame) =>
      setFrame((current) => (next.sequence >= current.sequence ? next : current));
    const stop = window.appdockGestureIndicator.onChanged(receive);
    void window.appdockGestureIndicator
      .connect()
      .then(receive)
      .catch(() => {});
    return stop;
  }, []);
  useLayoutEffect(() => {
    const content = document.getElementById('root');
    if (!frame.model || !content) return;
    const measure = () => {
      if (!content.querySelector('[data-gesture-ready="true"]')) return;
      const bounds = content.getBoundingClientRect();
      window.appdockGestureIndicator.measured(
        frame.sequence,
        Math.ceil(bounds.width),
        Math.ceil(bounds.height),
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    const readiness = new MutationObserver(measure);
    readiness.observe(content, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-gesture-ready'],
    });
    measure();
    return () => {
      observer.disconnect();
      readiness.disconnect();
    };
  }, [frame]);
  useEffect(() => {
    if (!frame.model || !frame.followCursor) return;
    let request: number;
    const follow = () => {
      window.appdockGestureIndicator.follow(frame.sequence);
      request = requestAnimationFrame(follow);
    };
    request = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(request);
  }, [frame.sequence, frame.model, frame.followCursor]);
  // Unmount custom scripts when the gesture ends, including their timers and animations.
  const model = frame.model;
  return model ? (
    <GestureHtmlView model={model} reader={window.appdockGestureIndicator.templates} />
  ) : null;
}
createRoot(document.getElementById('root')!).render(<Indicator />);
