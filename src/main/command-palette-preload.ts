import { contextBridge, ipcRenderer } from 'electron';
import type { CommandPaletteViewApi, CommandPaletteModel } from '../shared/overlays';
const api: CommandPaletteViewApi = {
  connect: () => ipcRenderer.invoke('palette:connect'),
  ready: (sessionId, modelId) => ipcRenderer.invoke('palette:ready', sessionId, { modelId }),
  measure: (sessionId, card) => ipcRenderer.invoke('palette:measure', sessionId, card),
  act: (action) => ipcRenderer.invoke('palette:act', action),
  onChanged: (callback) => {
    const handler = (_: Electron.IpcRendererEvent, model: CommandPaletteModel) => callback(model);
    ipcRenderer.on('palette:changed', handler);
    return () => ipcRenderer.removeListener('palette:changed', handler);
  },
  onSuspended: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('palette:suspended', handler);
    return () => ipcRenderer.removeListener('palette:suspended', handler);
  },
};
ipcRenderer.on('palette:shadow', (_event, card: Electron.Rectangle) => {
  const style = document.documentElement.style;
  for (const key of ['x', 'y', 'width', 'height'] as const)
    style.setProperty(`--card-${key}`, `${card[key]}px`);
});
contextBridge.exposeInMainWorld('appdockPalette', api);
