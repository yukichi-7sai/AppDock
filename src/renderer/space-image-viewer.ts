import type { SpaceImageViewer } from '../shared/space-image-viewer';
import { imageWheel } from './space-image-wheel';
declare global {
  interface Window {
    spaceImageViewer: SpaceImageViewer;
  }
}
const viewer = window.spaceImageViewer;
const surface = document.querySelector('main')!;
const status = surface.querySelector('span')!;
let image: HTMLImageElement | undefined;
viewer.onFrame((frame) => {
  image?.remove();
  image = undefined;
  document.title = frame.name;
  status.textContent = frame.error ?? '';
  status.hidden = !frame.error;
  if (frame.error) viewer.input('ready', frame.revision);
  if (!frame.source) return;
  const next = new Image();
  image = next;
  next.alt = frame.name;
  next.draggable = false;
  next.onload = () => viewer.input('ready', frame.revision);
  next.onerror = () => {
    if (image !== next) return;
    next.remove();
    status.textContent = frame.decodeError;
    status.hidden = false;
    viewer.input('ready', frame.revision);
  };
  next.src = frame.source;
  surface.append(next);
});
surface.addEventListener('click', (event) => {
  if (event.button === 0) viewer.input('close');
});
imageWheel(surface, (direction) => viewer.input(direction));
window.addEventListener('keydown', (event) => {
  if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  if (event.key === 'Escape') viewer.input('close');
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    viewer.input(event.key === 'ArrowLeft' ? -1 : 1);
  }
});
