import { app, session, WebContentsView } from 'electron';
import type { SpaceEntry, SpaceEntryDetails } from '../../../shared/space';
import { canPreviewSpaceVideo } from '../../../shared/space-extensions';
import { ImageFileSources } from '../../core/media/image-file-source';
import type { SpaceFiles } from './space-files';
import { openSpaceVideo, readSpaceVideoHeader } from './space-video-file';

import { incompleteSpaceMetadata } from './space-metadata-cache';

const origin = 'https://appdock-video-metadata.invalid/';
const sources = new ImageFileSources(origin);
type Values = { duration?: number; width: number; height: number };
type Worker = {
  view: WebContentsView;
  ready: Promise<void>;
  signal: AbortSignal;
  close(): void;
};
let worker: Worker | undefined;
let registered = false;
let stopped = false;

function metadataWorker() {
  if (stopped) throw Error('Video metadata service closed');
  if (worker) return worker;
  const isolated = session.fromPartition('appdock-video-metadata', { cache: false });
  if (!registered) {
    isolated.protocol.handle('https', (request) => sources.response(request));
    isolated.setPermissionCheckHandler(() => false);
    isolated.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
    app.once('before-quit', () => {
      stopped = true;
      worker?.close();
    });
    registered = true;
  }
  const view = new WebContentsView({
    webPreferences: {
      session: isolated,
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  const contents = view.webContents;
  const lifetime = new AbortController();
  const close = () => {
    if (worker?.view === view) worker = undefined;
    lifetime.abort(Error('Video metadata renderer closed'));
    if (!contents.isDestroyed()) contents.close();
  };
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => event.preventDefault());
  contents.once('render-process-gone', close);
  contents.once('destroyed', close);
  const ready = contents
    .loadURL(
      'data:text/html,' +
        encodeURIComponent(
          `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src ${origin}"><title>AppDock Video Metadata</title>`,
        ),
    )
    .catch((error) => {
      close();
      throw error;
    });
  return (worker = { view, ready, signal: lifetime.signal, close });
}

// The element has no UI or playback. Each URL identifies an independent read in the same worker.
const readMetadata = `(url) => new Promise((resolve) => {
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  const finish = (value) => {
    document.removeEventListener(url, cancel);
    video.onloadedmetadata = video.onerror = null;
    video.removeAttribute('src');
    video.load();
    resolve(value);
  };
  const cancel = () => finish(null);
  document.addEventListener(url, cancel, { once: true });
  video.onloadedmetadata = () => {
    const duration = video.duration * 1000;
    finish({
      duration: Number.isFinite(duration) && duration >= 0 ? duration : undefined,
      width: video.videoWidth,
      height: video.videoHeight,
    });
  };
  video.onerror = cancel;
  video.src = url;
})`;

async function probe(url: string, signal: AbortSignal): Promise<Values | null> {
  const { view, ready, signal: lifetime } = metadataWorker();
  const contents = view.webContents;
  const active = AbortSignal.any([signal, lifetime]);
  active.throwIfAborted();
  const quotedUrl = JSON.stringify(url);
  let reading = false;
  let abort!: () => void;
  const interrupted = new Promise<never>((_resolve, reject) => {
    abort = () => {
      if (reading && !contents.isDestroyed() && !lifetime.aborted)
        void contents
          .executeJavaScript(`document.dispatchEvent(new Event(${quotedUrl}))`)
          .catch(() => {});
      reject(active.reason);
    };
    active.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([
      (async () => {
        await ready;
        active.throwIfAborted();
        reading = true;
        return contents.executeJavaScript(
          `(${readMetadata})(${quotedUrl})`,
        ) as Promise<Values | null>;
      })(),
      interrupted,
    ]);
  } finally {
    active.removeEventListener('abort', abort);
  }
}

export async function inspectSpaceVideo(
  files: SpaceFiles,
  entry: SpaceEntry,
  signal: AbortSignal,
): Promise<SpaceEntryDetails> {
  if (!canPreviewSpaceVideo(entry.name)) {
    const tracks = await readSpaceVideoHeader(files, entry, () => !signal.aborted);
    signal.throwIfAborted();
    return tracks.video
      ? { state: 'ready', ...tracks.metadata }
      : { state: 'ready', ...tracks.metadata, dimensionsNotApplicable: true };
  }
  const source = await openSpaceVideo(files, entry, () => !signal.aborted, sources);
  try {
    signal.throwIfAborted();
    const values = await probe(source.url, signal);
    await files.verify(entry);
    signal.throwIfAborted();
    const details = { ...source.metadata, duration: values?.duration };

    const dimensions =
      values && values.width > 0 && values.height > 0
        ? { width: values.width, height: values.height }
        : {};
    const result: SpaceEntryDetails = source.hasVideo
      ? { state: 'ready', ...details, ...dimensions }
      : { state: 'ready', ...details, dimensionsNotApplicable: true };
    if (values?.duration === undefined || (source.hasVideo && !dimensions.width))
      incompleteSpaceMetadata.add(result);
    return result;
  } finally {
    await source.close();
  }
}
