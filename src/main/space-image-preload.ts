import { contextBridge, ipcRenderer } from 'electron';
import type { SpaceImageViewer } from '../shared/space-image-viewer';
const viewer: SpaceImageViewer = {
  onFrame: (listener) => {
    ipcRenderer.on('space-image:frame', (_event, frame) => listener(frame));
  },
  input: (command, revision) => ipcRenderer.send('space-image:input', command, revision),
};
contextBridge.exposeInMainWorld('spaceImageViewer', viewer);
