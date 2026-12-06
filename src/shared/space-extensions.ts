import type { SpaceExtensionRow } from './core-plugins/space-extensions';
import type { SpaceEntry } from './space';
import type { SpaceRectangle } from './space-page';

export type DropItemKind = 'file' | 'folder';
export const spaceImageExtensions = ['png', 'jpg', 'jpeg', 'webp', 'svg', 'bmp', 'gif'];
export const spaceFileSuffix = (name: string) => /\.([^.\\/]+)$/.exec(name)?.[1].toLowerCase() ?? '';
export const isGifName = (name: string) => /\.gif$/i.test(name);
export const isSpaceHtmlName = (name: string) => /\.html?$/i.test(name);
export const spaceHtmlPreviewPath = '/space-html/';
export function spaceHtmlPreviewUrl(value: string) {
  const url = URL.parse(value);
  return url?.protocol === 'appdock:' &&
    url.host === 'host' &&
    !url.username &&
    !url.password &&
    url.pathname.startsWith(spaceHtmlPreviewPath)
    ? url
    : undefined;
}
const mp4Video = { container: 'mp4', previewMime: 'video/mp4' } as const;
const spaceVideoFormats = {
  mp4: mp4Video,
  webm: { container: 'webm', previewMime: 'video/webm' },
  m4v: mp4Video,
  mov: { container: 'quicktime', previewMime: undefined },
  mkv: { container: 'matroska', previewMime: undefined },
} as const;
export const spaceVideoExtensions = Object.keys(spaceVideoFormats);
export function spaceVideoFormat(name: string) {
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase();
  return extension && Object.hasOwn(spaceVideoFormats, extension)
    ? spaceVideoFormats[extension as keyof typeof spaceVideoFormats]
    : undefined;
}
export const isVideoName = (name: string) => !!spaceVideoFormat(name);
export const canPreviewSpaceVideo = (name: string) => !!spaceVideoFormat(name)?.previewMime;
export interface ExtensionCall {
  operation: string;
  entry?: Pick<SpaceEntry, 'rootId' | 'key' | 'generation'>;
  token?: string;
  index?: number;
  input?: unknown;
}
export interface ExtensionDropTarget {
  id: string;
  token: string;
  kinds: readonly DropItemKind[];
}
export interface SpaceDropZone {
  token: string;
  bounds: SpaceRectangle;
}
export interface ExtensionSnapshot extends SpaceExtensionRow {
  previewRank: number;
  lease?: string;
  data?: unknown;
  targets: ExtensionDropTarget[];
}
export interface SpaceAudioModel {
  token: string;
  file: string;
  generation: string;
  source?: string;
  persistent: boolean;
  start: boolean;
}
export interface SpaceVideoModel {
  token: string;
  stopVersion: number;
}
