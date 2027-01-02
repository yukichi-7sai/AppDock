import { BrowserWindow, screen } from 'electron';
import path from 'node:path';
import type { SpaceEntry } from '../../../shared/space';
import { hostText } from '../../../shared/i18n';
import { appearanceArguments, registerAppearance } from '../../core/workspace/appearance-host';

interface ViewerOptions {
  entries: SpaceEntry[];
  index: number;
  read(entry: SpaceEntry): Promise<string | undefined>;
  select(entry: SpaceEntry): void;
  preparing(value: boolean): void;
  diagnostic(error: unknown): void;
}

export type ShowSpaceImages = (options: ViewerOptions) => {
  closed: Promise<number>;
  close(): void;
};

export function showSpaceImages(
  parent: BrowserWindow,
  options: ViewerOptions,
): ReturnType<ShowSpaceImages> {
  const { bounds } = screen.getDisplayMatching(parent.getBounds());
  const window = new BrowserWindow({
    ...bounds,
    parent,
    modal: true,
    frame: false,
    fullscreen: true,
    show: false,
    autoHideMenuBar: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, '../../space-image-preload.js'),
      additionalArguments: appearanceArguments(),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  const contents = window.webContents;
  const url = 'appdock://host/space-image.html';
  const errorText = hostText('space.error.preview');
  let index = options.index;
  let revision = 0;
  const close = () => {
    if (!window.isDestroyed()) window.destroy();
  };
  const update = async () => {
    const current = ++revision;
    const entry = options.entries[index];
    options.preparing(true);
    const send = (source?: string, error?: string) => {
      if (current === revision && !window.isDestroyed())
        contents.send('space-image:frame', {
          revision: current,
          name: entry.name,
          source,
          error,
          decodeError: errorText,
        });
    };
    send();
    try {
      const source = await options.read(entry);
      send(source, source ? undefined : errorText);
    } catch (error) {
      if (current === revision) options.diagnostic(error);
      send(undefined, errorText);
    }
  };
  contents.ipc.on('space-image:input', (event, input, frame) => {
    if (event.senderFrame !== contents.mainFrame || event.senderFrame.url !== url) return;
    if (input === 'close') return close();
    if (input === 'ready' && frame === revision) return options.preparing(false);
    if (input !== 1 && input !== -1) return;
    const next = index + input;
    if (!options.entries[next]) return;
    index = next;
    options.select(options.entries[index]);
    void update();
  });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.once('render-process-gone', close);
  registerAppearance(contents, url);
  window.setMenu(null);
  window.setAlwaysOnTop(true, 'pop-up-menu');
  parent.on('hide', close);
  parent.on('minimize', close);
  const closed = new Promise<number>((resolve, reject) => {
    window.once('closed', () => {
      revision++;
      parent.off('hide', close);
      parent.off('minimize', close);
      resolve(index);
    });
    void window
      .loadURL(url)
      .then(() => {
        if (window.isDestroyed()) return;
        window.show();
        window.focus();
        void update();
      })
      .catch((error) => {
        reject(error);
        close();
      });
  });
  return { closed, close };
}
