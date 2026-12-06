import { spaceExtensionCatalog } from '../../../shared/core-plugins/space-extensions';
import { generationPanel } from './generation';
import { imagePreview, imageThumbnail } from './image';
import { audioPreview } from './audio';
import { videoPreview } from './video';
import { textPreview } from './text';
import { htmlPreview } from './html';
import type { ExtensionDefinition } from './registry';

const implementations = {
  generation: generationPanel,
  'image-preview': imagePreview,
  'image-thumbnail': imageThumbnail,
  'audio-preview': audioPreview,
  'video-preview': videoPreview,
  'html-preview': htmlPreview,
  'markdown-preview': textPreview('markdown-preview'),
  'code-preview': textPreview('code-preview'),
} satisfies Record<keyof typeof spaceExtensionCatalog, ExtensionDefinition>;

export const spaceExtensions = Object.values(spaceExtensionCatalog).map(
  ({ id }) => implementations[id],
);
