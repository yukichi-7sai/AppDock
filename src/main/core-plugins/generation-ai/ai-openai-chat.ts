import { hostText } from '../../../shared/i18n';
import { httpFetch, logHttpJsonError } from '../../core/runtime/http-client';
import { AiError, aiFail } from './generation-errors';
export { AiError, aiFail };
import type { TextAdapter, TextAdapterRequest } from './text-adapters';
import {
  observeGenerationFetch,
  type GenerationRequestObserver,
} from './generation-preview-requests';
import {
  aiObject,
  aiString,
  type AiConnectionSettings,
  type AiJob,
  type AiModel,
} from '../../../shared/ai';
export class AiOpenAiChat implements TextAdapter {
  readonly id = 'openai-chat-completions';
  readonly schemaVersion = 1;
  constructor(private fetcher: typeof fetch = fetch) {}
  validate(c: AiConnectionSettings) {
    if (!c.defaultModel?.trim())
      aiFail('AI_MODEL_REQUIRED', hostText('services.aiService.selectModel'));
  }
  private async json(
    c: AiConnectionSettings,
    key: string | undefined,
    path: string,
    signal: AbortSignal,
    body?: string,
    observer?: GenerationRequestObserver,
  ): Promise<unknown> {
    let response: Response | undefined;
    try {
      response = await httpFetch(
        'ai',
        observeGenerationFetch(this.fetcher, observer),
        c.baseUrl + '/' + path,
        {
          method: body === undefined ? 'GET' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(key ? { Authorization: 'Bearer ' + key } : {}),
          },
          ...(body === undefined ? {} : { body }),
          signal,
          redirect: 'error',
        },
      );
      if (!response.ok) {
        if ([401, 403].includes(response.status))
          aiFail('AI_AUTH_FAILED', hostText('services.aiOpenaiChat.authentication'));
        if (response.status === 429)
          aiFail('AI_RATE_LIMITED', hostText('services.aiOpenaiChat.rateLimited'));
        if (path === 'models' && [404, 405].includes(response.status))
          aiFail('AI_MODELS_UNSUPPORTED', hostText('services.aiOpenaiChat.modelListUnsupported'));
        aiFail(
          'AI_SERVER_ERROR',
          hostText('services.aiOpenaiChat.httpError', { status: String(response.status) }),
        );
      }
      if (
        (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase() !==
          'application/json' ||
        !response.body
      )
        aiFail('AI_INVALID_RESPONSE', hostText('services.aiOpenaiChat.responseFormat'));
      const reader = response.body!.getReader();
      const chunks: Uint8Array[] = [];
      try {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          chunks.push(part.value);
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
      try {
        const value: unknown = JSON.parse(
          new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
        );
        logHttpJsonError('ai', response.status, value);
        return value;
      } catch {
        return aiFail('AI_INVALID_RESPONSE', hostText('services.aiOpenaiChat.jsonResponse'));
      }
    } catch (e) {
      if (e instanceof AiError) throw e;
      if (signal.aborted) return aiFail('AI_CANCELED', hostText('services.aiOpenaiChat.cancelled'));
      return aiFail('AI_CONNECTION_FAILED', hostText('services.aiOpenaiChat.connectionFailed'));
    } finally {
      await response?.body?.cancel().catch(() => {});
    }
  }
  async generate(
    c: AiConnectionSettings,
    key: string | undefined,
    request: TextAdapterRequest,
    signal: AbortSignal,
    observer?: GenerationRequestObserver,
    receivePartialText?: (text: string) => void,
  ): Promise<Pick<AiJob, 'text' | 'usage'>> {
    const body = JSON.stringify({
      ...c.compatibility.extraBody,
      model: c.defaultModel,
      messages: request.messages,
      stream: false,
      [c.compatibility.tokenLimitField]: request.maxOutputTokens,
      ...(c.compatibility.temperature === undefined
        ? {}
        : { temperature: c.compatibility.temperature }),
      ...(c.compatibility.reasoningEffort === undefined
        ? {}
        : { reasoning_effort: c.compatibility.reasoningEffort }),
      ...(c.compatibility.store === 'false' ? { store: false } : {}),
    });
    const v = await this.json(c, key, 'chat/completions', signal, body, observer);
    if (!aiObject(v) || !Array.isArray(v.choices) || !aiObject(v.choices[0]))
      return aiFail('AI_INVALID_RESPONSE', hostText('services.aiOpenaiChat.generationFormat'));
    const choice = v.choices[0];
    const message = choice.message;
    const text =
      aiObject(message) &&
      !message.refusal &&
      (message.tool_calls == null ||
        (Array.isArray(message.tool_calls) && message.tool_calls.length === 0)) &&
      !message.function_call &&
      aiString(message.content) &&
      message.content.trim()
        ? message.content
        : undefined;
    if (choice.finish_reason === 'length') {
      // Only the private file-saving path may recover visible text from an incomplete response.
      if (text !== undefined) receivePartialText?.(text);
      return aiFail('AI_OUTPUT_LIMIT', hostText('services.aiOpenaiChat.tokenLimit'));
    }
    if (choice.finish_reason !== 'stop' || text === undefined)
      return aiFail('AI_INVALID_RESPONSE', hostText('services.aiOpenaiChat.incompleteGeneration'));
    const result: Pick<AiJob, 'text' | 'usage'> = { text };
    if (v.usage !== undefined && v.usage !== null) {
      if (!aiObject(v.usage))
        return aiFail('AI_INVALID_RESPONSE', hostText('services.aiOpenaiChat.tokenUsage'));
      result.usage = {};
      for (const [wire, field] of [
        ['prompt_tokens', 'promptTokens'],
        ['completion_tokens', 'completionTokens'],
        ['total_tokens', 'totalTokens'],
      ] as const) {
        const n = v.usage[wire];
        if (n !== undefined) {
          if (!Number.isSafeInteger(n) || Number(n) < 0)
            return aiFail('AI_INVALID_RESPONSE', hostText('services.aiOpenaiChat.tokenUsage'));
          result.usage[field] = n as number;
        }
      }
    }
    return result;
  }
  async models(
    c: AiConnectionSettings,
    key: string | undefined,
    signal: AbortSignal,
  ): Promise<{ models: AiModel[] }> {
    const v = await this.json(c, key, 'models', signal);
    if (!aiObject(v) || !Array.isArray(v.data))
      return aiFail('AI_INVALID_MODELS', hostText('services.aiOpenaiChat.modelListFormat'));
    const ids = new Set<string>();
    return {
      models: v.data.map((m) => {
        if (
          !aiObject(m) ||
          !aiString(m.id) ||
          !m.id.trim() ||
          /[\r\n]/.test(m.id) ||
          ids.has(m.id) ||
          (m.name !== undefined && !aiString(m.name))
        )
          return aiFail('AI_INVALID_MODELS', hostText('services.aiOpenaiChat.modelListIds'));
        ids.add(m.id);
        return { id: m.id, name: typeof m.name === 'string' ? m.name : m.id };
      }),
    };
  }
}
