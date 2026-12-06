import type { SpaceDragImage } from '../../../shared/space-page';

interface DragCardState {
  text: string;
  multiple?: boolean;
  copy?: boolean;
  valid?: boolean;
}

const width = 180,
  padding = 8,
  previewWidth = 164,
  previewHeight = 132;
const lineHeight = 20,
  stack = 9,
  cursorInset = 14;

/** One painter for the in-page gallery card and the frozen Windows drag image. */
export function createGalleryDragCard() {
  const element = document.createElement('div');
  element.className = 'ad-gallery-drag-badge';
  element.dataset.testid = 'gallery-drag-card';
  element.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  // Canvas fallback content also describes the current card without duplicating its pixels.
  const count = document.createElement('span');
  count.dataset.testid = 'gallery-drag-count';
  canvas.append(count);
  element.append(canvas);
  let state: DragCardState = { text: '' };
  let image: HTMLImageElement | undefined;
  let fallback: 'file' | 'folder' = 'file';
  let signature = '';
  let offsetX = 0,
    offsetY = 0;
  const paint = () => {
    const key = JSON.stringify([state, image?.currentSrc, image?.naturalWidth, fallback]);
    if (key === signature) return;
    signature = key;
    const style = getComputedStyle(document.body);
    const color = (name: string) => style.getPropertyValue(name).trim();
    const panel = color('--panel'),
      border = color('--border'),
      text = color('--text');
    const accent = color('--accent'),
      accentText = color('--accent-text');
    const scale = window.devicePixelRatio;
    const context = canvas.getContext('2d')!;
    const font = `600 13px ${style.fontFamily}`;
    context.font = font;
    const lines: string[] = [];
    let line = '';
    for (const character of state.text) {
      if (line && context.measureText(line + character).width > previewWidth) {
        lines.push(line);
        line = '';
      }
      line += character;
    }
    lines.push(line);
    const height = padding * 2 + previewHeight + lineHeight * lines.length;
    const extra = state.multiple ? stack : 0;
    canvas.width = Math.ceil((width + extra) * scale);
    canvas.height = Math.ceil((height + extra) * scale);
    canvas.style.width = `${width + extra}px`;
    canvas.style.height = `${height + extra}px`;
    context.scale(scale, scale);
    const box = (x: number, y: number, stroke: string) => {
      context.beginPath();
      context.roundRect(x + 1, y + 1, width - 2, height - 2, 9);
      context.fillStyle = panel;
      context.fill();
      context.lineWidth = 2;
      context.strokeStyle = stroke;
      context.stroke();
    };
    if (state.multiple) {
      box(8, 8, border);
      box(4, 4, border);
    }
    box(0, 0, state.valid ? accent : border);
    if (image?.complete && image.naturalWidth > 0 && image.naturalHeight > 0) {
      const ratio = Math.min(
        previewWidth / image.naturalWidth,
        previewHeight / image.naturalHeight,
      );
      const w = image.naturalWidth * ratio,
        h = image.naturalHeight * ratio;
      context.drawImage(
        image,
        padding + (previewWidth - w) / 2,
        padding + (previewHeight - h) / 2,
        w,
        h,
      );
    } else {
      context.strokeStyle = text;
      context.lineWidth = 3;
      context.lineJoin = 'round';
      context.beginPath();
      if (fallback === 'folder') {
        context.moveTo(57, 57);
        context.lineTo(78, 57);
        context.lineTo(86, 65);
        context.lineTo(123, 65);
        context.lineTo(123, 101);
        context.lineTo(57, 101);
      } else {
        context.moveTo(67, 44);
        context.lineTo(101, 44);
        context.lineTo(115, 58);
        context.lineTo(115, 108);
        context.lineTo(67, 108);
      }
      context.closePath();
      context.stroke();
    }
    context.font = font;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = text;
    lines.forEach((value, i) =>
      context.fillText(value, width / 2, padding + previewHeight + lineHeight * (i + 0.5)),
    );
    if (state.copy) {
      context.beginPath();
      context.roundRect(width - 26, 4, 22, 20, 4);
      context.fillStyle = accent;
      context.fill();
      context.fillStyle = accentText;
      context.fillText('+', width - 15, 14);
    }
    // Anchor to the front card, including when the stack extends right/down.
    offsetX = Math.round((width / 2) * scale);
    offsetY = Math.round((height - cursorInset) * scale);
  };
  const loaded = () => {
    signature = '';
    paint();
  };
  return {
    element,
    update(next: DragCardState) {
      state = next;
      count.textContent = next.text;
      element.dataset.multiple = String(!!next.multiple);
      element.dataset.copy = String(!!next.copy);
      element.dataset.valid = String(!!next.valid);
      paint();
    },
    preview(source?: HTMLImageElement, kind: 'file' | 'folder' = 'file') {
      image?.removeEventListener('load', loaded);
      image = source;
      fallback = kind;
      signature = '';
      image?.addEventListener('load', loaded);
    },
    snapshot(): SpaceDragImage {
      paint();
      return { png: canvas.toDataURL('image/png').split(',')[1], offsetX, offsetY };
    },
    dispose() {
      image?.removeEventListener('load', loaded);
      element.remove();
    },
  };
}
