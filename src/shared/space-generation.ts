import type { ImageGenerationOptions, ImageAiCapabilities } from './image-ai';
import type { SpaceMedia } from './space';

import type { TextEncoding, TextReferenceView } from './text-reference';
export type SpaceGenerationKind = SpaceMedia | 'text';
export const spaceGenerationKinds = [
  'text',
  'image',
  'sound',
] as const satisfies readonly SpaceGenerationKind[];

export interface SpaceGenerationReference {
  id: string;
  name: string;
  source: string;
}
export type NarrationTiming = { splitGap?: number; line: number; blank: number; multiply: boolean };
export const defaultNarrationTiming: NarrationTiming = { line: 0.3, blank: 1, multiply: true };
export function validTiming(value: NarrationTiming) {
  return (
    !!value &&
    typeof value.multiply === 'boolean' &&
    [value.line, value.blank, value.splitGap ?? 0].every((n) => Number.isFinite(n) && n >= 0)
  );
}
export interface SpaceGenerationDraft {
  narration?: NarrationTiming;
  narrationSplit?: import('./narration-plan').NarrationSplit;
  connectionId: string;
  text: string;
  /** Empty means automatic; a manual value stays independent from subsequent prompt edits. */
  name: string;
  options?: Partial<Omit<ImageGenerationOptions, 'providerOptions'>> & {
    providerOptions?: Partial<ImageGenerationOptions['providerOptions']>;
  };
  instructions?: string;
  input?: string;
  textFormat?: 'txt' | 'md';
  encodings?: Record<string, TextEncoding>;
  maxOutputTokens?: number;
  references: string[];
}
export const emptySpaceGenerationDraft = (): SpaceGenerationDraft => ({
  connectionId: '',
  text: '',
  name: '',
  references: [],
});
export type SpaceGenerationState =
  'queued' | 'running' | 'saving' | 'saved' | 'unsaved' | 'failed' | 'canceled';
export interface SpaceGenerationJob {
  id: string;
  media: SpaceGenerationKind;
  name: string;
  text: string;
  server: string;
  folder: string;
  createdAt: string;
  state: SpaceGenerationState;
  outputLimited?: true;
  active: boolean;
  error?: string;
  narration?: { hasSplits: boolean; done: number; total: number; timing: NarrationTiming };
  canResume: boolean;
  canRemove: boolean;
  results: { id: string; name?: string; saved: boolean; characters?: number; source?: string }[];
}
export function spaceGenerationPhase(job: Pick<SpaceGenerationJob, 'state' | 'outputLimited'>) {
  return job.state === 'saved' && job.outputLimited ? 'partial' : job.state;
}
export interface SpaceGenerationModel {
  draftRevision: number;
  openRevision: number;
  targetJobId?: string;
  active?: SpaceGenerationKind;
  drafts: Record<SpaceGenerationKind, SpaceGenerationDraft>;
  references: SpaceGenerationReference[];
  textServers: { id: string; name: string }[];
  textReferences: TextReferenceView[];
  imageServers: {
    id: string;
    name: string;
    defaults: ImageGenerationOptions;
    controls: readonly string[];
    capabilities?: ImageAiCapabilities;
  }[];
  soundServers: {
    id: string;
    name: string;
    ready: boolean;
    instructions: string;
    supportsInstructions: boolean;
  }[];
  jobs: SpaceGenerationJob[];
  error?: string;
  recoveryIssue?: boolean;
  playback?: { id: string; state: 'waiting' | 'playing' };
}
export type SpaceGenerationAction =
  | { kind: 'open'; media: SpaceGenerationKind }
  | { kind: 'close' }
  | { kind: 'draft'; media: SpaceGenerationKind; draft: SpaceGenerationDraft }
  | { kind: 'sample'; media: 'sound'; draft: SpaceGenerationDraft }
  | { kind: 'remix'; jobId: string; timing: NarrationTiming }
  | { kind: 'generate'; media: SpaceGenerationKind; draft: SpaceGenerationDraft }
  | { kind: 'cancel' | 'retry-save' | 'resume' | 'restore' | 'export'; jobId: string }
  | { kind: 'prepare-remove'; jobId: string }
  | { kind: 'confirm-remove' | 'dismiss-remove'; jobId: string; token: string }
  | { kind: 'reference-preview'; id: string; encoding?: TextEncoding }
  | { kind: 'preview' | 'reveal' | 'open-file' | 'copy-text'; jobId: string; resultId: string }
  | { kind: 'stop' | 'recovery-folder' };
