import { generationUI } from './generation';
import { imageUI } from './image';
import { audioUI } from './audio';
import { videoUI } from './video';
import { codeUI, markdownUI } from './text';
import { htmlUI } from './html';
import type { SpaceModuleUI } from './types';

export const spaceModuleUI: SpaceModuleUI[] = [
  generationUI,
  imageUI,
  audioUI,
  videoUI,
  htmlUI,
  markdownUI,
  codeUI,
];
