import { contextBridge, ipcRenderer } from 'electron';
import type { DockApi } from '../shared/contracts';

const pages: DockApi['pages'] = {
    open: (request) => ipcRenderer.invoke('dock:pages:open', request),
    get: (id) => ipcRenderer.invoke('dock:pages:get', id),
    act: async (action) => {
      const result = await ipcRenderer.invoke('dock:pages:act', action);
      return result;
    },
    close: (id) => ipcRenderer.invoke('dock:pages:close', id),
    onChanged: (callback) => {
      const handler = (
        _: Electron.IpcRendererEvent,
        model: import('../shared/host-pages').HostPageUpdate,
      ) => callback(model);
      ipcRenderer.on('dock:pages:changed', handler);
      return () => ipcRenderer.removeListener('dock:pages:changed', handler);
    },
  };
contextBridge.exposeInMainWorld('dock', {
  pages,
  chooseDirectory: (options: unknown) => ipcRenderer.invoke('space-window:choose-directory', options),
});

window.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      !['ArrowLeft', 'ArrowRight'].includes(event.key) || document.querySelector('dialog:modal')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  void ipcRenderer.invoke('space-window:history', event.key === 'ArrowLeft' ? 'back' : 'forward').catch(() => {});
}, true);
