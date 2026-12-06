import type { ExtensionManifest, SettingDefinition } from './contracts';

export interface SpeechArchiveSettings {
  enabled: string;
  directory: string;
  byServer: string;
  combine: string;
}
export interface SpeechArchiveOptions {
  directory: string;
  byServer: boolean;
  combine: boolean;
}
export function validSpeechArchiveSettings(
  declaration: unknown,
  fields: readonly SettingDefinition[],
): declaration is SpeechArchiveSettings {
  if (!declaration || typeof declaration !== 'object' || Array.isArray(declaration)) return false;
  const keys = declaration as Record<string, unknown>;
  if (
    Object.keys(keys).sort().join(',') !== 'byServer,combine,directory,enabled' ||
    new Set(Object.values(keys)).size !== 4
  )
    return false;
  return Object.entries(keys).every(([role, key]) => {
    const field = fields.find((item) => item.key === key);
    if (!field || field.secret || !field.localOnly) return false;
    if (role === 'directory')
      return (
        field.type === 'string' &&
        field.format === 'directory' &&
        field.directoryBase === 'space' &&
        field.default === ''
      );
    return (
      field.type === 'boolean' &&
      typeof field.default === 'boolean' &&
      (role !== 'enabled' || field.default === false)
    );
  });
}
/** Only local settings of the calling Applet can authorize a recording destination. */
export function speechArchiveOptions(
  manifest: ExtensionManifest | undefined,
  stored: Record<string, unknown> = {},
): SpeechArchiveOptions | undefined {
  const keys = manifest?.speechArchive;
  if (!keys || stored[keys.enabled] !== true) return;
  const value = (key: string) =>
    stored[key] ?? manifest.settings?.find((field) => field.key === key)?.default;
  return {
    directory: String(value(keys.directory) ?? ''),
    byServer: value(keys.byServer) === true,
    combine: value(keys.combine) === true,
  };
}

export type TtsStartPolicy =
  { mode: 'first' | 'all' } | { mode: 'count'; count: number } | { mode: 'delay'; seconds: number };
const connectionNameMatches = ['exact', 'prefix'] as const;
export interface TtsSequenceInput {
  segments: string[];
  startPolicy: TtsStartPolicy;
  connectionId?: string;
  connectionName?: string;
  connectionNameMatch?: (typeof connectionNameMatches)[number];
  instructions?: string;
}
export type TtsSequenceJob = Omit<import('./tts').TtsJob, 'jobId'> & { sequenceId: string };
export type TtsSequenceReceipt = {
  sequenceId: string;
  state: import('./tts').TtsJob['state'];
  completion: 'accepted';
};
export interface TtsSequenceProgress {
  generated: number;
  played: number;
  parts: {
    generation: 'pending' | 'generating' | 'ready';
    playback: 'pending' | 'waiting' | 'playing' | 'completed' | 'skipped';
  }[];
}
const sequenceIdSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['sequenceId'],
  properties: { sequenceId: { type: 'string', minLength: 1, maxLength: 100 } },
} as const;
export const ttsSequenceOperations = {
  'tts.sequences.speak': {
    callers: ['host', 'applet'],
    permissions: ['read', 'execute', 'useTts'],
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['segments', 'startPolicy'],
      properties: {
        segments: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } },
        connectionId: { type: 'string', pattern: '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$' },
        connectionName: { type: 'string' },
        connectionNameMatch: { enum: connectionNameMatches },
        instructions: { type: 'string' },
        startPolicy: {
          oneOf: [
            {
              type: 'object',
              additionalProperties: false,
              required: ['mode'],
              properties: { mode: { enum: ['first', 'all'] } },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['mode', 'count'],
              properties: { mode: { const: 'count' }, count: { type: 'integer', minimum: 1 } },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['mode', 'seconds'],
              properties: { mode: { const: 'delay' }, seconds: { type: 'number', minimum: 0 } },
            },
          ],
        },
      },
    },
  },
  'tts.sequences.get': {
    callers: ['host', 'applet'],
    permissions: ['read'],
    inputSchema: sequenceIdSchema,
  },
  'tts.sequences.stop': {
    callers: ['host', 'applet'],
    permissions: ['read', 'execute'],
    inputSchema: sequenceIdSchema,
  },
} as const;

export function parseTtsSequence(value: Record<string, unknown>): TtsSequenceInput {
  const invalid = () => {
    throw Error('Invalid speech sequence');
  };
  if (
    Object.keys(value).some(
      (key) =>
        ![
          'segments',
          'startPolicy',
          'connectionId',
          'connectionName',
          'connectionNameMatch',
          'instructions',
        ].includes(key),
    ) ||
    !Array.isArray(value.segments) ||
    !value.segments.length ||
    value.segments.some((v) => typeof v !== 'string' || !v.trim()) ||
    (value.connectionName !== undefined && typeof value.connectionName !== 'string') ||
    (value.connectionNameMatch !== undefined &&
      !connectionNameMatches.some((mode) => mode === value.connectionNameMatch)) ||
    (value.instructions !== undefined && typeof value.instructions !== 'string') ||
    (value.connectionId !== undefined &&
      (typeof value.connectionId !== 'string' ||
        !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(value.connectionId)))
  )
    invalid();
  const p = value.startPolicy;
  if (!p || typeof p !== 'object' || Array.isArray(p)) invalid();
  const policy = p as Record<string, unknown>;
  const keys = Object.keys(policy).sort().join(',');
  if (policy.mode === 'first' || policy.mode === 'all') {
    if (keys !== 'mode') invalid();
  } else if (policy.mode === 'count') {
    if (
      keys !== 'count,mode' ||
      !Number.isSafeInteger(policy.count) ||
      (policy.count as number) < 1
    )
      invalid();
  } else if (policy.mode === 'delay') {
    if (
      keys !== 'mode,seconds' ||
      typeof policy.seconds !== 'number' ||
      !Number.isFinite(policy.seconds) ||
      policy.seconds < 0
    )
      invalid();
  } else invalid();
  return structuredClone(value) as unknown as TtsSequenceInput;
}
