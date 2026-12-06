import { hostText } from '../../../shared/i18n';

export interface MediaPreviewNavigation {
  index: number;
  total: number;
  navigate(direction: -1 | 1): void;
}

/** Shared edge controls; content keeps its own text selection and pointer behavior. */
export function mountPreviewNavigation(
  container: HTMLElement,
  navigate: MediaPreviewNavigation['navigate'],
) {
  const controls = ([-1, 1] as const).map((direction) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `media-preview-move ${direction < 0 ? 'previous' : 'next'}`;
    button.textContent = direction < 0 ? '‹' : '›';
    let press: { x: number; y: number; moved: boolean } | undefined;
    button.addEventListener('pointerdown', (event) => {
      press =
        event.button === 0 && event.isPrimary
          ? { x: event.clientX, y: event.clientY, moved: false }
          : undefined;
      if (press) button.setPointerCapture(event.pointerId);
    });
    button.addEventListener('pointermove', (event) => {
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6)
        press.moved = true;
    });
    button.addEventListener('pointercancel', () => {
      press = undefined;
    });
    button.addEventListener('click', (event) => {
      if (event.detail === 0 || (press && !press.moved)) navigate(direction);
      press = undefined;
    });
    container.append(button);
    return button;
  });
  return {
    update(model?: Pick<MediaPreviewNavigation, 'index' | 'total'>) {
      const focused = controls.find((button) => button === document.activeElement);
      controls.forEach((button, i) => {
        const label = hostText(i === 0 ? 'media.preview.previous' : 'media.preview.next');
        button.setAttribute('aria-label', label);
        button.title = `${label}（${i === 0 ? '←' : '→'}）`;
        button.hidden = !model || model.total < 2;
        button.disabled = !model || (i === 0 ? model.index <= 0 : model.index >= model.total - 1);
      });
      if (focused && (focused.disabled || focused.hidden))
        (
          controls.find((button) => !button.disabled && !button.hidden) ??
          container.closest('dialog')?.querySelector<HTMLElement>('[data-initial-focus]')
        )?.focus({ preventScroll: true });
    },
    dispose() {
      controls.forEach((button) => button.remove());
    },
  };
}
