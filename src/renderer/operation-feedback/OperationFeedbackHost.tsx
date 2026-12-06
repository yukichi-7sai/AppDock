import { useEffect, useRef } from 'react';
import type { OperationFeedback } from '../../shared/operation-feedback';
import { createOperationFeedback } from './operation-feedback';

/** Receipts are bound before IPC starts, never to the focus location at completion. */
export function OperationFeedbackHost({ navigation }: { navigation: number | undefined }) {
  const current = useRef(navigation);
  current.current = navigation;
  useEffect(() => {
    let pageGeneration = 0;
    // Settings navigation can reuse the same element, including a trip away and back.
    const scopeChanges = new MutationObserver(() => pageGeneration++);
    scopeChanges.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-operation-feedback-scope'],
    });
    const feedback = createOperationFeedback(() => {
      const element = document.querySelector<HTMLElement>('.shell > main');
      if (!element || element.classList.contains('applet-page-main')) return;
      const page = element.querySelector<HTMLElement>('[data-operation-feedback-scope]');
      return {
        element,
        key: `${current.current}:${pageGeneration}:${page?.dataset.operationFeedbackScope ?? ''}`,
      };
    });
    const pending = new Map<string, (value?: OperationFeedback) => void>();
    const unsubscribe = window.dock.onOperationFeedback((event) => {
      if (event.phase === 'started') pending.set(event.id, feedback.capture());
      else {
        const complete = pending.get(event.id);
        pending.delete(event.id);
        complete?.(event.feedback);
      }
    });
    return () => {
      unsubscribe();
      scopeChanges.disconnect();
      pending.clear();
      feedback.dispose();
    };
  }, []);
  return null;
}
