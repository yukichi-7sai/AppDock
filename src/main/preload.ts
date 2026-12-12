import { contextBridge, ipcRenderer } from 'electron';
import type { DockApi } from '../shared/contracts';
import type {
  OperationFeedbackEvent,
  OperationFeedbackResponse,
} from '../shared/operation-feedback';
const feedbackListeners = new Set<(event: OperationFeedbackEvent) => void>();
const emitFeedback = (event: OperationFeedbackEvent) => {
  for (const listener of feedbackListeners) {
    try {
      listener(event);
    } catch {
      /* A view must not change the operation outcome. */
    }
  }
};
async function invokeWithFeedback(channel: string, ...args: unknown[]) {
  const id = crypto.randomUUID();
  emitFeedback({ id, phase: 'started' });
  let feedback: OperationFeedbackResponse['feedback'];
  try {
    const reply: OperationFeedbackResponse = await ipcRenderer.invoke(channel, ...args);
    feedback = reply.feedback;
    return reply.value;
  } finally {
    emitFeedback({ id, phase: 'settled', feedback });
  }
}
let globalShortcutOwnership = new Set<string>(ipcRenderer.sendSync('dock:shortcutOwnership:get'));
ipcRenderer.on(
  'dock:shortcutOwnership',
  (_event, value: { generation: number; keys: string[] }) => {
    globalShortcutOwnership = new Set(value.keys);
    ipcRenderer.send('dock:shortcutOwnership:ack', value.generation);
  },
);
const api: DockApi = {
  onOperationFeedback: (callback) => {
    feedbackListeners.add(callback);
    return () => {
      feedbackListeners.delete(callback);
    };
  },
  onOverlayState: (callback) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      state: import('../shared/contracts').HostSnapshot['overlay'],
    ) => callback(state);
    ipcRenderer.on('dock:overlayState', listener);
    return () => ipcRenderer.removeListener('dock:overlayState', listener);
  },
  overlayViewport: (bounds) => ipcRenderer.invoke('dock:overlayViewport', bounds),

  settingAssets: {
    pickImage: () => ipcRenderer.invoke('dock:settingAssets:pickImage'),
    previewImage: (image) => ipcRenderer.invoke('dock:settingAssets:previewImage', image),
  },

  gesturePractice: {
    region: (token, kind, bounds) => ipcRenderer.invoke('dock:gesturePractice:region', token, kind, bounds),
    onUpdate: (callback) => {
      const listener = (_: Electron.IpcRendererEvent, notice: import('../shared/gesture-practice').GesturePracticeEvent) => callback(notice);
      ipcRenderer.on('dock:gesturePractice:update', listener);
      return () => ipcRenderer.removeListener('dock:gesturePractice:update', listener);
    },
  },
  gestureIndicators: {
    list: () => ipcRenderer.invoke('dock:gestureIndicators:list'),
    reload: () => ipcRenderer.invoke('dock:gestureIndicators:reload'),
    report: (id) => {
      void ipcRenderer.invoke('dock:gestureIndicators:report', id).catch(() => {});
    },
    onChanged: (callback) => {
      const listener = () => callback();
      ipcRenderer.on('dock:gestureIndicators:changed', listener);
      return () => ipcRenderer.removeListener('dock:gestureIndicators:changed', listener);
    },
  },
  settingsPage: {
    navigate: (id, request) => ipcRenderer.invoke('dock:settingsPage:navigate', id, request),
    index: () => ipcRenderer.invoke('dock:settingsPage:index'),
    open: (request) => ipcRenderer.invoke('dock:settingsPage:open', request),
    get: async (id) => {
      const model = await ipcRenderer.invoke('dock:settingsPage:get', id);
      // Viewport width belongs to this document. Keep explicit model reads current
      // without sending resize events through the settings edit queue.
      model.content.hostWidth = window.innerWidth;
      return model;
    },
    acknowledge: (id, revision) => ipcRenderer.invoke('dock:settingsPage:ack', id, revision),
    act: (id, action) =>
      invokeWithFeedback('dock:settingsPage:act', id, action) as ReturnType<
        DockApi['settingsPage']['act']
      >,
    input: (id, request) => ipcRenderer.invoke('dock:settingsPage:input', id, request),
    palette: (id, request) => ipcRenderer.invoke('dock:settingsPage:palette', id, request),
    previewImage: (id, request) =>
      ipcRenderer.invoke('dock:settingsPage:previewImage', id, request),
    close: (id) => ipcRenderer.invoke('dock:settingsPage:close', id),
    onChanged: (callback) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        connection: import('../shared/settings-page').SettingsPageConnection,
      ) => callback(connection);
      ipcRenderer.on('dock:settingsPage:changed', listener);
      return () => ipcRenderer.removeListener('dock:settingsPage:changed', listener);
    },
  },
  settingsEditing: () => ipcRenderer.invoke('dock:settingsEditing'),
  settingsEditingMetadata: () => ipcRenderer.invoke('dock:settingsEditingMetadata'),
  flushSettings: () => ipcRenderer.invoke('dock:flushSettings'),
  onSettingsSidebarWidth: (callback) => {
    const listener = (_: Electron.IpcRendererEvent, width: number) => callback(width);
    ipcRenderer.on('dock:settingsSidebarWidth', listener);
    return () => ipcRenderer.removeListener('dock:settingsSidebarWidth', listener);
  },
  editSettings: (request) => ipcRenderer.invoke('dock:editSettings', request),
  onSettingsEditingChanged: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('dock:settingsEditingChanged', handler);
    return () => ipcRenderer.removeListener('dock:settingsEditingChanged', handler);
  },
  pages: {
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
  },
  onPaletteExecuted: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('dock:paletteExecuted', handler);
    return () => ipcRenderer.removeListener('dock:paletteExecuted', handler);
  },
  focusRibbon: (edge) => ipcRenderer.invoke('dock:focusRibbon', edge),
  onRibbonFocusHost: (callback) => {
    const handler = (_: Electron.IpcRendererEvent, edge: 'before' | 'after') => callback(edge);
    ipcRenderer.on('dock:ribbonFocusHost', handler);
    return () => ipcRenderer.removeListener('dock:ribbonFocusHost', handler);
  },
  navigate: (route, restore) => ipcRenderer.invoke('dock:navigate', route, restore),
  ribbonViewport: (bounds) => ipcRenderer.invoke('dock:ribbonViewport', bounds),
  automation: (action) =>
    invokeWithFeedback('dock:automation', action) as ReturnType<DockApi['automation']>,
  refreshLaunchState: () => ipcRenderer.invoke('dock:refreshLaunchState'),
  settingsInputsFlushed: (id) => ipcRenderer.invoke('dock:settingsInputsFlushed', id),
  onFlushSettingsInputs: (callback) => {
    const listener = (_: Electron.IpcRendererEvent, id: string) => callback(id);
    ipcRenderer.on('dock:flushSettingsInputs', listener);
    return () => ipcRenderer.removeListener('dock:flushSettingsInputs', listener);
  },

  webNavigate: (id, action) => ipcRenderer.invoke('dock:webNavigate', id, action),
  cancelUpdates: () => ipcRenderer.invoke('dock:cancelUpdates'),
  onAppletPage: (callback) => {
    const handler = (_: Electron.IpcRendererEvent, key: string | null) => callback(key);
    ipcRenderer.on('dock:appletPage', handler);
    return () => ipcRenderer.removeListener('dock:appletPage', handler);
  },
  openAppletPage: (extensionId, pageId, navigationRequest) =>
    ipcRenderer.invoke('dock:openAppletPage', extensionId, pageId, navigationRequest),
  pageViewport: (key, bounds) => ipcRenderer.invoke('dock:pageViewport', key, bounds),
  chooseDirectory: (options) => ipcRenderer.invoke('dock:chooseDirectory', options),
  checkUpdates: (id) =>
    invokeWithFeedback('dock:checkUpdates', id) as ReturnType<DockApi['checkUpdates']>,
  checkAllUpdates: () =>
    invokeWithFeedback('dock:checkAllUpdates') as ReturnType<DockApi['checkAllUpdates']>,
  installUpdates: (target) =>
    invokeWithFeedback('dock:installUpdates', target) as ReturnType<DockApi['installUpdates']>,
  openReleases: (id) => ipcRenderer.invoke('dock:openReleases', id),
  startExtensionNow: (id) => ipcRenderer.invoke('dock:startExtensionNow', id),
  acceptLocalShortcut: (keys, code) => ipcRenderer.sendSync('dock:acceptLocalShortcut', keys, code),
  onLocalShortcutFailed: (callback) => {
    const receive = () => callback();
    ipcRenderer.on('dock:localShortcutFailed', receive);
    return () => ipcRenderer.removeListener('dock:localShortcutFailed', receive);
  },
  dispatchShortcut: (key) => ipcRenderer.invoke('dock:dispatchShortcut', key),
  retryGlobalHotKeys: () => ipcRenderer.invoke('dock:retryGlobalHotKeys'),
  setShortcutRecording: (recording) => ipcRenderer.invoke('dock:setShortcutRecording', recording),
  setShortcutCapture: (request) => ipcRenderer.invoke('dock:setShortcutCapture', request),
  ownsGlobalShortcut: (key) => globalShortcutOwnership.has(key),
  onShortcutCaptured: (callback) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      value: { token: string; key: string; sequence: number },
    ) => callback(value);
    ipcRenderer.on('dock:shortcutCaptured', listener);
    return () => {
      ipcRenderer.removeListener('dock:shortcutCaptured', listener);
    };
  },
  onHostCommand: (callback) => {
    const handler = (_: Electron.IpcRendererEvent, id: string) => callback(id);
    ipcRenderer.on('dock:hostCommand', handler);
    return () => ipcRenderer.removeListener('dock:hostCommand', handler);
  },
  snapshot: (afterRevision?: number) => ipcRenderer.invoke('dock:snapshot', afterRevision),
  hostUiRendered: () => ipcRenderer.invoke('dock:hostUiRendered'),
  saveSettings: (value, revision) => ipcRenderer.invoke('dock:saveSettings', value, revision),
  restoreSettingsBackup: (revision) => ipcRenderer.invoke('dock:restoreSettingsBackup', revision),
  setPinnedCommands: (ids) => ipcRenderer.invoke('dock:setPinnedCommands', ids),
  openCommandPalette: (request) => ipcRenderer.invoke('dock:openCommandPalette', request),
  cancelCommandPalette: (requestId) => ipcRenderer.invoke('dock:cancelCommandPalette', requestId),
  toggleExtension: (id, enabled) => ipcRenderer.invoke('dock:toggleExtension', id, enabled),
  restartExtension: (id) => invokeWithFeedback('dock:restartExtension', id) as Promise<void>,
  executeCommand: (id) => invokeWithFeedback('dock:executeCommand', id),
  openPath: (kind) => ipcRenderer.invoke('dock:openPath', kind),
  windowAction: (action) => ipcRenderer.invoke('dock:windowAction', action),
  barViewport: (region, bounds) => ipcRenderer.invoke('dock:barViewport', region, bounds),
  focusBar: (region, edge) => ipcRenderer.invoke('dock:focusBar', region, edge),
  onChanged: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('dock:changed', handler);
    return () => ipcRenderer.removeListener('dock:changed', handler);
  },
};
contextBridge.exposeInMainWorld('dock', api);
