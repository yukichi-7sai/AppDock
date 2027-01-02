import path from 'node:path';
import type { AiSettings } from '../../../shared/ai';
import type { GenerationJobView } from '../../../shared/generation-api';
import {
  connectionAdapter,
  generationAdapterControls,
  generationAdapterDescriptor,
} from '../../../shared/generation-adapter-settings';
import { hostText } from '../../../shared/i18n';
import type { ImageAiSettings } from '../../../shared/image-ai';
import {
  jobParameterLabels,
  type JobGenerationDetails,
  type JobParameterValues,
} from '../../../shared/job-center';
import { standardSpaceRoot } from '../../../shared/space';
import {
  spaceGenerationPhase,
  type SpaceGenerationDraft,
  type SpaceGenerationKind,
  type SpaceGenerationModel,
} from '../../../shared/space-generation';
import {
  speechGenerationReady,
  speechInstructionsEnabled,
  type TtsConfiguration,
} from '../../../shared/tts';
import type { BackgroundJob } from '../../core/jobs/background-jobs';
import { narrationSummary } from '../../../shared/narration-plan';
import { decodeReference } from '../../core/media/text-reference';
import type { Job, Reference, TextReference } from './space-generation-types';

export function canRemoveSpaceJob(job: Job): boolean {
  const data = job.record.data;
  return (
    !data.consumer &&
    !job.task &&
    !job.queued &&
    !job.managing &&
    !job.removed &&
    (!data.narration || data.results.length > 0) &&
    (!data.remote || data.remote.complete) &&
    data.results.every((result) => result.saved)
  );
}

export function buildSpaceGenerationModel(params: {
  draftRevision: number;
  openRevision: number;
  active?: SpaceGenerationKind;
  targetJobId?: string;
  drafts: Record<SpaceGenerationKind, SpaceGenerationDraft>;
  references: Map<string, Reference>;
  textReferences: Map<string, TextReference>;
  texts?: AiSettings;
  images: ImageAiSettings;
  sounds: TtsConfiguration;
  jobs: Map<string, Job>;
  error?: string;
  hasRecoveryIssues: boolean;
  playback?: { id: string; state: 'waiting' | 'playing' };
}): SpaceGenerationModel {
  return {
    draftRevision: params.draftRevision,
    openRevision: params.openRevision,
    active: params.active,
    targetJobId: params.targetJobId,
    drafts: structuredClone(params.drafts),
    references: [...params.references.values()]
      .filter((ref) => params.drafts.image.references.includes(ref.id))
      .map(({ id, name, source }) => ({ id, name, source })),
    textServers: (params.texts?.connections ?? []).map(({ id, name }) => ({ id, name })),
    textReferences: (params.active === 'sound'
      ? params.drafts.sound
      : params.drafts.text
    ).references.flatMap((id) => {
      const ref = params.textReferences.get(id);
      if (!ref) return [];
      const encoding =
        (params.active === 'sound' ? params.drafts.sound : params.drafts.text).encodings?.[id] ??
        ref.detected;
      const checked = (ref.checked ??= new Map());
      if (
        encoding &&
        (!checked.has(encoding) || (params.active === 'sound' && checked.get(encoding) === true))
      ) {
        try {
          const text = decodeReference(ref.bytes, encoding);
          checked.set(encoding, params.active === 'sound' ? narrationSummary(text) : true);
        } catch {
          checked.set(encoding, false);
        }
      }
      const summary = (encoding && checked.get(encoding)) || undefined;
      return [
        {
          id,
          name: ref.name,
          encoding,
          detected: ref.detected,
          readable: !!summary,
          ...(params.active === 'sound' && summary !== true ? { summary } : {}),
        },
      ];
    }),
    imageServers: params.images.connections.map((connection) => ({
      id: connection.id,
      name: connection.name,
      defaults: connection.defaults,
      controls: generationAdapterControls('image', connectionAdapter('image', connection)),
      capabilities: generationAdapterDescriptor(
        'image',
        connectionAdapter('image', connection),
      )?.image?.capabilities(connection),
    })),
    soundServers: params.sounds.connections.map((connection) => ({
      id: connection.id,
      name: connection.name,
      ready: speechGenerationReady(connection),
      instructions: connection.defaultInstructions,
      supportsInstructions: speechInstructionsEnabled(connection),
    })),
    jobs: [...params.jobs.values()]
      .filter((job) => !job.record.data.consumer)
      .reverse()
      .map((job) => ({
        ...job.record.data.view,
        active: !!(job.task || job.queued),
        narration: job.record.data.narration && {
          done: job.record.data.narration.parts.length,
          total: job.record.data.narration.total,
          timing: structuredClone(job.record.data.draft.narration!),
          hasSplits: !!job.record.data.narration.ranges?.some((range) => range[2] === -1),
        },
        canResume:
          (!!job.record.data.narration && !job.record.data.results.length) ||
          (!!job.record.data.remote && !job.record.data.remote.complete),
        canRemove: canRemoveSpaceJob(job),
        results: job.record.data.results.map((result) => ({
          id: result.id,
          name: result.alternate ? path.basename(result.alternate.file) : result.intent?.name,
          saved: result.saved,
          characters: result.characters,
        })),
      })),
    error:
      params.error ||
      (params.hasRecoveryIssues ? hostText('generationJobs.recoveryFailed') : undefined),
    recoveryIssue: params.hasRecoveryIssues,
    playback: params.playback && { id: params.playback.id, state: params.playback.state },
  };
}

