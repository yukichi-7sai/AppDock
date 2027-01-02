import { createHash } from 'node:crypto';
import { generationFilename } from '../../../shared/generation-filename';
import { hostText } from '../../../shared/i18n';
import type { SpaceEntry, SpaceLocation } from '../../../shared/space';
import type {
  SpaceGenerationAction,
  SpaceGenerationDraft,
  SpaceGenerationKind,
} from '../../../shared/space-generation';
import type { AudioPlaybackRequest } from '../../core/media/audio-playback';
import { JobActionError, type BackgroundJobs, type JobManagementCommand } from '../../core/jobs/background-jobs';
import { readGenerationCopy, type GenerationCopy, type GenerationStore } from '../generation-ai/generation-store';
import type { SpaceGenerationDestination, SpaceGenerationFiles } from './space-generation-files';
import { decodeReference, detectReference } from '../../core/media/text-reference';
import {
  extension,
  userError,
  type Job,
  type Reference,
  type Result,
  type TextReference,
} from './space-generation-types';

interface ExportOutput {
  id: string;
  mimeType: string;
  name: string;
  bytes: Buffer;
}

export interface SpaceGenerationActionHost {
  store: GenerationStore;
  background: BackgroundJobs;
  files(): SpaceGenerationFiles;
  jobs: Map<string, Job>;
  references: Map<string, Reference>;
  textReferences: Map<string, TextReference>;
  drafts: Record<SpaceGenerationKind, SpaceGenerationDraft>;
  getActive(): SpaceGenerationKind | undefined;
  setActive(media: SpaceGenerationKind | undefined): void;
  getTargetJobId(): string | undefined;
  setTargetJobId(id: string | undefined): void;
  bumpDraftRevision(): void;
  setError(error: string | undefined): void;
  getPlayback(): { id: string; state: 'waiting' | 'playing'; abort: AbortController } | undefined;
  setPlayback(
    playback: { id: string; state: 'waiting' | 'playing'; abort: AbortController } | undefined,
  ): void;
  job(id: string): Job;
  bytes(job: Job, id: string): Buffer;
  resultBytes(job: Job, result: Result): Promise<Buffer>;
  clearStage(job: Job, result: Result): Promise<void>;
  checkpoint(job: Job): void;
  checkpointWrite(job: Job): boolean;
  releaseSavedFallbacks(job: Job): void;
  pruneDraftReferences(media: SpaceGenerationKind): void;
  sample(draft: SpaceGenerationDraft, signal: AbortSignal): Promise<Buffer>;
  remix(id: string, timing: NonNullable<SpaceGenerationDraft['narration']>): void;
  open(media: SpaceGenerationKind, selected: SpaceEntry[], current: () => boolean): Promise<void>;
  closePanel(): void;
  stop(): void;
  register(
    media: SpaceGenerationKind,
    draft: SpaceGenerationDraft,
    location?: SpaceLocation,
  ): Promise<Job>;
  cancel(id: string): void;
  retry(id: string, resume?: boolean): Promise<void>;
  changed(): void;
  diagnostic(error: unknown): void;
  decode(bytes: Buffer, maxDimension: number): Promise<{ thumbnail: string }>;
  play(request: AudioPlaybackRequest): Promise<void>;
  failed(media: SpaceGenerationKind, message: string): void;
  reveal(file: string): void;
  openFolder(directory: string): void;
  openFile?(file: string): Promise<void>;
  copyText?(text: string): void;
  exportOutputs?: (
    outputs: ExportOutput[],
    saved: (copy: GenerationCopy) => void,
    storeDirectory: string,
  ) => Promise<void>;
}

export async function exportPendingSpaceGeneration(
  host: SpaceGenerationActionHost,
  job: Job,
): Promise<void> {
  const data = job.record.data;
  const pending = data.results.filter((r) => !r.saved);
  if (
    !pending.length ||
    !host.exportOutputs ||
    job.managing ||
    job.task ||
    job.queued ||
    job.removed
  )
    throw new JobActionError('jobs.stale');
  job.managing = true;
  try {
    const outputs: ExportOutput[] = [];
    let unavailable: unknown;
    for (const result of pending) {
      try {
        const bytes = await host.resultBytes(job, result);
        const name =
          result.intent?.name ??
          generationFilename(
            data.view.name,
            extension(result.mimeType) ?? '.bin',
            0,
            !data.draft.name.trim(),
          );
        outputs.push({ id: result.id, mimeType: result.mimeType, name, bytes });
      } catch (error) {
        unavailable ??= error;
      }
    }
    const saved = (copy: GenerationCopy) => {
      const result = pending.find((r) => r.id === copy.id);
      if (!result || result.saved) return;
      const output = outputs.find((r) => r.id === copy.id)!;
      if (copy.hash !== createHash('sha256').update(output.bytes).digest('hex'))
        throw Error('INVALID_RESULT');
      readGenerationCopy(copy, host.store.directory);
      result.alternate = copy;
      result.saved = true;
      if (data.results.every((r) => r.saved)) {
        data.view.state = 'saved';
        data.view.error = undefined;
      }
      if (host.checkpointWrite(job)) host.releaseSavedFallbacks(job);
      job.bytes.delete(result.id);
      host.changed();
    };
    if (outputs.length) await host.exportOutputs(outputs, saved, host.store.directory);
    for (const result of pending) if (result.saved) await host.clearStage(job, result);
    if (host.checkpointWrite(job)) host.releaseSavedFallbacks(job);
    if (unavailable) throw unavailable;
  } finally {
    job.managing = false;
    host.changed();
  }
}

