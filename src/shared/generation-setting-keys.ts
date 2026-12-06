import type { GenerationPresetKind } from './generation-presets';

export const generationSettingKeys = {
  text: 'ai',
  image: 'imageAi',
  speech: 'tts',
} as const satisfies Record<GenerationPresetKind, string>;

const generationPageKinds = {
  ai: 'text',
  'image-ai': 'image',
  tts: 'speech',
} as const;

export function generationSettingKind(pageId: string): GenerationPresetKind | undefined {
  if (!Object.hasOwn(generationPageKinds, pageId)) return undefined;
  return generationPageKinds[pageId as keyof typeof generationPageKinds];
}
