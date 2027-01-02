import { hostText } from '../../../shared/i18n';
import type { AiConnectionSettings, AiJob, AiModel } from '../../../shared/ai';
import { AiOpenAiChat, aiFail } from './ai-openai-chat';
import type { GenerationRequestObserver } from './generation-preview-requests';

export interface TextAdapterRequest {
  messages: { role: string; content: string }[];
  maxOutputTokens: number;
}
export interface TextAdapter {
  id: string;
  schemaVersion: number;
  validate(connection: AiConnectionSettings, request: TextAdapterRequest): void;
  generate(
    connection: AiConnectionSettings,
    key: string | undefined,
    request: TextAdapterRequest,
    signal: AbortSignal,
    observer?: GenerationRequestObserver,
    receivePartialText?: (text: string) => void,
  ): Promise<Pick<AiJob, 'text' | 'usage'>>;
  models?(
    connection: AiConnectionSettings,
    key: string | undefined,
    signal: AbortSignal,
  ): Promise<{ models: AiModel[] }>;
}
export const textAdapters = (fetcher?: typeof fetch): TextAdapter[] => [new AiOpenAiChat(fetcher)];
export function selectTextAdapter(adapters: TextAdapter[], connection: AiConnectionSettings) {
  const adapter = adapters.find(
    (item) =>
      item.id === (connection.adapter?.id ?? connection.protocol) &&
      item.schemaVersion === (connection.adapter?.schemaVersion ?? 1),
  );
  if (!adapter)
    return aiFail('AI_ADAPTER_UNSUPPORTED', hostText('settings.generation.adapterUnsupported'));
  return adapter;
}
