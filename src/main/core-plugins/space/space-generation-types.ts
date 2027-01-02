import { createHash } from 'node:crypto';
import type { AuditLink } from '../../../shared/audit-log';
import type { JobParameterValues } from '../../../shared/job-center';
import type { ImageGenerationOptions } from '../../../shared/image-ai';
import type {
  SpaceGenerationDraft,
  SpaceGenerationJob,
  SpaceGenerationReference,
} from '../../../shared/space-generation';
import type { TextEncoding } from '../../../shared/text-reference';
import type { beginAudit } from '../../core/logging/audit-log';
import type { GenerationConsumer } from '../generation-ai/generation-consumer';
import {
  SpaceGenerationUserError,
  type GenerationCopy,
  type GenerationRecord,
} from '../generation-ai/generation-store';
import type { ImageAdapterImage } from '../generation-ai/image-ai-adapter';
import type { SpaceGenerationDestination, SpaceGenerationWrite } from './space-generation-files';

export type Reference = SpaceGenerationReference & ImageAdapterImage & { identity: string };

export type TextReference = {
  id: string;
  name: string;
  identity: string;
  bytes: Buffer;
  detected?: TextEncoding;
  checked?: Map<TextEncoding, boolean | { characters: number; lines: number }>;
};

export type Result = {
  characters?: number;
  byteLength?: number;
  id: string;
  mimeType: string;
  intent?: SpaceGenerationWrite;
  staged?: SpaceGenerationWrite;
  alternate?: GenerationCopy;
  saved: boolean;
};

export interface Recovery {
  audit?: AuditLink;
  schema: 1 | 2;
  view: Omit<SpaceGenerationJob, 'active' | 'canResume' | 'canRemove' | 'results'>;
  draft: SpaceGenerationDraft;
  imageOptions?: ImageGenerationOptions;
  destination?: SpaceGenerationDestination;
  consumer?: GenerationConsumer;
  errorCode?: string;
  references: { id: string; name: string; mimeType: string; identity: string }[];
  results: Result[];
  parameters?: JobParameterValues;
  effectiveInstructions?: string;
  signature?: string;
  narration?: {
    ranges?: import('../../../shared/narration-plan').NarrationRange[];
    parts: string[];
    total: number;
    pending?: string;
    incomplete?: string[];
  };
  remote?: { id: string; received: Record<string, string>; complete: boolean };
  centerHidden?: boolean;
}

export type Job = {
  failureNotificationId?: string;
  audit?: ReturnType<typeof beginAudit>;
  auditState?: string;
  record: GenerationRecord<Recovery>;
  bytes: Map<string, Buffer>;
  durable: Set<string>;
  abort?: AbortController;
  task?: Promise<void>;
  queued?: () => Promise<void>;
  storageError?: boolean;
  removed?: boolean;
  managing?: boolean;
  timedOut?: boolean;
};

export const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export const extension = (mime: string) =>
  ({
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
    'audio/wav': '.wav',
    'text/plain': '.txt',
    'text/markdown': '.md',
  })[mime];

export const userError = (message: string) => new SpaceGenerationUserError(message);

export { SpaceGenerationUserError };
