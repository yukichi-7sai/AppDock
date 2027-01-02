import { hostText } from '../../../shared/i18n';
import type { ImageAiConnection } from '../../../shared/image-ai';
import { ComfyUiAdapter } from './comfyui-adapter';
import { OpenAiImageAdapter, type ImageAdapter } from './image-ai-adapter';

export function imageAdapterResolver(
  fetcher?: typeof fetch,
  adapters: ImageAdapter[] = [new OpenAiImageAdapter(fetcher), new ComfyUiAdapter(fetcher)],
) {
  const byProtocol = new Map(adapters.map((adapter) => [adapter.protocol, adapter]));
  return (connection: ImageAiConnection) => {
    const adapter = byProtocol.get(connection.adapter?.id ?? connection.protocol);
    if (!adapter || (adapter.schemaVersion ?? 1) !== (connection.adapter?.schemaVersion ?? 1))
      throw Error(hostText('settings.generation.adapterUnsupported'));
    return adapter;
  };
}
