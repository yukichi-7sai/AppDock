import { contextBridge, ipcRenderer } from 'electron';
import type { GestureIndicatorApi, GestureIndicatorFrame } from '../shared/gesture-indicator';
const api: GestureIndicatorApi = {
  templates: {
    list: () => ipcRenderer.invoke('gesture-indicator:templates'),
    report: (id) => ipcRenderer.send('gesture-indicator:template-failed', id),
    onChanged: (callback) => {
      const listener = () => callback();
      ipcRenderer.on('gesture-indicator:templates-changed', listener);
      return () => ipcRenderer.removeListener('gesture-indicator:templates-changed', listener);
    },
  },
  connect: () => ipcRenderer.invoke('gesture-indicator:connect'),
  measured: (sequence, width, height) =>
    ipcRenderer.send('gesture-indicator:measured', { sequence, width, height }),
  follow: (sequence) => ipcRenderer.send('gesture-indicator:follow', sequence),
  onChanged: (callback) => {
    const listener = (_: Electron.IpcRendererEvent, frame: GestureIndicatorFrame) =>
      callback(frame);
    ipcRenderer.on('gesture-indicator:changed', listener);
    return () => ipcRenderer.removeListener('gesture-indicator:changed', listener);
  },
};
contextBridge.exposeInMainWorld('appdockGestureIndicator', api);
