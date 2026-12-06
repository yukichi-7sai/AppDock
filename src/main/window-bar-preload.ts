import { contextBridge, ipcRenderer } from 'electron';
import type { TitlebarApi, WindowBarApi, WindowBarRegion } from '../shared/window-bars';
const subscribe = <T>(channel: string, callback: (value: T) => void) => {
  const listener = (_: Electron.IpcRendererEvent, value: T) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};
const api = (region: WindowBarRegion): WindowBarApi => ({
  connect: () => ipcRenderer.invoke('window-bar:connect', region),
  ready: (session) => ipcRenderer.invoke('window-bar:ready', region, session),
  invoke: (request) => ipcRenderer.invoke('window-bar:invoke', region, request),
  onChanged: (callback) => subscribe('window-bar:' + region + ':changed', callback),
  onFocus: (callback) => subscribe('window-bar:' + region + ':focus', callback),
});
contextBridge.exposeInMainWorld('appdockBars', {
  titlebar: {
    ...api('titlebar'),
    asset: (id) => ipcRenderer.invoke('window-bar:asset', id),
    menu: (request) => ipcRenderer.invoke('window-bar:menu', request),
    onMenuChanged: (callback) => subscribe('window-bar:titlebar:menu-changed', callback),
  } satisfies TitlebarApi,
  statusbar: api('statusbar'),
});