export async function manageSpaceGenerationJob(
  host: SpaceGenerationActionHost,
  id: string,
  action: JobManagementCommand,
): Promise<void> {
  host.background.assertAccepting();
  const job = host.job(id);
  const data = job.record.data;
  if (job.managing || job.task || job.queued || job.removed) throw new JobActionError('jobs.stale');
  if (action === 'hide') {
    if (!data.consumer || job.storageError || data.results.some((r) => !r.saved))
      throw new JobActionError('jobs.stale');
    data.centerHidden = true;
    try {
      host.checkpoint(job);
    } catch (error) {
      delete data.centerHidden;
      throw error;
    }
    host.changed();
    return;
  }
  if (data.consumer) throw new JobActionError('jobs.stale');
  if (action === 'export') return exportPendingSpaceGeneration(host, job);
  const resumable =
    (!!data.remote && !data.remote.complete) || (!!data.narration && !data.results.length);
  if (action === 'resume') {
    if (!resumable) throw new JobActionError('jobs.stale');
    return host.retry(id, true);
  }
  const pending = data.results.filter((r) => !r.saved);
  if (
    (action === 'discard' && !pending.length) ||
    (action === 'abandon' && (!resumable || pending.length)) ||
    (action === 'remove' && resumable)
  )
    throw new JobActionError('jobs.stale');
  job.managing = true;
  try {
    const known = new Set([...data.results, ...data.references].map((r) => r.id));
    for (const part of data.narration?.parts ?? []) known.add(part);
    for (const part of data.narration?.incomplete ?? []) known.add(part);
    if (data.narration?.pending) known.add(data.narration.pending);
    if (
      job.record.results.some((r) => !known.has(r.id)) ||
      [...job.bytes.keys()].some((key) => !known.has(key))
    )
      throw new JobActionError('jobs.cleanupFailed');
    if (pending.length && action !== 'discard') throw new JobActionError('jobs.stale');
    host.background.assertAccepting();
    try {
      host.store.discard(job.record);
    } catch (error) {
      host.diagnostic(error);
      throw new JobActionError(job.record.retired ? 'jobs.retiredCleanup' : 'jobs.cleanupFailed');
    } finally {
      // Once retirement is durable, restart completes any interrupted private-file cleanup.
      if (job.record.retired) {
        job.removed = true;
        host.jobs.delete(id);
        job.bytes.clear();
        if (host.getTargetJobId() === id) host.setTargetJobId(undefined);
        if (data.results.some((r) => r.id === host.getPlayback()?.id)) host.stop();
      }
    }
  } finally {
    job.managing = false;
    host.changed();
  }
}

