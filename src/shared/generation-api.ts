import type { SpaceGenerationDraft } from './space-generation';
import { aiOutputTokenLimits } from './ai';

export type GenerationKind = 'text' | 'image' | 'speech';
export type GenerationAttachment = { name: string; text: string };
export type GenerationCreate = {
  requestId: string;
  /** Optional user-facing purpose shown in Job Center. */
  displayTitle?: string;
  connectionId?: string;
  retain?: boolean;
} & (
  | {
      kind: 'text';
      input: {
        text?: string;
        instructions?: string;
        attachments?: GenerationAttachment[];
        maxOutputTokens?: number;
      };
    }
  | { kind: 'speech'; input: { text: string; instructions?: string } }
  | { kind: 'image'; input: { text: string; options?: SpaceGenerationDraft['options'] } }
);
export interface GenerationJobView {
  jobId: string;
  requestId: string;
  kind: GenerationKind;
  retained: boolean;
  connectionId: string;
  state: 'queued' | 'running' | 'canceling' | 'completed' | 'failed' | 'canceled';
  createdAt: string;
  results: { resultId: string; mimeType: string; byteLength: number; characters?: number }[];
  error?: { code: string; message: string };
}
export type GenerationReadResult =
  | { resultId: string; mimeType: string; text: string }
  | { resultId: string; mimeType: string; filePath: string };
const callers = ['host', 'applet'] as const;
const read = ['read'] as const;
const execute = ['read', 'execute'] as const;
const id = { type: 'string', minLength: 1, maxLength: 100 } as const;
const string = { type: 'string' } as const;
const byId = {
  type: 'object',
  properties: { jobId: id },
  required: ['jobId'],
  additionalProperties: false,
} as const;
export const generationOperations = {
  'generation.jobs.create': {
    callers,
    permissions: execute,
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['text', 'image', 'speech'] },
        requestId: id,
        displayTitle: { type: 'string', minLength: 1 },
        connectionId: id,
        retain: { type: 'boolean' },
        input: {
          type: 'object',
          properties: {
            text: string,
            instructions: string,
            attachments: {
              type: 'array',
              items: {
                type: 'object',
                properties: { name: { type: 'string', minLength: 1 }, text: string },
                required: ['name', 'text'],
                additionalProperties: false,
              },
            },
            maxOutputTokens: {
              type: 'integer',
              minimum: aiOutputTokenLimits.minimum,
              maximum: aiOutputTokenLimits.maximum,
            },
            options: {
              type: 'object',
              properties: {
                count: { type: 'integer', minimum: 1 },
                size: string,
                format: { enum: ['png', 'jpeg', 'webp'] },
                providerOptions: {
                  type: 'object',
                  properties: {
                    quality: string,
                    background: string,
                    compression: { type: 'integer' },
                    moderation: string,
                  },
                  additionalProperties: false,
                },
              },
              additionalProperties: false,
            },
          },
          additionalProperties: false,
        },
      },
      required: ['requestId', 'kind', 'input'],
      additionalProperties: false,
    },
  },
  'generation.jobs.list': {
    callers,
    permissions: read,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  'generation.jobs.get': { callers, permissions: read, inputSchema: byId },
  'generation.jobs.cancel': { callers, permissions: execute, inputSchema: byId },
  'generation.jobs.release': { callers, permissions: execute, inputSchema: byId },
  'generation.results.read': {
    callers,
    permissions: read,
    inputSchema: {
      ...byId,
      properties: { jobId: id, resultId: id },
      required: ['jobId', 'resultId'],
    },
  },
} as const;

export function textGenerationInput(input: string, attachments: readonly GenerationAttachment[]) {
  if (!attachments.length) return input;
  // JSON quotes file names and boundaries while preserving the complete decoded strings.
  return JSON.stringify({ input, attachments });
}
