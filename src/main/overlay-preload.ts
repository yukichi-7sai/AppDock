import { contextBridge, ipcRenderer } from 'electron';
import type { WorkspaceOverlayApi, RibbonGroupModel, TitlebarMenuModel } from '../shared/overlays';
const api: WorkspaceOverlayApi = {
  asset: (id) => ipcRenderer.invoke('overlay:asset', id),

  connect: () => ipcRenderer.invoke('overlay:connect'),
  ready: (session, options) => ipcRenderer.invoke('overlay:ready', session, options),
  act: (action) => ipcRenderer.invoke('overlay:act', action),
  onChanged: (callback) => {
    const handler = (_: Electron.IpcRendererEvent, model: RibbonGroupModel | TitlebarMenuModel) =>
      callback(model);
    ipcRenderer.on('overlay:changed', handler);
    return () => ipcRenderer.removeListener('overlay:changed', handler);
  },
  onSuspended: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('overlay:suspended', handler);
    return () => ipcRenderer.removeListener('overlay:suspended', handler);
  },
};
contextBridge.exposeInMainWorld('appdockOverlay', api);
