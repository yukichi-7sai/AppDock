import { codeSuffixes, markdownSuffixes } from '../space-text-formats';
import { audioExtensions } from '../audio-formats';
import {
  canPreviewSpaceVideo,
  spaceImageExtensions,
  spaceVideoExtensions,
} from '../space-extensions';
import type { HostTextKey } from '../i18n';
import type { IconName } from '../ui-icon-name';
import { spaceGenerationKinds } from '../space-generation';

export interface ExtensionSetting {
  id: string;
  labelKey: HostTextKey;
  defaultValue: boolean;
}

export const htmlExternalResourcesSetting = {
  id: 'external-https-resources',
  labelKey: 'spaceExtensions.htmlExternalResources',
  defaultValue: false,
} as const satisfies ExtensionSetting;

export interface CorePluginExtension {
  id: string;
  nameKey: HostTextKey;
  descriptionKey: HostTextKey;
  defaultEnabled: boolean;
  unavailableReason?: HostTextKey;
  kinds: readonly ('panel' | 'folder' | SpaceAssociationKind)[];
  icon: IconName;
  fileExtensions?: readonly string[];
  thumbnail?: { extensions: readonly string[]; version: number };
  settings?: { labelKey: HostTextKey; fields: readonly ExtensionSetting[] };
}

export type SpaceExtensionRow = Omit<CorePluginExtension, 'defaultEnabled'> & {
  enabled: boolean;
  disabledSuffixes: readonly string[];
  disabledThumbnailSuffixes: readonly string[];
  settingValues?: Readonly<Record<string, boolean>>;
};

export type SpaceAssociationKind = 'file' | 'thumbnail';
export function associationSuffixes(row: Omit<CorePluginExtension, 'defaultEnabled'>, kind: SpaceAssociationKind) {
  if (!row.kinds.includes(kind)) return [];
  return (kind === 'file' ? row.fileExtensions : row.thumbnail?.extensions) ?? [];
}
export function disabledAssociationSuffixes(row: SpaceExtensionRow, kind: SpaceAssociationKind) {
  return kind === 'file' ? row.disabledSuffixes : row.disabledThumbnailSuffixes;
}
export function associationEnabled(row: SpaceExtensionRow, kind: SpaceAssociationKind, suffix: string) {
  return row.enabled && associationSuffixes(row, kind).includes(suffix) &&
    !disabledAssociationSuffixes(row, kind).includes(suffix);
}

export const validSpaceExtensionId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-z][a-z0-9-]*$/.test(id);

export const validSpaceExtensionOrder = (order: unknown): order is string[] =>
  Array.isArray(order) &&
  new Set(order).size === order.length &&
  Array.from(order).every(validSpaceExtensionId);

export const spaceExtensionCatalog = {
  generation: {
    id: 'generation',
    kinds: ['panel'],
    icon: 'bolt',
    nameKey: 'spaceExtensions.generation',
    descriptionKey: 'spaceExtensions.generationHint',
    settings: {
      labelKey: 'spaceExtensions.generationKinds',
      fields: spaceGenerationKinds.map((id) => ({
        id, labelKey: `spaceGeneration.${id}` as const, defaultValue: true,
      })),
    },
    defaultEnabled: true,
  },
  'image-preview': {
    id: 'image-preview',
    kinds: ['file'],
    icon: 'image',
    fileExtensions: spaceImageExtensions,
    nameKey: 'spaceExtensions.image',
    descriptionKey: 'spaceExtensions.imageHint',
    defaultEnabled: true,
  },
  'audio-preview': {
    id: 'audio-preview',
    kinds: ['file'],
    icon: 'music',
    fileExtensions: audioExtensions.filter((suffix) => !spaceVideoExtensions.includes(suffix)),
    nameKey: 'spaceExtensions.audio',
    descriptionKey: 'spaceExtensions.audioHint',
    defaultEnabled: true,
  },
  'video-preview': {
    id: 'video-preview',
    kinds: ['file'],
    icon: 'video',
    fileExtensions: spaceVideoExtensions.filter((suffix) => canPreviewSpaceVideo('.' + suffix)),
    nameKey: 'spaceExtensions.video',
    descriptionKey: 'spaceExtensions.videoHint',
    defaultEnabled: true,
  },
  'html-preview': {
    id: 'html-preview',
    kinds: ['file'],
    icon: 'globe',
    fileExtensions: ['html', 'htm'],
    nameKey: 'spaceExtensions.html',
    descriptionKey: 'spaceExtensions.htmlHint',
    settings: {
      labelKey: 'spaceExtensions.htmlResourceLoading',
      fields: [htmlExternalResourcesSetting],
    },
    defaultEnabled: true,
  },
  'markdown-preview': {
    id: 'markdown-preview',
    kinds: ['file'],
    icon: 'markdown',
    fileExtensions: markdownSuffixes,
    nameKey: 'spaceExtensions.markdown',
    descriptionKey: 'spaceExtensions.markdownHint',
    defaultEnabled: true,
  },
  'code-preview': {
    id: 'code-preview',
    kinds: ['file'],
    icon: 'braces',
    fileExtensions: codeSuffixes,
    nameKey: 'spaceExtensions.code',
    descriptionKey: 'spaceExtensions.codeHint',
    defaultEnabled: true,
  },
  'image-thumbnail': {
    id: 'image-thumbnail',
    kinds: ['thumbnail'],
    icon: 'image',
    thumbnail: { extensions: spaceImageExtensions, version: 1 },
    nameKey: 'spaceExtensions.imageThumbnail',
    descriptionKey: 'spaceExtensions.imageThumbnailHint',
    defaultEnabled: true,
  },
} as const satisfies Record<string, CorePluginExtension>;
