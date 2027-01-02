import { randomUUID, randomInt } from 'node:crypto';
import { httpFetch, logHttpJsonError } from '../../core/runtime/http-client';
import {
  ImageAiError,
  imageFail,
  type ImageAdapter,
  type ImageAdapterImage,
  type ImageAdapterContext,
  type ImageAdapterRequest,
} from './image-ai-adapter';
import { parseComfySettings, validateComfyWorkflow } from '../../../shared/comfyui';
import { comfyuiSchema } from '../../../shared/generation-adapters/comfyui';
import type { ImageAiConnection } from '../../../shared/image-ai';

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const wait = (signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, 1000);
    signal.addEventListener('abort', abort, { once: true });
  });
const safeName = (value: unknown): value is string =>
  typeof value === 'string' && !!value && !/[\\/\0]/.test(value) && !['.', '..'].includes(value);
const safeFolder = (value: unknown): value is string =>
  typeof value === 'string' &&
  !/[\\\0:]/.test(value) &&
  !value.startsWith('/') &&
  value.split('/').every((part) => part !== '..' && part !== '.');
export class ComfyUiAdapter implements ImageAdapter {
  readonly protocol = 'comfyui';
  readonly schemaVersion = 1;
  readonly capabilities = comfyuiSchema.image!.capabilities;
  constructor(private fetcher: typeof fetch = fetch) {}
  validate(request: ImageAdapterRequest, connection?: ImageAiConnection) {
    const config = parseComfySettings(connection?.adapter?.config ?? {});
    validateComfyWorkflow(config);
    const count = request.referenceCount ?? request.referenceImages?.length ?? 0;
    if (count && count !== config.referenceInputs.length)
      imageFail('INVALID_ARGUMENT', 'invalidRequest');
    if (object(request.optionOverrides) && Object.keys(request.optionOverrides).length)
      imageFail('INVALID_ARGUMENT', 'invalidRequest');
  }
  async generate(
    connection: ImageAiConnection,
    key: string | undefined,
    request: ImageAdapterRequest,
    signal: AbortSignal,
    context?: ImageAdapterContext,
  ) {
    this.validate(request, connection);
    const config = parseComfySettings(connection.adapter?.config ?? {});
    const headers: Record<string, string> = key ? { Authorization: 'Bearer ' + key } : {};
    const json = async (route: string, init: RequestInit = {}, optional = false) => {
      let response: Response | undefined;
      try {
        response = await httpFetch('image-ai', this.fetcher, connection.baseUrl + '/' + route, {
          signal,
          ...init,
          headers: { ...headers, ...init.headers },
          redirect: 'error',
        });
        if (optional && [404, 405].includes(response.status)) return undefined;
        if ([401, 403].includes(response.status))
          imageFail('IMAGE_AI_AUTH_FAILED', 'authentication');
        if (!response.ok) imageFail('IMAGE_AI_SERVER_ERROR', 'serverError');
        if (
          !(response.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')
        )
          imageFail('IMAGE_AI_INVALID_RESPONSE', 'invalidResponse');
        const value = await response
          .json()
          .catch(() => imageFail('IMAGE_AI_INVALID_RESPONSE', 'invalidResponse'));
        logHttpJsonError('image-ai', response.status, value);
        return value;
      } catch (error) {
        if (signal.aborted || error instanceof ImageAiError) throw error;
        return imageFail('IMAGE_AI_CONNECTION_FAILED', 'connectionFailed');
      } finally {
        if (response?.body && !response.body.locked) await response.body.cancel().catch(() => {});
      }
    };
    const post = (route: string, body: unknown) =>
      json(route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    let executionId = context?.executionId;
    let sent = !!executionId;
    const cancel = () => {
      if (!executionId || !sent || context?.cancelRemote() === false) return;
      // This endpoint targets one ID atomically. Never use the global /interrupt route.
      void json(
        'api/jobs/' + encodeURIComponent(executionId) + '/cancel',
        { method: 'POST', signal: null },
        true,
      )
        .then((value) => {
          if (!object(value) || typeof value.cancelled !== 'boolean') context?.cancellationFailed();
        })
        .catch(() => context?.cancellationFailed());
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      signal.throwIfAborted();
      if (!executionId) {
        const workflow = structuredClone(config.workflow);
        for (const binding of config.promptInputs)
          workflow[binding.node].inputs[binding.input] = request.prompt;
        const seeds = config.randomSeedInputs.map((binding) => {
          const seed = randomInt(0, 2 ** 48 - 1);
          workflow[binding.node].inputs[binding.input] = seed;
          return seed;
        });
        for (const [index, image] of (request.referenceImages ?? []).entries()) {
          signal.throwIfAborted();
          const extension =
            image.mimeType === 'image/jpeg'
              ? 'jpg'
              : image.mimeType === 'image/png'
                ? 'png'
                : image.mimeType === 'image/webp'
                  ? 'webp'
                  : imageFail('INVALID_ARGUMENT', 'invalidRequest');
          const form = new FormData();
          form.append(
            'image',
            new Blob([new Uint8Array(image.bytes)], { type: image.mimeType }),
            randomUUID() + '.' + extension,
          );
          form.append('type', 'input');
          form.append('overwrite', 'false');
          const uploaded = await json('upload/image', { method: 'POST', body: form });
          if (
            !object(uploaded) ||
            !safeName(uploaded.name) ||
            !safeFolder(uploaded.subfolder ?? '') ||
            (uploaded.type !== undefined && uploaded.type !== 'input')
          )
            imageFail('IMAGE_AI_INVALID_RESPONSE', 'invalidResponse');
          const binding = config.referenceInputs[index];
          workflow[binding.node].inputs[binding.input] = [uploaded.subfolder, uploaded.name]
            .filter(Boolean)
            .join('/');
        }
        signal.throwIfAborted();
        executionId = randomUUID();
        context?.submitted(executionId, seeds);
        sent = true;
        const accepted = await post('prompt', {
          prompt: workflow,
          prompt_id: executionId,
          client_id: randomUUID(),
        });
        if (
          !object(accepted) ||
          typeof accepted.prompt_id !== 'string' ||
          !accepted.prompt_id.trim()
        )
          imageFail('IMAGE_AI_INVALID_RESPONSE', 'invalidResponse');
        executionId = accepted.prompt_id;
        context?.submitted(executionId!, seeds);
      }
      const images: ImageAdapterImage[] = [];
      const received = new Set(context?.received);
      for (;;) {
        signal.throwIfAborted();
        try {
          const history = await json('history/' + encodeURIComponent(executionId!));
          if (!object(history)) imageFail('IMAGE_AI_INVALID_RESPONSE', 'invalidResponse');
          const result = history[executionId!];
          if (result !== undefined) {
            if (!object(result) || !object(result.outputs) || !object(result.status))
              imageFail('IMAGE_AI_INVALID_RESPONSE', 'invalidResponse');
            if (result.status.status_str === 'error')
              imageFail('IMAGE_AI_SERVER_ERROR', 'serverError');
            if (result.status.completed === true) {
              context?.progress('receiving');
              for (const node of config.outputNodes) {
                const output = result.outputs[node];
                if (!object(output) || !Array.isArray(output.images) || !output.images.length)
                  imageFail('IMAGE_AI_INVALID_RESPONSE', 'invalidResponse');
                for (const [index, item] of output.images.entries()) {
                  if (
                    !object(item) ||
                    !safeName(item.filename) ||
                    !safeFolder(item.subfolder ?? '') ||
                    typeof item.type !== 'string' ||
                    !['output', 'temp'].includes(item.type)
                  )
                    imageFail('IMAGE_AI_INVALID_RESPONSE', 'invalidResponse');
                  const subfolder = typeof item.subfolder === 'string' ? item.subfolder : '';
                  const imageKey = JSON.stringify([
                    node,
                    index,
                    item.filename,
                    subfolder,
                    item.type,
                  ]);
                  if (received.has(imageKey)) continue;
                  signal.throwIfAborted();
                  let response: Response | undefined;
                  let image: ImageAdapterImage;
                  try {
                    response = await httpFetch(
                      'image-ai',
                      this.fetcher,
                      connection.baseUrl +
                        '/view?' +
                        new URLSearchParams({
                          filename: item.filename,
                          subfolder,
                          type: item.type,
                        }),
                      { headers, signal, redirect: 'error' },
                    );
                    if ([401, 403].includes(response.status))
                      imageFail('IMAGE_AI_AUTH_FAILED', 'authentication');
                    if (!response.ok) imageFail('IMAGE_AI_SERVER_ERROR', 'serverError');
                    const mimeType = (response.headers.get('content-type') ?? '')
                      .split(';')[0]
                      .trim()
                      .toLowerCase();
                    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType))
                      imageFail('IMAGE_AI_INVALID_RESPONSE', 'invalidResponse');
                    image = { mimeType, bytes: Buffer.from(await response.arrayBuffer()) };
                  } catch (error) {
                    if (signal.aborted || error instanceof ImageAiError) throw error;
                    imageFail('IMAGE_AI_CONNECTION_FAILED', 'connectionFailed');
                  } finally {
                    if (response?.body && !response.body.locked)
                      await response.body.cancel().catch(() => {});
                  }
                  // Validate and checkpoint each fully received image before requesting another image.
                  await context?.receive(imageKey, image!);
                  received.add(imageKey);
                  images.push(image!);
                }
              }
              context?.complete();
              return context ? [] : images;
            }
          }
          const job = await json('api/jobs/' + encodeURIComponent(executionId!), {}, true);
          if (
            object(job) &&
            typeof job.status === 'string' &&
            ['failed', 'cancelled'].includes(job.status)
          )
            imageFail('IMAGE_AI_SERVER_ERROR', 'serverError');
          context?.progress(object(job) && job.status === 'pending' ? 'pending' : 'running');
        } catch (error) {
          if (
            signal.aborted ||
            !(error instanceof ImageAiError) ||
            error.code !== 'IMAGE_AI_CONNECTION_FAILED'
          )
            throw error;
          context?.progress('reconnecting');
        }
        await wait(signal);
      }
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }
}
