import { AiService } from './ai-service';
import { imageAdapterResolver } from './image-adapters';
import { ImageSettingsPreview } from './image-settings-preview';
import { playTtsWave } from './tts-player';
import { TtsService } from './tts-service';

export function startGenerationAi(options: {
  text: Omit<ConstructorParameters<typeof AiService>[0], 'fetcher'>;
  speech: Omit<ConstructorParameters<typeof TtsService>[0], 'fetcher' | 'play'>;
  imageConfiguration: ConstructorParameters<typeof ImageSettingsPreview>[0];
  decode: ConstructorParameters<typeof ImageSettingsPreview>[1];
  fetcher: typeof fetch;
}) {
  const { fetcher } = options;
  return {
    ai: new AiService({ ...options.text, fetcher }),
    tts: new TtsService({ ...options.speech, fetcher, play: playTtsWave }),
    imageAdapter: imageAdapterResolver(fetcher),
    imagePreview: new ImageSettingsPreview(options.imageConfiguration, options.decode,
      (url, init) => fetcher(url, { ...init, cache: 'no-store' })),
  };
}

export type GenerationAi = ReturnType<typeof startGenerationAi>;