export function buildGenerationDetails(
  job: Job | undefined,
  exportSupported: boolean,
  executionAvailable: boolean,
): JobGenerationDetails | undefined {
  if (!job || !buildBackgroundJob(job, exportSupported, executionAvailable)) return;
  const data = job.record.data;
  const details: JobGenerationDetails = { media: job.record.kind, values: {} };
  for (const key of Object.keys(jobParameterLabels) as (keyof JobParameterValues)[]) {
    const value = data.parameters?.[key];
    if (key !== 'server' && (typeof value === 'string' || typeof value === 'number'))
      details.values[key] = value;
  }
  if (data.consumer) return details;
  if (data.view.server) details.values.server = data.view.server;
  details.prompt = data.narration
    ? data.view.text
    : job.record.kind === 'text'
      ? (data.effectiveInstructions ?? data.draft.text)
      : data.draft.text;
  if (job.record.kind === 'sound') details.instructions = data.effectiveInstructions;
  const folders = new Set<string>();
  if (data.destination && (!data.results.length || data.results.some((r) => !r.alternate)))
    folders.add(data.destination.directory);
  for (const result of data.results)
    if (result.alternate) folders.add(path.dirname(result.alternate.file));
  details.destinations = [...folders];
  return details;
}

export function buildApiJobView(job: Job): GenerationJobView {
  const { consumer, draft, view, results, errorCode } = job.record.data;
  let state: GenerationJobView['state'];
  if (job.task || job.queued) {
    state =
      job.abort?.signal.aborted && !job.timedOut
        ? 'canceling'
        : view.state === 'queued'
          ? 'queued'
          : 'running';
  } else if (view.state === 'saved') state = 'completed';
  else if (view.state === 'unsaved') state = 'failed';
  else state = view.state === 'saving' ? 'running' : view.state;
  return {
    jobId: view.id,
    requestId: consumer!.requestId,
    retained: consumer!.retain,
    kind: view.media === 'sound' ? 'speech' : view.media,
    connectionId: draft.connectionId,
    createdAt: view.createdAt,
    state,
    results: results
      .filter((result) => job.bytes.has(result.id) || job.durable.has(result.id))
      .map((result) => ({
        resultId: result.id,
        mimeType: result.mimeType,
        byteLength: result.byteLength ?? 0,
        characters: result.characters,
      })),
    ...(view.error
      ? { error: { code: errorCode ?? 'GENERATION_FAILED', message: view.error } }
      : {}),
  };
}

export function buildBackgroundJob(
  job: Job,
  exportSupported: boolean,
  executionAvailable: boolean,
): BackgroundJob | undefined {
  const data = job.record.data;
  const pending = data.results.filter((result) => !result.saved).length;
  const active = !!(job.task || job.queued);
  if (data.consumer && data.centerHidden === true && !active && !pending && !job.storageError)
    return;
  const canceling = active && !!job.abort?.signal.aborted && !job.timedOut;
  const resumable =
    !data.consumer &&
    ((!!data.remote && !data.remote.complete) || (!!data.narration && !data.results.length));
  const actions: BackgroundJob['actions'] = ['details'];
  if (active) {
    if (!canceling) actions.push('cancel');
  } else if (data.consumer) {
    if (!pending && !job.storageError) actions.push('hide');
  } else {
    if (pending) actions.push('retry');
    if (resumable && executionAvailable) actions.push('resume');
    if (pending && exportSupported) actions.push('export');
    if (canRemoveSpaceJob(job)) actions.push('remove');
    if (pending) actions.push('discard');
    else if (resumable) actions.push('abandon');
  }
  const destination = !data.consumer ? data.destination : undefined;
  const folder =
    destination &&
    ((typeof destination.key === 'string' && path.basename(destination.key)) ||
      (destination.rootId === standardSpaceRoot
        ? hostText('space.title')
        : typeof destination.directory === 'string'
          ? path.basename(destination.directory)
          : undefined));
  return {
    jobId: job.record.id,
    kind: 'space-generation',
    owner: data.consumer?.principal ?? 'host',
    origin: data.consumer ? 'applet' : 'space',
    state: canceling
      ? 'canceling'
      : active
        ? data.view.state === 'queued'
          ? 'queued'
          : 'running'
        : pending || resumable
          ? 'attention'
          : data.view.state === 'saved'
            ? 'completed'
            : data.view.state === 'canceled'
              ? 'canceled'
              : 'failed',
    phase: spaceGenerationPhase(data.view),
    presentation: {
      media: data.view.media,
      title: !data.consumer ? data.draft.name?.trim() || undefined : undefined,
      apiDisplayTitle: data.consumer?.displayTitle,
      failureNotificationId: job.failureNotificationId,
      folder,
      resumable,
      parametersReady: !!data.parameters,
      preservedPending: data.results.filter((result) => !result.saved && job.durable.has(result.id))
        .length,
    },
    createdAt: data.view.createdAt,
    updatedAt: data.view.createdAt,
    actions,
    shutdownImpact: {
      active,
      preserved: job.durable.size,
      volatile: [...job.bytes.keys()].filter(
        (id) =>
          data.consumer?.retain !== false &&
          !job.durable.has(id) &&
          !data.results.some((result) => result.id === id && result.saved),
      ).length,
    },
    resultSummary: { saved: data.results.length - pending, pending },
    error: data.view.error
      ? { code: 'SPACE_GENERATION_FAILED', message: data.view.error }
      : undefined,
  };
}

export function buildBackgroundJobs(
  jobs: Iterable<Job>,
  exportSupported: boolean,
  executionAvailable: boolean,
): BackgroundJob[] {
  const visible: BackgroundJob[] = [];
  for (const job of jobs) {
    const row = buildBackgroundJob(job, exportSupported, executionAvailable);
    if (row) visible.push(row);
  }
  return visible;
}
