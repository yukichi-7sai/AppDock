export const managementCommandDragType = 'application/x-appdock-management-command';

export function setManagementCommandDragImage(transfer: DataTransfer, title: string): void {
  const preview = document.createElement('div');
  preview.className = 'command-center-drag-image';
  preview.setAttribute('aria-hidden', 'true');
  preview.textContent = title;
  document.body.append(preview);
  transfer.setDragImage(preview, 0, 0);
  // Chromium captures the element after dragstart, before the next repaint.
  requestAnimationFrame(() => preview.remove());
}
