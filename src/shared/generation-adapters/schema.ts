export type PresetSchema = Record<string, unknown>;
export const string = { type: 'string' };
export const objectSchema = (
  properties: Record<string, PresetSchema>,
  required: string[] = [],
) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
export const pathSchema = {
  type: 'string',
  pattern: '^[A-Za-z_][A-Za-z0-9_-]*(\\.[A-Za-z_][A-Za-z0-9_-]*)*$',
};
export const endpointSchema = { type: 'string', pattern: '^[a-zA-Z0-9_-]+(/[a-zA-Z0-9_-]+)*$' };
export interface GenerationAdapterSchema {
  id: string;
  kind: 'text' | 'speech' | 'image';
  schemaVersion: number;
  configSchema: PresetSchema;
  displayName?: string;
  generationRoutes?(
    config: Record<string, unknown>,
    speechPath?: string,
  ): { path: string; usage?: string }[];
  /** Saved runtime data and visible controls belong to the selected adapter. */
  parseRuntime?(config: Record<string, unknown>): Record<string, unknown>;
  controls?(config: Record<string, unknown>): readonly string[];
  project(config: Record<string, unknown>): {
    defaults: Record<string, unknown>;
    fillEmpty?: Record<string, unknown>;
    speechFields?: unknown;
    fields?: unknown;
    models?: string[];
    runtimeSettings?: Record<string, unknown>;
  };
  speech?: {
    parseRuntime(config: Record<string, unknown>): Record<string, unknown>;
    canList(settings: import('../tts').TtsSettings, kind: 'models' | 'voices'): boolean;
    validateSettings?(settings: import('../tts').TtsSettings): void;
    validateGeneration?(settings: import('../tts').TtsSettings): void;
    parseExtra?(
      value: unknown,
      settings: import('../tts').TtsConnectionSettings,
    ): Record<string, unknown>;
  };
  text?: {
    validateSettings(settings: import('../ai').AiConnectionSettings): void;
  };
  image?: {
    parseOptions(
      value: unknown,
      config?: Record<string, unknown>,
    ): import('../image-ai').ImageGenerationOptions;
    capabilities(
      settings: import('../image-ai').ImageAiConnection,
    ): import('../image-ai').ImageAiCapabilities;
  };
}
export const projectDefaults = (config: Record<string, unknown>) => ({
  defaults: config.defaults as Record<string, unknown>,
});
export const commonDefaults = {
  baseUrl: string,
  authentication: { enum: ['none', 'bearer'] },
  defaultModel: string,
};
