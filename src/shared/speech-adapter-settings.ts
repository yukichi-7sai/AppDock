import { generationAdapterDescriptor } from './generation-adapter-settings';
import type { TtsSettings } from './tts';
import type { GenerationAdapterSelection } from './generation-presets';
export function speechAdapterDescriptor(selection?: GenerationAdapterSelection) {
  return generationAdapterDescriptor('speech', selection);
}
export function availableSpeechCatalog(settings: TtsSettings, kind: 'models' | 'voices') {
  return speechAdapterDescriptor(settings.adapter)?.speech?.canList(settings, kind) ?? false;
}
