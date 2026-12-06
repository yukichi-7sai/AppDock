import { contextBridge, ipcRenderer } from 'electron';
import type { InputPaletteApi, InputPopupDirection } from '../shared/input-palette';

let navigate: Parameters<InputPaletteApi['navigate']>[0] | undefined;
ipcRenderer.on(
  'input-palette:navigate',
  (_event, session: string, view: number, direction: InputPopupDirection) => {
    let target: string | undefined;
    try {
      const choice = navigate?.(session, view, direction);
      if (typeof choice === 'string') target = choice;
    } finally {
      ipcRenderer.send('input-palette:navigate-to', session, view, target);
    }
  },
);

const api: InputPaletteApi = {
  resize: (session, view, phase, x, y) =>
    ipcRenderer.send('input-palette:resize', session, view, phase, x, y),
  ready: (session, view) => ipcRenderer.send('input-palette:ready', session, view),
  models: (callback) => {
    ipcRenderer.on('input-palette:model', (_e, model) => callback(model));
    ipcRenderer.send('input-palette:connect');
  },
  choose: (session, view, index) => ipcRenderer.send('input-palette:choose', session, view, index),
  manage: (session, view) => ipcRenderer.send('input-palette:manage', session, view),
  scroll: (session, view, top) => ipcRenderer.send('input-palette:scroll', session, view, top),
  captureView: (callback) =>
    ipcRenderer.on('input-palette:capture-view', (_e, session: string, view: number) =>
      callback(session, view),
    ),
  viewState: (session, view, top) =>
    ipcRenderer.send('input-palette:view-state', session, view, top),
  selected: (callback) =>
    ipcRenderer.on('input-palette:selected', (_e, session: string, view: number, index: number) =>
      callback(session, view, index),
    ),
  navigate: (callback) => {
    navigate = callback;
  },
  close: (session, view) => ipcRenderer.send('input-palette:close', session, view),
};
contextBridge.exposeInMainWorld('inputPalette', api);
