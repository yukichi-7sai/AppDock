import { hostText } from '../../../shared/i18n';
import type { ImageAiConnection } from '../../../shared/image-ai';
import { deadline } from '../../core/runtime/deadline';
import { imageAdapterResolver } from './image-adapters';
import { imageFormat } from '../../core/media/image-format';
import {
  observeGenerationFetch,
  type GenerationRequestObserver,
} from './generation-preview-requests';

export class ImageSettingsPreview {
  private active?: { id: string; controller: AbortController };
  constructor(
    private configuration: (id: string) => Promise<{ connection: ImageAiConnection; key?: string }>,
    private decode: (bytes: Buffer, edge: number) => Promise<{ thumbnail: string }>,
    private fetcher: typeof fetch = fetch,
  ) {}

  cancel(id?: string) {
    if (id === undefined || this.active?.id === id) this.active?.controller.abort();
  }

  async generate(
    id: string,
    connectionId: string,
    prompt: string,
    observer?: GenerationRequestObserver,
  ): Promise<string[]> {
    if (!id || !connectionId || !prompt.trim()) throw Error(hostText('imageAi.invalidRequest'));
    this.cancel();
    const controller = new AbortController();
    this.active = { id, controller };
    let timedOut = false;
    let stopTimer: (() => void) | undefined;
    try {
      const { connection, key } = await this.configuration(connectionId);
      controller.signal.throwIfAborted();
      const adapter = imageAdapterResolver(observeGenerationFetch(this.fetcher, observer))(
        connection,
      );
      stopTimer = deadline(
        connection.timeoutSeconds ? connection.timeoutSeconds * 1000 : undefined,
        () => {
          timedOut = true;
          controller.abort();
        },
      );
      const images = await adapter.generate(
        connection,
        key,
        { model: connection.defaultModel, prompt, options: connection.defaults },
        controller.signal,
      );
      if (!images.length) throw Error(hostText('imageAi.invalidResponse'));
      const previews: string[] = [];
      for (const image of images) {
        controller.signal.throwIfAborted();
        try {
          if (`image/${imageFormat(image.bytes)}` !== image.mimeType) throw Error();
          previews.push((await this.decode(image.bytes, 1024)).thumbnail);
        } catch {
          throw Error(hostText('imageAi.invalidResponse'));
        }
      }
      controller.signal.throwIfAborted();
      return previews;
    } catch (error) {
      if (timedOut) throw Error(hostText('imageAi.timeout'));
      if (controller.signal.aborted) return [];
      throw error;
    } finally {
      stopTimer?.();
      if (this.active?.controller === controller) this.active = undefined;
    }
  }
}