export async function runSpaceGenerationAction(
  host: SpaceGenerationActionHost,
  action: SpaceGenerationAction,
  folder: SpaceLocation,
  selected: SpaceEntry[],
  current = () => true,
): Promise<{ text?: string; source?: string } | undefined> {
  if ('jobId' in action && host.job(action.jobId).record.data.consumer)
    throw userError(hostText('imageAi.missing'));
  switch (action.kind) {
    case 'reference-preview': {
      const ref = host.textReferences.get(action.id);
      const encoding = action.encoding ?? ref?.detected;
      if (
        !ref ||
        !host.drafts[host.getActive() === 'sound' ? 'sound' : 'text'].references.includes(ref.id) ||
        !encoding
      )
        throw userError(hostText('spaceGeneration.textReferenceInvalid'));
      try {
        return { text: decodeReference(ref.bytes, encoding) };
      } catch {
        throw userError(hostText('spaceGeneration.textReferenceInvalid'));
      }
    }
    case 'open':
      await host.open(action.media, selected, current);
      return;
    case 'close':
      host.closePanel();
      return;
    case 'stop':
      host.stop();
      return;
    case 'draft':
      host.drafts[action.media] = structuredClone(action.draft);
      host.pruneDraftReferences(action.media);
      return;
    case 'sample':
      return playGeneration(host, 'sample', (signal) => host.sample(action.draft, signal));
    case 'remix':
      host.remix(action.jobId, action.timing);
      return;
    case 'generate':
      await host.register(action.media, action.draft, folder);
      return;
    case 'cancel':
      host.cancel(action.jobId);
      return;
    case 'retry-save':
      await host.retry(action.jobId);
      return;
    case 'resume':
      await host.retry(action.jobId, true);
      return;
    case 'recovery-folder':
      host.openFolder(host.store.directory);
      return;
    case 'export':
      await exportPendingSpaceGeneration(host, host.job(action.jobId));
      return;
    case 'restore': {
      const job = host.job(action.jobId);
      const data = job.record.data;
      const texts: TextReference[] = [];
      const images: Reference[] = [];
      for (const ref of data.references) {
        if (data.view.media === 'text' || data.narration) {
          const bytes = host.bytes(job, ref.id);
          texts.push({ ...ref, bytes, detected: detectReference(bytes) });
          continue;
        }
        const bytes = host.bytes(job, ref.id);
        const decoded = await host.decode(bytes, 512);
        if (!current()) return;
        images.push({ ...ref, bytes, source: decoded.thumbnail });
      }
      if (!current()) return;
      for (const ref of texts) host.textReferences.set(ref.id, ref);
      for (const ref of images) host.references.set(ref.id, ref);
      host.drafts[data.view.media] = structuredClone(data.draft);
      if (data.view.media === 'image') {
        if (data.parameters?.adapter === 'comfyui') {
          // Old records kept connection defaults even for workflow-controlled jobs.
          if (!data.imageOptions) delete host.drafts.image.options;
        } else if (data.imageOptions) {
          host.drafts.image.options = structuredClone(data.imageOptions);
        }
      }
      host.pruneDraftReferences(data.view.media);
      host.setActive(data.view.media);
      host.bumpDraftRevision();
      host.changed();
      return;
    }
    case 'copy-text':
    case 'open-file':
    case 'reveal':
    case 'preview': {
      const job = host.job(action.jobId);
      const data = job.record.data;
      const result = data.results.find((item) => item.id === action.resultId);
      if (!result) throw Error('MISSING_RESULT');
      if (action.kind === 'reveal' || action.kind === 'open-file') {
        let file: string;
        if (result.alternate) {
          await host.resultBytes(job, result);
          file = result.alternate.file;
        } else {
          if (!result.intent || !data.destination) throw Error('MISSING_RESULT');
          file = await host
            .files()
            .saved(data.destination as SpaceGenerationDestination, result.intent);
        }
        if (!current()) return;
        if (action.kind === 'reveal') host.reveal(file);
        else {
          if (!host.openFile || data.view.media !== 'text')
            throw userError(hostText('spaceGeneration.openFailed'));
          try {
            await host.openFile(file);
          } catch (error) {
            host.diagnostic(error);
            throw userError(hostText('spaceGeneration.openFailed'));
          }
        }
        return;
      }
      const bytes = await host.resultBytes(job, result);
      if (!current()) return;
      if (action.kind === 'copy-text') {
        if (data.view.media !== 'text' || !host.copyText) throw Error('COPY_UNAVAILABLE');
        host.copyText(bytes.toString('utf8'));
        return;
      }
      if (data.view.media === 'text') return { text: bytes.toString('utf8') };
      if (data.view.media === 'image')
        return { source: (await host.decode(bytes, 2048)).thumbnail };
      return playGeneration(host, result.id, async () => bytes);
    }
  }
}

function playGeneration(
  host: SpaceGenerationActionHost,
  id: string,
  load: (signal: AbortSignal) => Promise<Buffer>,
): undefined {
  host.stop();
  const playing: { id: string; state: 'waiting' | 'playing'; abort: AbortController } = {
    id,
    state: 'waiting',
    abort: new AbortController(),
  };
  host.setPlayback(playing);
  host.changed();
  void load(playing.abort.signal)
    .then((bytes) => {
      playing.abort.signal.throwIfAborted();
      return host.play({
        bytes,
        signal: playing.abort.signal,
        playbackTimeoutMs: null,
        beforePlay: () => {
          if (host.getPlayback() === playing) {
            playing.state = 'playing';
            host.changed();
          }
        },
      });
    })
    .catch((error) => {
      if (!playing.abort.signal.aborted) {
        host.diagnostic(error);
        const message =
          error instanceof Error && id === 'sample'
            ? error.message
            : hostText('space.error.preview');
        host.setError(message);
        host.failed('sound', message);
      }
    })
    .finally(() => {
      if (host.getPlayback() === playing) {
        host.setPlayback(undefined);
        host.changed();
      }
    });
}
