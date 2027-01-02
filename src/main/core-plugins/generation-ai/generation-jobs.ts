import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { AiError, ImageAiError } from './generation-errors';
import type { AiService } from './ai-service';
import type { AiSettings } from '../../../shared/ai';
import {
  textGenerationInput,
  type GenerationCreate,
  type GenerationJobView,
  type GenerationReadResult,
} from '../../../shared/generation-api';
import {
  generationArguments,
  GenerationResultCache,
  type GenerationConsumer,
  type GenerationOwner,
} from './generation-consumer';
import { AutomationError } from '../../core/automation/appdock-api';
import {
  defaultNarrationSplit,
  freezePlan,
  narrationPlan,
  restorePlan,
  validSplit,
} from '../../../shared/narration-plan';
import { joinNarration, narrationLines, narrationSample } from '../../core/media/narration';
import { decodeReference, detectReference } from '../../core/media/text-reference';
import { hostText } from '../../../shared/i18n';
import { automaticGenerationName, generationFilename } from '../../../shared/generation-filename';
import {
  defaultNarrationTiming,
  validTiming,
  emptySpaceGenerationDraft,
  type SpaceGenerationAction,
  type SpaceGenerationKind,
  type SpaceGenerationDraft,
  type SpaceGenerationModel,
} from '../../../shared/space-generation';
import {
  defaultJobMode,
  type GenerationJobMode,
  type SpaceEntry,
  type SpaceLocation,
} from '../../../shared/space';
import {
  parseImageOptions,
  type ImageAiConnection,
  type ImageAiSettings,
} from '../../../shared/image-ai';
import {
  connectionAdapter,
  generationAdapterControls,
} from '../../../shared/generation-adapter-settings';
import { speechGenerationReady, type TtsConfiguration } from '../../../shared/tts';
import type { ImageAdapter, ImageAdapterImage } from './image-ai-adapter';
import type { TtsService } from './tts-service';
import { TtsError } from './tts-error';
import {
  GenerationStore,
  readGenerationCopy,
  SpaceGenerationUserError,
  type GenerationCopy,
  type GenerationRecord,
} from './generation-store';
import {
  JobActionError,
  type BackgroundJobs,
  type BackgroundJob,
  type JobManagementCommand,
} from '../../core/jobs/background-jobs';
import type { SpaceFiles } from '../space/space-files';
import { SpaceGenerationFiles } from '../space/space-generation-files';
import { generationConfigurationSignature } from './generation-access';
import { deadline } from '../../core/runtime/deadline';
import { imageFormat } from '../../core/media/image-format';
import { inspectImageFile, spaceImageOptions } from '../../core/media/image-file';
import type { AudioPlaybackRequest } from '../../core/media/audio-playback';
import { beginAudit } from '../../core/logging/audit-log';
import type { JobGenerationDetails, JobParameterValues } from '../../../shared/job-center';
import {
  digest,
  extension,
  userError,
  type Job,
  type Recovery,
  type Reference,
  type Result,
  type TextReference,
} from '../space/space-generation-types';
import {
  buildApiJobView,
  buildBackgroundJob,
  buildBackgroundJobs,
  buildGenerationDetails,
  buildSpaceGenerationModel,
  canRemoveSpaceJob,
} from '../space/space-generation-views';
import {
  manageSpaceGenerationJob,
  runSpaceGenerationAction,
  type SpaceGenerationActionHost,
} from '../space/space-generation-actions';

export { SpaceGenerationUserError };

class SpaceGenerationPanelState {
  removal?: { jobId: string; token: string };
  exportOutputs?: SpaceGenerationActionHost['exportOutputs'];
  references = new Map<string, Reference>();
  textReferences = new Map<string, TextReference>();
  drafts = {
    text: emptySpaceGenerationDraft(),
    image: emptySpaceGenerationDraft(),
    sound: emptySpaceGenerationDraft(),
  };
  active?: SpaceGenerationKind;
  targetJobId?: string;
  openRevision = 0;
  draftRevision = 0;
  initialized = new Set<SpaceGenerationKind>();
  error?: string;
  playback?: { id: string; state: 'waiting' | 'playing'; abort: AbortController };
}
export type SpaceGenerationPanel = Pick<
  GenerationJobs,
  | 'model'
  | 'acceptsReferenceDrops'
  | 'drop'
  | 'stop'
  | 'closePanel'
  | 'suspend'
  | 'act'
  | 'reportDiagnostic'
  | 'refreshSpaceSettings'
  | 'matchesRemoval'
>;

/** Shared execution and result storage. Space supplies its optional file destinations at startup. */
export class GenerationJobs {
  private jobs = new Map<string, Job>();
  private panel = new SpaceGenerationPanelState();
  private cache: GenerationResultCache;
  private closing = false;
  // Insertion order is admission order, including a fresh position on resume.
  // A queued callback means waiting. An entry without one owns a generation slot.
  private readonly scheduled = new Map<Job, { server: string; parallel: boolean }>();
  private space?: {
    entries: SpaceFiles;
    files: SpaceGenerationFiles;
    changed(): void;
    enabled(media: SpaceGenerationKind): boolean;
    jobMode(media: SpaceGenerationKind): GenerationJobMode;
  };
  private pendingSpace: GenerationRecord<Recovery>[] = [];
  private writeRecovery?: Promise<void>;
  constructor(
    private options: {
      store: GenerationStore;
      background: BackgroundJobs;
      loadSpace?: boolean;
      texts(): AiSettings;
      ai: Pick<AiService, 'generateText'>;
      currentSession?(principal: string): string | undefined;
      images(): ImageAiSettings;
      sounds(): TtsConfiguration;
      key(connection: ImageAiConnection): Promise<string | undefined>;
      tts: Pick<TtsService, 'generate'>;
      decode(bytes: Buffer, edge: number): Promise<{ thumbnail: string }>;
      decodeFile?(
        file: string,
        edge: number,
        name?: string,
      ): Promise<{ width?: number; height?: number; thumbnail: string }>;
      play(request: AudioPlaybackRequest): Promise<void>;
      reveal(file: string): void;
      copyText?(value: string): void;
      openFile?(file: string): Promise<void>;
      openFolder(file: string): void;
      export?(
        results: { id: string; mimeType: string; bytes: Buffer; name?: string }[],
        saved: (copy: GenerationCopy) => void,
        privateDirectory: string,
      ): Promise<void>;
      changed(): void;
      failed(
        media: SpaceGenerationKind,
        message: string,
        code?: string,
        principal?: string,
      ): string | void;
      diagnostic(error: unknown): void;
      adapter(connection: ImageAiConnection): ImageAdapter;
      executionAvailable(): boolean;
    },
  ) {
    this.cache = new GenerationResultCache(
      path.join(path.dirname(options.store.directory), 'generation-result-cache'),
      options.diagnostic,
    );
    for (const record of options.store.manifests<Recovery>()) {
      const data = record.data;
      if (data.consumer === undefined && (data.schema === 1 || data.schema === 2)) {
        if (options.loadSpace) this.pendingSpace.push(record);
      } else if (
        data.schema === 1 &&
        typeof data.consumer?.principal === 'string' &&
        typeof data.consumer.session === 'string' &&
        typeof data.consumer.requestId === 'string' &&
        typeof data.consumer.fingerprint === 'string' &&
        typeof data.consumer.retain === 'boolean' &&
        data.destination === undefined
      )
        this.restore(record);
      else this.recoveryFailed(record, Error('Invalid generation record owner'));
    }
    options.background.register('space-generation', {
      snapshot: () => this.background(),
      find: (id) => {
        const job = this.jobs.get(id);
        return job && this.backgroundJob(job);
      },
      parameters: (id) => this.generationDetails(id),
      cancel: (id) => this.cancel(id),
      retry: (id) => this.retry(id),
      manage: (id, action) => this.manage(id, action),
      settle: () => this.settle(),
      close: async () => {
        this.closing = true;
        this.stop();
        await this.settle();
        this.panel.references.clear();
        this.panel.textReferences.clear();
        this.cache.clear(() => true);
      },
    });
  }
  createWindowPanel(
    exportOutputs?: SpaceGenerationActionHost['exportOutputs'],
  ): SpaceGenerationPanel {
    const panel = new SpaceGenerationPanelState();
    panel.exportOutputs = exportOutputs;
    return {
      model: () => this.model(panel),
      matchesRemoval: (id, token) => this.matchesRemoval(id, token, panel),
      acceptsReferenceDrops: () => this.acceptsReferenceDrops(panel),
      drop: (paths, current) => this.drop(paths, current, panel),
      stop: () => this.stop(panel),
      closePanel: () => this.closePanel(panel),
      suspend: () => this.suspend(panel),
      act: (action, folder, selected, current) =>
        this.act(action, folder, selected, current, panel),
      reportDiagnostic: (error) => this.reportDiagnostic(error),
      refreshSpaceSettings: () => this.refreshSpaceSettings(panel),
    };
  }
  connectSpace(
    entries: SpaceFiles,
    changed: () => void,
    enabled: (media: SpaceGenerationKind) => boolean = () => true,
    jobMode: (media: SpaceGenerationKind) => GenerationJobMode = defaultJobMode,
  ) {
    this.space = {
      entries,
      files: new SpaceGenerationFiles(() => entries),
      changed,
      enabled,
      jobMode,
    };
    for (const record of this.pendingSpace) this.restore(record);
    this.pendingSpace = [];
  }
  private get spaceFiles() {
    if (!this.space) throw Error('SPACE_UNAVAILABLE');
    return this.space;
  }
  private recoveryFailed(record: GenerationRecord<Recovery>, error: unknown) {
    this.options.diagnostic(error);
    this.panel.error = hostText('generationJobs.recoveryFailed');
    this.options.store.recordIssue('Invalid generation record: ' + record.id);
  }
  private restore(record: GenerationRecord<Recovery>) {
    const { data } = record;
    try {
      if (
        data.view?.id !== record.id ||
        data.view.media !== record.kind ||
        !Array.isArray(data.results) ||
        !Array.isArray(data.references) ||
        typeof data.draft?.text !== 'string'
      )
        throw Error('Invalid generation recovery record');
      if (!this.options.store.restore(record)) return;
      if (data.schema === 1 && data.consumer === undefined) {
        this.options.store.discard(record);
        return;
      }
      const job: Job = { record, bytes: new Map(), durable: new Set() };
      job.audit = beginAudit({
        source: 'space',
        name: 'space.generation.recovery',
        parent: data.audit,
        jobId: record.id,
      });
      const stored = new Map(record.results.map((item) => [item.id, item]));
      const book = data.narration;
      if (book?.pending) {
        // The store promotes a fully written pending file on restore. Keep any
        // interrupted prefix for inspection and regenerate only that line.
        const part = stored.get(book.pending);
        if (part && !part.pending) book.parts.push(book.pending);
        else if (part) (book.incomplete ??= []).push(book.pending);
        delete book.pending;
      }
      const privateFiles = data.consumer
        ? data.results
        : data.results.filter((r) => !r.saved && stored.has(r.id));
      let incomplete = false;
      for (const result of [...privateFiles, ...data.references]) {
        const item = stored.get(result.id);
        if (!item || item.pending) {
          incomplete = true;
          continue;
        }
        try {
          this.options.store.read(record, result.id);
          job.durable.add(result.id);
        } catch (error) {
          // Older manifests could advertise the result before its binary was created.
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            this.options.diagnostic(error);
            this.options.store.recordIssue(
              'Recovery file requires inspection: ' + record.id + '/' + result.id,
            );
          }
          incomplete = true;
        }
      }
      this.releaseSavedFallbacks(job);
      if (['queued', 'running', 'saving'].includes(data.view.state)) {
        data.view.state = data.results.some((r) => !r.saved)
          ? 'unsaved'
          : data.results.length && !data.consumer
            ? 'saved'
            : 'failed';
        data.view.error =
          data.view.state === 'saved' ? undefined : hostText('generationJobs.interrupted');
      }
      if (incomplete) {
        data.view.state = data.consumer ? 'failed' : 'unsaved';
        data.view.error = hostText('generationJobs.storageFailed');
      }
      this.jobs.set(record.id, job);
    } catch (error) {
      this.recoveryFailed(record, error);
    }
  }
  /** Finish a journaled write from a prior process after the Space roots become available. */
  recoverWrites() {
    return (this.writeRecovery ??= this.recoverSpaceWrites().finally(() => {
      this.writeRecovery = undefined;
    }));
  }
  private async recoverSpaceWrites() {
    for (const job of this.jobs.values()) {
      const data = job.record.data;
      if (data.consumer || !data.destination || job.task || job.managing) continue;
      const interrupted = data.results.filter(
        (r) => r.staged || (!r.saved && r.intent && !job.durable.has(r.id)),
      );
      if (!interrupted.length) continue;
      job.managing = true;
      try {
        for (const result of interrupted) {
          if (result.saved || job.durable.has(result.id)) await this.clearStage(job, result);
          else {
            try {
              await this.writeResult(job, result);
            } catch (error) {
              this.options.diagnostic(error);
              // A complete stage can still be rescued when placement of the final name fails.
              try {
                job.bytes.set(result.id, await this.resultBytes(job, result));
                this.preserveFile(job, result);
                await this.clearStage(job, result);
                job.bytes.delete(result.id);
              } catch (recoveryError) {
                this.options.diagnostic(recoveryError);
              }
            }
          }
        }
        if (data.results.every((r) => r.saved)) {
          data.view.state = 'saved';
          data.view.error = undefined;
        }
        this.checkpoint(job);
      } finally {
        job.managing = false;
        this.changed();
      }
    }
  }
  private changed() {
    this.space?.changed();
    this.options.changed();
    this.options.background.changed();
  }
  acceptsReferenceDrops(panel = this.panel) {
    return !!panel.active;
  }
  model(panel = this.panel): SpaceGenerationModel {
    return buildSpaceGenerationModel({
      draftRevision: panel.draftRevision,
      openRevision: panel.openRevision,
      active: panel.active,
      targetJobId: panel.targetJobId,
      drafts: panel.drafts,
      references: panel.references,
      textReferences: panel.textReferences,
      texts: this.options.texts?.(),
      images: this.options.images(),
      sounds: this.options.sounds(),
      jobs: this.jobs,
      error: panel.error,
      hasRecoveryIssues: this.options.store.issues.length > 0,
      playback: panel.playback && { id: panel.playback.id, state: panel.playback.state },
    });
  }
  private activatePanel(media: SpaceGenerationKind, panel: SpaceGenerationPanelState) {
    panel.removal = undefined;
    if (!panel.initialized.has(media)) {
      panel.drafts[media].connectionId ||= this.settingsFor(media).defaultConnectionId ?? '';
      panel.initialized.add(media);
    }
    panel.active = media;
    panel.openRevision++;
    panel.draftRevision++;
  }
  refreshSpaceSettings(panel = this.panel) {
    this.pump();
    if (panel.active && this.space?.enabled(panel.active) === false) this.closePanel(panel);
  }
  private requireSpaceKind(media: SpaceGenerationKind) {
    if (this.space?.enabled(media) === false) {
      const kind = hostText(`spaceGeneration.${media}`);
      throw userError(hostText('spaceGeneration.kindDisabled', { kind }));
    }
  }
  showJob(id: string, panel = this.panel) {
    const job = this.jobs.get(id);
    if (!job || job.record.data.consumer) return false;
    const { media } = job.record.data.view;
    if (this.space?.enabled(media) === false) return false;
    this.activatePanel(media, panel);
    panel.targetJobId = id;
    this.changed();
    return true;
  }
  closePanel(panel = this.panel) {
    panel.removal = undefined;
    panel.targetJobId = undefined;
    panel.active = undefined;
    this.stop(panel);
  }
  async open(
    media: SpaceGenerationKind,
    selected: SpaceEntry[] = [],
    current = () => true,
    panel = this.panel,
  ) {
    this.requireSpaceKind(media);
    panel.targetJobId = undefined;
    this.stop(panel);
    this.activatePanel(media, panel);
    this.changed();
    if (media === 'sound') {
      const files = selected.filter((entry) => !entry.directory && /\.txt$/i.test(entry.name));
      if (files.length === 1) {
        const entry = files[0];
        const file = await this.spaceFiles.entries.verify(entry);
        await this.spaceFiles.entries.resolve(entry);
        await this.addTextReference(
          panel,
          file,
          async () => {
            await this.spaceFiles.entries.verify(entry);
            if (!current()) throw Error('PAGE_CLOSED');
          },
          true,
        );
      }
    }
    if (media === 'text') {
      for (const entry of selected.filter((entry) => !entry.directory && !entry.media)) {
        const file = await this.spaceFiles.entries.verify(entry);
        await this.spaceFiles.entries.resolve(entry);
        await this.addTextReference(panel, file, async () => {
          await this.spaceFiles.entries.verify(entry);
          if (!current()) throw Error('PAGE_CLOSED');
        });
      }
    }
    if (media === 'image') {
      for (const entry of selected.filter((entry) => !entry.directory && entry.media === 'image')) {
        const file = await this.spaceFiles.entries.verify(entry);
        await this.spaceFiles.entries.resolve(entry);
        await this.addReference(panel, file, async () => {
          await this.spaceFiles.entries.verify(entry);
          if (!current()) throw Error('PAGE_CLOSED');
        });
      }
    }
    this.changed();
  }
  async drop(paths: string[], current = () => true, panel = this.panel) {
    const media = panel.active;
    if (!media) return;
    try {
      const check = async () => {
        if (!current()) throw Error('PAGE_CLOSED');
      };
      if (media === 'sound' && paths.length !== 1) throw Error('INVALID_REFERENCE');
      for (const file of paths) {
        await check();
        if (media !== 'image') await this.addTextReference(panel, file, check, media === 'sound');
        else await this.addReference(panel, file, check);
      }
      panel.error = undefined;
    } catch (error) {
      if (!current()) return;
      this.options.diagnostic(error);
      panel.error = hostText(
        media !== 'image' ? 'spaceGeneration.textReferenceInvalid' : 'imageAi.referenceInvalid',
      );
    }
    this.changed();
  }
  private settingsFor(media: SpaceGenerationKind) {
    return media === 'image'
      ? this.options.images()
      : media === 'sound'
        ? this.options.sounds()
        : this.options.texts();
  }
  private async addTextReference(
    panel: SpaceGenerationPanelState,
    file: string,
    check?: () => Promise<unknown>,
    narration = false,
  ) {
    if (!path.isAbsolute(file)) throw Error('INVALID_REFERENCE');
    const handle = await fs.open(file, 'r');
    try {
      const before = await handle.stat({ bigint: true });
      if (!before.isFile()) throw Error('INVALID_REFERENCE');
      const identity =
        path.resolve(file).toLowerCase() +
        '|' +
        [before.dev, before.ino, before.size, before.mtimeNs].join(':');
      let ref = [...panel.textReferences.values()].find((item) => item.identity === identity);
      if (!ref) {
        const bytes = await handle.readFile();
        const after = await fs.stat(file, { bigint: true });
        if (
          before.dev !== after.dev ||
          before.ino !== after.ino ||
          before.mtimeNs !== after.mtimeNs ||
          before.size !== after.size
        )
          throw Error('STALE');
        ref = {
          id: randomUUID(),
          name: path.basename(file),
          bytes,
          identity,
          detected: detectReference(bytes),
        };
      }
      await check?.();
      panel.textReferences.set(ref.id, ref);
      if (narration) {
        const draft = panel.drafts.sound;
        draft.narration ??= { ...defaultNarrationTiming };
        draft.narrationSplit ??= { ...defaultNarrationSplit };
        draft.references = [ref.id];
        this.pruneDraftReferences('sound', panel);
      } else if (!panel.drafts.text.references.includes(ref.id))
        panel.drafts.text.references.push(ref.id);
      panel.draftRevision++;
    } finally {
      await handle.close();
    }
  }
  private async addReference(
    panel: SpaceGenerationPanelState,
    file: string,
    check?: () => Promise<unknown>,
  ) {
    if (!path.isAbsolute(file)) throw Error('INVALID_REFERENCE');
    const before = await fs.stat(file, { bigint: true });
    if (!before.isFile()) throw Error('INVALID_REFERENCE');
    const identity = `${path.resolve(file).toLowerCase()}|${before.dev}:${before.ino}:${before.size}:${before.mtimeNs}`;
    let reference = [...panel.references.values()].find(
      (reference) => reference.identity === identity,
    );
    if (!reference) {
      const name = path.basename(file);
      const handle = await fs.open(file, 'r');
      let prefix: Buffer;
      try {
        const probe = Buffer.alloc(12);
        const { bytesRead } = await handle.read(probe, 0, probe.length, 0);
        prefix = probe.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
      const convertRaster =
        (prefix.length >= 2 && prefix[0] === 0x42 && prefix[1] === 0x4d) ||
        (prefix.length >= 6 &&
          (prefix.toString('ascii', 0, 6) === 'GIF87a' ||
            prefix.toString('ascii', 0, 6) === 'GIF89a'));
      let bytes: Buffer;
      let source: string;
      let mimeType: string;
      if (convertRaster) {
        await inspectImageFile(file, name, spaceImageOptions);
        if (this.options.decodeFile) {
          const decoded = await this.options.decodeFile(file, 2048, name);
          bytes = Buffer.from(decoded.thumbnail.split(',')[1], 'base64');
          source =
            decoded.width && decoded.height && decoded.width <= 512 && decoded.height <= 512
              ? decoded.thumbnail
              : (await this.options.decode(bytes, 512)).thumbnail;
        } else {
          const raw = await fs.readFile(file);
          const decoded = await this.options.decode(raw, 2048);
          bytes = Buffer.from(decoded.thumbnail.split(',')[1], 'base64');
          source = decoded.thumbnail;
        }
        mimeType = 'image/png';
      } else {
        bytes = await fs.readFile(file);
        const format = imageFormat(bytes);
        const decoded = await this.options.decode(bytes, format === 'svg' ? 2048 : 512);
        if (format === 'svg') bytes = Buffer.from(decoded.thumbnail.split(',')[1], 'base64');
        source = decoded.thumbnail;
        mimeType = format === 'svg' ? 'image/png' : `image/${format}`;
      }
      const after = await fs.stat(file, { bigint: true });
      if (
        before.dev !== after.dev ||
        before.ino !== after.ino ||
        before.size !== after.size ||
        before.mtimeNs !== after.mtimeNs
      )
        throw Error('STALE');
      reference = {
        id: randomUUID(),
        name,
        source,
        bytes,
        mimeType,
        identity,
      };
    }
    await check?.();
    panel.references.set(reference.id, reference);
    if (!panel.drafts.image.references.includes(reference.id))
      panel.drafts.image.references.push(reference.id);
    panel.draftRevision++;
  }
  reportDiagnostic(error: unknown) {
    this.options.diagnostic(error);
  }
  private pruneDraftReferences(media: SpaceGenerationKind, panel: SpaceGenerationPanelState) {
    const active = new Set(
      media === 'image'
        ? panel.drafts.image.references
        : [...panel.drafts.text.references, ...panel.drafts.sound.references],
    );
    const map = media === 'image' ? panel.references : panel.textReferences;
    for (const id of [...map.keys()]) if (!active.has(id)) map.delete(id);
  }
  private job(id: string) {
    const job = this.jobs.get(id);
    if (!job) throw userError(hostText('imageAi.missing'));
    return job;
  }
  private generationDetails(id: string): JobGenerationDetails | undefined {
    return buildGenerationDetails(
      this.jobs.get(id),
      !!this.options.export,
      this.options.executionAvailable(),
    );
  }
  private resolvedParameters(job: Job, values: JobParameterValues, instructions?: string) {
    job.record.data.parameters = values;
    if (!job.record.data.consumer) job.record.data.effectiveInstructions = instructions;
    try {
      this.checkpoint(job);
    } catch (error) {
      job.storageError = true;
      this.options.diagnostic(error);
    }
    this.changed();
  }
  private checkpoint(job: Job) {
    const data = job.record.data;
    const state = JSON.stringify([data.view.state, data.results, job.durable.size]);
    if (state !== job.auditState) {
      job.auditState = state;
      job.audit?.emit({
        event: 'state',
        stage: data.view.state,
        status:
          data.view.state === 'failed'
            ? 'failed'
            : data.view.state === 'canceled'
              ? 'cancelled'
              : data.view.state === 'saved'
                ? 'succeeded'
                : 'accepted',
        response: { id: data.view.id, state: data.view.state, results: data.results },
        evidence: {
          retained: job.durable.size,
          registered: data.results.filter((result) => result.saved).length,
          effectVerified: false,
        },
      });
    }
    data.audit = job.audit?.link();
    if (data.consumer?.retain !== false && !job.removed) this.options.store.save(job.record);
  }
  private releaseSavedFallbacks(job: Job) {
    const { record } = job;
    if (record.data.consumer) return;
    const ids = record.data.results
      .filter(
        (r) =>
          r.saved &&
          !record.deletedResults?.includes(r.id) &&
          record.results.some((stored) => stored.id === r.id),
      )
      .map((r) => r.id);
    if (ids.length) this.options.store.deleteResults(record, ids);
    for (const id of ids) job.durable.delete(id);
  }
  private preserveFile(job: Job, result: { id: string; mimeType: string }) {
    if (job.durable.has(result.id)) return;
    const bytes = job.bytes.get(result.id);
    if (!bytes) throw Error('MISSING_RESULT');
    this.options.store.preserve(job.record, result.id, result.mimeType, bytes);
    job.durable.add(result.id);
  }
  private preserve(job: Job) {
    const data = job.record.data;
    if (job.removed || data.consumer?.retain === false) return;
    let failure: unknown;
    for (const id of data.narration?.incomplete ?? []) {
      if (job.bytes.has(id)) this.preserveFile(job, { id, mimeType: 'audio/wav' });
    }
    const pending = data.narration?.pending;
    if (pending && job.bytes.has(pending))
      this.preserveFile(job, { id: pending, mimeType: 'audio/wav' });
    const originals = data.consumer ? data.results : data.results.filter((result) => !result.saved);
    for (const result of [...data.references, ...originals]) {
      if (!job.bytes.has(result.id)) continue;
      try {
        this.preserveFile(job, result);
      } catch (error) {
        failure ??= error;
      }
    }
    this.checkpoint(job);
    this.releaseSavedFallbacks(job);
    if (failure) throw failure;
    job.storageError = false;
  }
  private bytes(job: Job, id: string) {
    return job.bytes.get(id) ?? this.options.store.read(job.record, id);
  }
  private requireExecution() {
    if (!this.options.executionAvailable())
      throw new AutomationError('API_DISABLED', hostText('settings.generationAi.disabled'));
  }
  private async register(
    media: SpaceGenerationKind,
    draft: SpaceGenerationDraft,
    location?: SpaceLocation,
    consumer?: GenerationConsumer,
    panel = this.panel,
  ) {
    this.requireExecution();
    this.options.background.assertAccepting();
    const book =
      media === 'sound' && !consumer && draft.narration ? this.book(panel, draft) : undefined;
    if (this.closing || (!book && !draft.text.trim() && !(consumer && media === 'text')))
      throw userError(hostText('spaceGeneration.required'));
    if (consumer?.retain !== false && [...this.jobs.values()].some((job) => job.storageError))
      throw userError(hostText('generationJobs.storageFailed'));
    if (consumer?.retain !== false) {
      try {
        this.options.store.preflight();
      } catch (error) {
        this.options.diagnostic(error);
        throw userError(hostText('generationJobs.storageFailed'));
      }
    }
    const name = draft.name.trim() || automaticGenerationName(book?.name ?? draft.text);
    const selectedFormat =
      draft.options?.format ??
      this.options.images().connections.find((connection) => connection.id === draft.connectionId)
        ?.defaults.format ??
      'png';
    const nameExtension =
      media === 'text'
        ? '.' + (draft.textFormat ?? 'txt')
        : media === 'sound'
          ? '.wav'
          : selectedFormat === 'jpeg'
            ? '.jpg'
            : '.' + selectedFormat;
    try {
      generationFilename(name, nameExtension, 0, !draft.name.trim());
    } catch (error) {
      throw userError(
        hostText(
          (error as Error).message === 'FILENAME_TOO_LONG'
            ? 'spaceGeneration.filenameLong'
            : 'spaceGeneration.filenameInvalid',
        ),
      );
    }
    if (location && !this.spaceFiles.entries.canWrite(location))
      throw userError(hostText('spaceGeneration.readOnly'));
    const destination = location ? await this.spaceFiles.files.capture(location) : undefined;
    const id = randomUUID();
    const job: Job = {
      bytes: new Map(),
      durable: new Set(),
      record: {
        version: 1,
        id,
        kind: media,
        results: [],
        data: {
          schema: consumer ? 1 : 2,
          destination,
          consumer,
          draft: structuredClone(draft),
          references: [],
          results: [],
          view: {
            id,
            media,
            name,
            text: book?.ref.name ?? draft.text,
            server: '',
            folder: destination?.directory ?? '',
            createdAt: new Date().toISOString(),
            state: 'queued',
          },
        },
      },
    };
    let start: () => Promise<void>;
    if (media === 'image') {
      const connection = this.options
        .images()
        .connections.find((connection) => connection.id === draft.connectionId);
      if (!connection) throw userError(hostText('imageAi.notConfigured'));
      const adapter = this.options.adapter(connection);
      let options;
      try {
        options = parseImageOptions(
          {
            ...connection.defaults,
            ...draft.options,
            providerOptions: {
              ...connection.defaults.providerOptions,
              ...draft.options?.providerOptions,
            },
          },
          connection,
        );
      } catch (error) {
        this.options.diagnostic(error);
        throw userError(hostText('imageAi.invalidSettings'));
      }
      job.record.data.imageOptions = options;
      const selection = connectionAdapter('image', connection);
      const controls = generationAdapterControls('image', selection);
      const values: JobParameterValues = { adapter: selection.id };
      const candidates = {
        model: connection.defaultModel,
        size: options.size,
        count: options.count,
        format: options.format,
        ...options.providerOptions,
      };
      for (const key of Object.keys(candidates) as (keyof typeof candidates)[])
        if (controls.includes(key)) values[key] = candidates[key];
      if (selection.id === 'openai-images') {
        const extra = selection.config.extraBody as { seed?: unknown; steps?: unknown } | undefined;
        if (typeof extra?.seed === 'number') values.seed = extra.seed;
        if (typeof extra?.steps === 'number') values.steps = extra.steps;
      }
      job.record.data.parameters = values;
      const refs = draft.references.map((id) => {
        const ref = panel.references.get(id);
        if (!ref) throw userError(hostText('imageAi.referenceInvalid'));
        return ref;
      });
      const capabilities =
        typeof adapter.capabilities === 'function'
          ? adapter.capabilities(connection)
          : adapter.capabilities;
      const limits = capabilities.referenceImageLimits;
      if (
        (refs.length && !capabilities.imageEditing) ||
        (limits?.maxCount !== undefined && refs.length > limits.maxCount) ||
        refs.some(
          (ref) =>
            limits?.maxBytesExclusive !== undefined && ref.bytes.length >= limits.maxBytesExclusive,
        )
      )
        throw userError(hostText('imageAi.referenceInvalid'));
      adapter.validate?.(
        {
          model: connection.defaultModel,
          prompt: draft.text,
          options,
          optionOverrides: draft.options,
          referenceImages: refs,
          referenceCount: refs.length,
        },
        connection,
      );
      for (const ref of refs) {
        job.record.data.references.push({
          id: ref.id,
          name: ref.name,
          mimeType: ref.mimeType,
          identity: ref.identity,
        });
        job.bytes.set(ref.id, ref.bytes);
      }
      let key: string | undefined;
      if (connection.authentication === 'bearer') {
        key = await this.options.key(connection);
        if (!key) throw userError(hostText('imageAi.authentication'));
        this.requireExecution();
        if (consumer) {
          // A second request or owner shutdown can race an OS key-store lookup.
          if (this.options.currentSession && this.options.currentSession(consumer.principal) !== consumer.session)
            throw new AutomationError('NOT_READY', hostText('services.appdockApi.unavailable'));
          const prior = this.priorRequest(consumer, consumer.requestId, consumer.fingerprint);
          if (prior) return prior;
        }
      }
      job.record.data.view.server = connection.name;
      job.record.data.signature = digest(generationConfigurationSignature(connection));
      start = () => this.image(job, structuredClone(connection), key);
    } else if (media === 'text') {
      const connection = this.options
        .texts()
        .connections.find((item) => item.id === draft.connectionId);
      if (!connection)
        throw new AiError('AI_NOT_CONFIGURED', hostText('services.aiService.configureConnection'));
      const attachments = draft.references.map((id) => {
        const ref = panel.textReferences.get(id);
        const encoding = draft.encodings?.[id] ?? ref?.detected;
        if (!ref || !encoding) throw userError(hostText('spaceGeneration.textReferenceInvalid'));
        let text: string;
        try {
          text = decodeReference(ref.bytes, encoding);
        } catch {
          throw userError(hostText('spaceGeneration.textReferenceInvalid'));
        }
        job.record.data.references.push({
          id,
          name: ref.name,
          mimeType: 'text/plain',
          identity: ref.identity,
        });
        job.bytes.set(id, ref.bytes);
        return { name: ref.name, text };
      });
      const input = textGenerationInput(draft.input ?? '', attachments);
      job.record.data.view.server = connection.name;
      const signature = generationConfigurationSignature(connection);
      start = async () => {
        const current = this.options.texts().connections.find((item) => item.id === connection.id);
        if (!current || generationConfigurationSignature(current) !== signature)
          throw new AiError('AI_NOT_CONFIGURED', hostText('spaceGeneration.queuedConnectionChanged'));
        const { text, outputLimited } = await this.options.ai.generateText(
          {
            connectionId: connection.id,
            additionalPrompt: consumer?.defaultPrompt ? undefined : draft.text,
            input,
            maxOutputTokens: draft.maxOutputTokens,
          },
          job.abort!.signal,
          () => {
            job.record.data.view.state = 'running';
            this.changed();
          },
          ({ model, adapter, maxOutputTokens, instructions }) =>
            this.resolvedParameters(
              job,
              { model, adapter, maxOutputTokens, format: draft.textFormat ?? 'txt' },
              instructions,
            ),
          { recoverPartialText: !consumer, parallel: this.scheduled.get(job)?.parallel },
        );
        if (outputLimited) job.record.data.view.outputLimited = true;
        this.receive(job, {
          bytes: Buffer.from(text, 'utf8'),
          mimeType: draft.textFormat === 'md' ? 'text/markdown' : 'text/plain',
        });
        this.releaseGeneration(job);
        await this.save(job);
        if (outputLimited)
          this.reportFailure(job, hostText('spaceGeneration.partialSaved'), 'AI_OUTPUT_LIMIT');
      };
    } else {
      const connection = this.options
        .sounds()
        .connections.find((connection) => connection.id === draft.connectionId);
      if (!connection || !speechGenerationReady(connection))
        throw userError(hostText('settings.ttsServers.missingServer'));
      job.record.data.view.server = connection.name;
      job.record.data.draft.instructions = draft.instructions ?? connection.defaultInstructions;
      if (!consumer)
        job.record.data.signature = digest(generationConfigurationSignature(connection));
      if (book) {
        const { ref, lines } = book;
        const data = job.record.data;
        data.draft.text = '';
        data.narration = { parts: [], total: lines.length, ranges: freezePlan(lines) };
        data.references.push({
          id: ref.id,
          name: ref.name,
          identity: ref.identity,
          mimeType: 'text/plain',
        });
        data.draft.encodings = { [ref.id]: book.encoding };
        job.bytes.set(ref.id, ref.bytes);
        start = () => this.narrate(job);
      } else start = () => this.sound(job);
    }
    this.options.background.assertAccepting();
    // Capturing the destination is asynchronous. Recheck just before accepting a Space job.
    if (!consumer) this.requireSpaceKind(media);
    job.audit = beginAudit({
      source: consumer ? 'applet' : 'space',
      name: consumer ? 'generation.jobs.create' : 'space.generation',
      jobId: id,
      request:
        consumer?.retain === false
          ? { kind: media, retain: false }
          : book
            ? job.record.data.draft
            : draft,
      destination: {
        kind: 'generation-server',
        id: draft.connectionId,
        name: job.record.data.view.server,
        identitySource: 'host-registry',
      },
    });
    job.audit.start();
    this.preserve(job);
    this.jobs.set(id, job);
    if (!consumer) {
      panel.drafts[media] = structuredClone(draft);
      this.pruneDraftReferences(media, panel);
    }
    job.abort = new AbortController();
    if (!consumer || media === 'image') this.enqueue(job, start);
    else this.run(job, start);
    this.changed();
    return job;
  }
  private owned(job: Job, owner: GenerationOwner) {
    const consumer = job.record.data.consumer;
    return (
      consumer &&
      consumer.principal === owner.principal &&
      (consumer.retain || consumer.session === owner.session)
    );
  }
  private apiJob(owner: GenerationOwner, id: string) {
    const job = this.jobs.get(id);
    if (!job || !this.owned(job, owner))
      throw new AutomationError('NOT_FOUND', hostText('services.aiService.jobMissing'));
    return job;
  }
  private apiView(job: Job): GenerationJobView {
    return buildApiJobView(job);
  }
  private priorRequest(owner: GenerationOwner, requestId: string, fingerprint: string) {
    const prior = [...this.jobs.values()].find(
      (job) => this.owned(job, owner) && job.record.data.consumer?.requestId === requestId,
    );
    if (prior) {
      if (prior.record.data.consumer?.fingerprint !== fingerprint)
        throw new AutomationError(
          'GENERATION_REQUEST_CONFLICT',
          hostText('services.aiService.requestIdConflict'),
        );
      return prior;
    }
  }
  async createFor(owner: GenerationOwner, value: GenerationCreate) {
    const { draft, fingerprint } = generationArguments(value);
    const prior = this.priorRequest(owner, value.requestId, fingerprint);
    if (prior) return this.apiView(prior);
    const media = value.kind === 'speech' ? 'sound' : value.kind;
    draft.connectionId = value.connectionId ?? this.settingsFor(media).defaultConnectionId ?? '';
    const job = await this.register(media, draft, undefined, {
      ...owner,
      requestId: value.requestId,
      displayTitle: value.displayTitle?.trim(),
      fingerprint,
      retain: value.retain ?? false,
      defaultPrompt: value.kind === 'text' && value.input.instructions === undefined,
    });
    return this.apiView(job);
  }
  listFor(owner: GenerationOwner) {
    return [...this.jobs.values()]
      .filter((job) => this.owned(job, owner))
      .map((job) => this.apiView(job));
  }
  getFor(owner: GenerationOwner, jobId: string) {
    return this.apiView(this.apiJob(owner, jobId));
  }
  cancelFor(owner: GenerationOwner, jobId: string) {
    const job = this.apiJob(owner, jobId);
    this.cancel(jobId);
    return this.apiView(job);
  }
  readFor(owner: GenerationOwner, jobId: string, resultId: string): GenerationReadResult {
    const job = this.apiJob(owner, jobId);
    const result = job.record.data.results.find((r) => r.id === resultId);
    if (!result || (!job.bytes.has(resultId) && !job.durable.has(resultId)))
      throw new AutomationError('NOT_FOUND', hostText('services.aiService.jobMissing'));
    const bytes = this.bytes(job, resultId);
    const { mimeType } = result;
    if (job.record.kind === 'text') return { resultId, mimeType, text: bytes.toString('utf8') };
    const ext = extension(mimeType);
    if (!ext) throw Error('INVALID_RESULT');
    return {
      resultId,
      mimeType,
      filePath: this.cache.materialize(owner.session, jobId, resultId, ext, bytes),
    };
  }
  releaseFor(owner: GenerationOwner, jobId: string) {
    const job = this.apiJob(owner, jobId);
    if (job.task || job.queued)
      throw new AutomationError('GENERATION_ACTIVE', hostText('generationJobs.activeRelease'));
    this.cache.clear((id) => id === jobId, true);
    if (job.record.data.consumer!.retain) this.options.store.discard(job.record);
    this.jobs.delete(jobId);
    job.removed = true;
    job.bytes.clear();
    this.changed();
    return { released: true };
  }
  private enqueue(job: Job, start: () => Promise<void>) {
    const { draft, view } = job.record.data;
    const base = this.settingsFor(view.media).connections.find(
      (c) => c.id === draft.connectionId,
    )?.baseUrl;
    const server = base && URL.canParse(base) ? new URL(base).origin : draft.connectionId;
    view.state = 'queued';
    view.error = undefined;
    job.queued = start;
    this.scheduled.set(job, { server, parallel: false });
    this.pump();
  }

  private pump() {
    if (this.closing || !this.scheduled.size) return;
    const modes = new Map<SpaceGenerationKind, GenerationJobMode>();
    const occupied = new Set<string>();
    const reserve = (job: Job, server: string) => {
      const { view, draft, consumer } = job.record.data;
      const media = view.media;
      const mode = modes.get(media) ?? this.space?.jobMode(media) ?? defaultJobMode(media);
      modes.set(media, mode);
      const group =
        mode === 'serial'
          ? media
          : mode === 'server'
            ? media + ':server:' + server
            : mode === 'connection'
              ? media + ':connection:' + draft.connectionId
              : undefined;
      // Applet images share the connection queue but never adopt Space settings.
      const own = (consumer ? 'applet:' : 'space:') + media + ':' + draft.connectionId;
      const peer = (consumer ? 'space:' : 'applet:') + media + ':' + draft.connectionId;
      const blocked =
        occupied.has(peer) || (consumer ? occupied.has(own) : group && occupied.has(group));
      occupied.add(own);
      if (!consumer && group) occupied.add(group);
      return { blocked, parallel: !consumer && mode === 'parallel' };
    };
    for (const [job, slot] of this.scheduled) if (!job.queued) reserve(job, slot.server);
    for (const [job, slot] of this.scheduled) {
      if (!job.queued) continue;
      // Reserve earlier waiters too, so a blocked connection cannot be overtaken.
      const { blocked, parallel } = reserve(job, slot.server);
      if (blocked) continue;
      const start = job.queued;
      job.queued = undefined;
      slot.parallel = parallel;
      this.run(job, start);
    }
  }

  private releaseGeneration(job: Job) {
    if (this.scheduled.delete(job)) this.pump();
  }
  private reportFailure(job: Job, message: string, code?: string) {
    if (job.removed || (job.abort?.signal.aborted && !job.timedOut)) return;
    const data = job.record.data;
    try {
      const id = this.options.failed(data.view.media, message, code, data.consumer?.principal);
      job.failureNotificationId = typeof id === 'string' ? id : undefined;
    } catch (error) {
      this.options.diagnostic(error);
    }
  }
  private run(job: Job, start: () => Promise<void>) {
    const wasOutputLimited = job.record.data.view.outputLimited;
    job.task = Promise.resolve()
      .then(() => (job.audit ? job.audit.run(start) : start()))
      .catch((error) => {
        this.options.diagnostic(error);
        const data = job.record.data;
        data.view.state = data.results.some((result) => !result.saved)
          ? 'unsaved'
          : job.abort?.signal.aborted && !job.timedOut
            ? data.results.length && !data.consumer && (!data.remote || data.remote.complete)
              ? 'saved'
              : 'canceled'
            : 'failed';
        data.errorCode =
          error instanceof AutomationError ||
          error instanceof TtsError ||
          error instanceof ImageAiError
            ? error.code
            : undefined;
        data.view.error = job.timedOut
          ? hostText('imageAi.timeout')
          : job.storageError
            ? hostText('generationJobs.storageFailed')
            : error instanceof ImageAiError || error instanceof TtsError || error instanceof AiError
              ? error.message
              : data.results.length
                ? hostText('spaceGeneration.saveFailed')
                : hostText('spaceGeneration.failed');
        if (data.view.outputLimited && !wasOutputLimited) {
          // Report both failures once. A later save retry has no new generation failure.
          data.errorCode = 'AI_OUTPUT_LIMIT';
          data.view.error = hostText('services.aiOpenaiChat.tokenLimit') + '\n' + data.view.error;
        }
        this.reportFailure(job, data.view.error, data.errorCode);
      })
      .finally(() => {
        job.task = undefined;
        job.abort = undefined;
        this.releaseGeneration(job);
        try {
          this.preserve(job);
        } catch (error) {
          job.storageError = true;
          job.record.data.view.error = hostText('generationJobs.storageFailed');
          this.options.diagnostic(error);
        }
        if (job.removed || (!job.storageError && job.record.data.consumer?.retain !== false))
          job.bytes.clear();
        this.changed();
      });
  }
  private receive(job: Job, image: ImageAdapterImage, key?: string, persist = true) {
    const data = job.record.data;
    if (job.removed) return;
    if (key && data.remote?.received[key]) return;
    const id = randomUUID();
    let characters: number | undefined;
    if (job.record.kind === 'text') {
      characters = 0;
      for (const _ of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(
        image.bytes.toString('utf8'),
      ))
        characters++;
    }
    data.results.push({
      id,
      mimeType: image.mimeType,
      byteLength: image.bytes.length,
      characters,
      saved: false,
    });
    job.bytes.set(id, image.bytes);
    if (key && data.remote) data.remote.received[key] = id;
    if (persist && data.consumer) {
      try {
        this.preserve(job);
      } catch (error) {
        job.storageError = true;
        throw error;
      }
    }
    this.changed();
    return data.results.at(-1)!;
  }
  private async image(job: Job, connection: ImageAiConnection, key?: string) {
    const data = job.record.data,
      signal = job.abort!.signal;
    const current = this.options.images().connections.find((item) => item.id === connection.id);
    if (!current || digest(generationConfigurationSignature(current)) !== data.signature)
      throw new ImageAiError(
        'IMAGE_AI_CONNECTION_FAILED',
        hostText('spaceGeneration.queuedConnectionChanged'),
      );
    signal.throwIfAborted();
    data.view.state = 'running';
    this.changed();
    const stopTimer = deadline(
      connection.timeoutSeconds ? connection.timeoutSeconds * 1000 : undefined,
      () => {
        job.timedOut = true;
        job.abort?.abort(new DOMException('Timeout', 'TimeoutError'));
      },
    );
    try {
      const adapter = this.options.adapter(connection);
      const results = await adapter.generate(
        connection,
        key,
        {
          model: connection.defaultModel,
          prompt: data.draft.text,
          // Older records stored only the resolved settings in the draft.
          options: parseImageOptions(data.imageOptions ?? data.draft.options, connection),
          optionOverrides: data.imageOptions ? data.draft.options : undefined,
          referenceImages: data.remote
            ? []
            : data.references.map((ref) => ({
                bytes: this.bytes(job, ref.id),
                mimeType: ref.mimeType,
              })),
        },
        signal,
        {
          executionId: data.remote?.id,
          received: Object.keys(data.remote?.received ?? {}),
          submitted: (id, seeds) => {
            if (seeds?.length && data.parameters) data.parameters.seed = seeds.join(', ');
            data.remote = { id, received: data.remote?.received ?? {}, complete: false };
            this.checkpoint(job);
          },
          receive: async (key, image) => {
            const result = this.receive(job, image, key);
            if (result && !data.consumer) {
              try {
                signal.throwIfAborted();
                await this.writeResult(job, result);
              } catch (error) {
                this.options.diagnostic(error);
                this.preserveFile(job, result);
                await this.clearStage(job, result);
                this.checkpoint(job);
              }
            }
          },
          progress: () => {},
          complete: () => {
            if (data.remote) data.remote.complete = true;
            this.checkpoint(job);
          },
          cancelRemote: () => !this.closing,
          cancellationFailed: () => {
            data.view.error = hostText('comfyui.cancelUnavailable');
            this.checkpoint(job);
          },
        },
      );
      // Retain the entire response in memory before a storage error can interrupt persistence.
      for (const image of results) this.receive(job, image, undefined, false);
    } finally {
      stopTimer();
    }
    if (job.timedOut) throw new ImageAiError('IMAGE_AI_TIMEOUT', hostText('imageAi.timeout'));
    if (signal.aborted) {
      data.view.state = data.results.some((result) => !result.saved)
        ? 'unsaved'
        : data.results.length && !data.consumer
          ? 'saved'
          : 'canceled';
      return;
    }
    this.releaseGeneration(job);
    await this.save(job);
  }
  private book(panel: SpaceGenerationPanelState, draft: SpaceGenerationDraft) {
    const ref = panel.textReferences.get(draft.references[0]);
    const encoding = ref && (draft.encodings?.[ref.id] ?? ref.detected);
    if (
      !ref ||
      !encoding ||
      draft.references.length !== 1 ||
      !draft.narration ||
      !validTiming(draft.narration)
    )
      throw userError(hostText('spaceGeneration.textReferenceInvalid'));
    let text: string;
    try {
      text = decodeReference(ref.bytes, encoding);
    } catch {
      throw userError(hostText('spaceGeneration.textReferenceInvalid'));
    }
    const split = draft.narrationSplit ?? defaultNarrationSplit;
    if (!validSplit(split)) throw userError(hostText('spaceGeneration.splitInvalid'));
    const lines = narrationPlan(text, split).pieces;
    if (!lines.length) throw userError(hostText('spaceGeneration.required'));
    return { ref, encoding, lines, name: ref.name.replace(/\.[^.]+$/, '') };
  }
  private async sample(
    panel: SpaceGenerationPanelState,
    draft: SpaceGenerationDraft,
    signal: AbortSignal,
  ) {
    this.requireExecution();
    const lines = narrationSample(this.book(panel, draft).lines);
    const audio: Buffer[] = [];
    for (const { text } of lines) {
      signal.throwIfAborted();
      const result = await this.options.tts.generate(
        'host',
        {
          text,
          connectionId: draft.connectionId,
          instructions: draft.instructions,
        },
        signal,
      );
      audio.push(result.bytes);
    }
    return joinNarration(lines, draft.narration!, (i) => audio[i], signal);
  }
  private remix(id: string, timing: NonNullable<SpaceGenerationDraft['narration']>) {
    this.requireSpaceKind('sound');
    this.options.background.assertAccepting();
    const job = this.job(id);
    const data = job.record.data;
    if (
      !data.narration ||
      !validTiming(timing) ||
      !canRemoveSpaceJob(job) ||
      data.narration.parts.length !== data.narration.total
    )
      throw new JobActionError('jobs.stale');
    data.draft.narration = structuredClone(timing);
    job.abort = new AbortController();
    this.run(job, () => this.narrate(job));
    this.changed();
  }
  private async narrate(job: Job) {
    const data = job.record.data;
    const { draft, view } = data;
    const book = data.narration!;
    const signal = job.abort!.signal;
    const ref = data.references[0];
    const text = decodeReference(this.bytes(job, ref.id), draft.encodings![ref.id]);
    // Pre-splitting jobs have exactly one stored clip per non-empty row.
    const lines = book.ranges ? restorePlan(text, book.ranges) : narrationLines(text);
    if (!lines.length || lines.length !== book.total || book.parts.length > book.total)
      throw Error('INVALID_NARRATION');
    view.error = undefined;
    data.errorCode = undefined;
    view.state = 'running';
    const completePart = () => {
      const id = book.pending!;
      if (job.bytes.has(id)) {
        this.preserveFile(job, { id, mimeType: 'audio/wav' });
        job.bytes.delete(id);
      } else this.options.store.read(job.record, id);
      book.parts.push(id);
      delete book.pending;
      this.checkpoint(job);
      this.changed();
    };
    if (book.pending) completePart();
    while (book.parts.length < lines.length) {
      signal.throwIfAborted();
      const connection = this.options.sounds().connections.find((c) => c.id === draft.connectionId);
      if (!connection || digest(generationConfigurationSignature(connection)) !== data.signature)
        throw new TtsError('TTS_INVALID_AUDIO', hostText('spaceGeneration.voiceChanged'));
      const index = book.parts.length;
      await this.options.tts.generate(
        'host',
        {
          text: lines[index].text,
          connectionId: draft.connectionId,
          instructions: draft.instructions,
        },
        signal,
        (state) => {
          view.state = state === 'queued' ? 'queued' : 'running';
          this.changed();
        },
        (audio) => {
          const id = randomUUID();
          job.bytes.set(id, audio.bytes);
          if (!audio.seconds) {
            // TTS also reports malformed responses for rescue. Do not count
            // these as spoken lines or let them block a corrected retry.
            (book.incomplete ??= []).push(id);
            this.preserveFile(job, { id, mimeType: 'audio/wav' });
            job.bytes.delete(id);
            return;
          }
          book.pending = id;
          completePart();
        },
        ({ model, adapter, voice, instructions }) =>
          this.resolvedParameters(job, { model, adapter, voice, format: 'wav' }, instructions),
        this.scheduled.get(job)?.parallel,
      );
      if (book.parts.length === index)
        throw new TtsError('TTS_INVALID_AUDIO', hostText('services.ttsService.invalidWav'));
    }
    view.state = 'running';
    this.changed();
    this.releaseGeneration(job);
    const bytes = await joinNarration(
      lines,
      draft.narration!,
      (i) => this.options.store.read(job.record, book.parts[i]),
      signal,
    );
    this.receive(job, { bytes, mimeType: 'audio/wav' });
    await this.save(job);
  }
  private async sound(job: Job) {
    const data = job.record.data;
    if (!data.consumer) {
      const current = this.options
        .sounds()
        .connections.find((c) => c.id === data.draft.connectionId);
      if (!current || digest(generationConfigurationSignature(current)) !== data.signature)
        throw new TtsError('TTS_NOT_CONFIGURED', hostText('spaceGeneration.queuedVoiceChanged'));
    }
    await this.options.tts.generate(
      'host',
      {
        text: data.draft.text,
        connectionId: data.draft.connectionId,
        instructions: data.draft.instructions,
      },
      job.abort!.signal,
      (state) => {
        data.view.state = state === 'queued' ? 'queued' : 'running';
        this.changed();
      },
      (audio) => {
        this.receive(job, { bytes: audio.bytes, mimeType: 'audio/wav' });
      },
      ({ model, adapter, voice, instructions }) =>
        this.resolvedParameters(job, { model, adapter, voice, format: 'wav' }, instructions),
      this.scheduled.get(job)?.parallel,
    );
    this.releaseGeneration(job);
    if (job.abort!.signal.aborted) {
      data.view.state = data.results.some((result) => !result.saved)
        ? 'unsaved'
        : data.results.length && !data.consumer
          ? 'saved'
          : 'canceled';
      return;
    }
    await this.save(job);
  }
  private async save(job: Job) {
    const data = job.record.data;
    if (!data.results.length) throw Error(hostText('imageAi.invalidResponse'));
    if (data.consumer) {
      this.preserve(job);
      if (data.consumer.retain && data.results.some((result) => !job.durable.has(result.id)))
        throw userError(hostText('generationJobs.storageFailed'));
      for (const result of data.results) result.saved = true;
      data.view.state = 'saved';
      this.checkpoint(job);
      return;
    }
    data.view.state = 'saving';
    data.view.error = undefined;
    this.changed();
    let failure: unknown;
    for (const result of data.results) {
      if (result.saved) continue;
      try {
        job.abort?.signal.throwIfAborted();
        await this.writeResult(job, result);
      } catch (error) {
        failure ??= error;
        if (!result.saved && job.bytes.has(result.id)) {
          try {
            this.preserveFile(job, result);
            await this.clearStage(job, result);
          } catch (storeError) {
            job.storageError = true;
            this.options.diagnostic(storeError);
          }
        }
      }
    }
    if (failure) throw failure;
    data.view.state = 'saved';
    this.checkpointWrite(job);
  }
  private async resultBytes(job: Job, result: Result) {
    if (job.bytes.has(result.id) || job.durable.has(result.id)) return this.bytes(job, result.id);
    if (result.alternate) return readGenerationCopy(result.alternate, this.options.store.directory);
    const destination = job.record.data.destination;
    if (destination) {
      for (const file of [result.intent, result.staged]) {
        if (!file) continue;
        try {
          return await this.spaceFiles.files.read(destination, file);
        } catch {
          /* Try the other recorded file. */
        }
      }
    }
    throw userError(hostText('spaceGeneration.outputUnavailable'));
  }
  private async clearStage(job: Job, result: Result) {
    const destination = job.record.data.destination;
    if (!result.staged || !destination) return;
    try {
      await this.spaceFiles.files.clearStage(destination, result.staged);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.options.diagnostic(error);
        return;
      }
    }
    delete result.staged;
  }
  private checkpointWrite(job: Job) {
    try {
      this.checkpoint(job);
      return true;
    } catch (error) {
      // A journal outage must not prevent handing complete bytes to a writable user folder.
      job.storageError = true;
      this.options.diagnostic(error);
      return false;
    }
  }
  private async writeResult(job: Job, result: Result) {
    const data = job.record.data;
    if (!data.destination) throw Error('MISSING_DESTINATION');
    const bytes = await this.resultBytes(job, result),
      ext = extension(result.mimeType);
    if (!ext) throw Error('INVALID_RESULT');
    if (data.view.media === 'image') {
      if (`image/${imageFormat(bytes)}` !== result.mimeType) throw Error('INVALID_RESULT');
      await this.options.decode(bytes, 64);
    }
    result.intent = await this.spaceFiles.files.save(
      data.destination,
      data.view.name,
      ext,
      !data.draft.name.trim(),
      bytes,
      {
        intent: result.intent,
        staged: result.staged,
        prepare: (intent) => {
          result.intent = intent;
          this.checkpointWrite(job);
        },
        stage: (staged) => {
          result.staged = staged;
          this.checkpointWrite(job);
        },
      },
    );
    result.saved = true;
    const recorded = this.checkpointWrite(job);
    await this.clearStage(job, result);
    if (recorded) this.releaseSavedFallbacks(job);
    job.bytes.delete(result.id);
    this.changed();
  }
  private cancel(id: string) {
    this.cancelDetached(this.job(id));
  }
  private cancelDetached(job: Job) {
    job.abort?.abort();
    if (job.queued) {
      this.releaseGeneration(job);
      job.queued = undefined;
      job.record.data.view.state = 'canceled';
      this.checkpoint(job);
    }
    this.changed();
  }
  private async retry(id: string, resume = false) {
    this.options.background.assertAccepting();
    const job = this.job(id);
    if (job.managing) throw new JobActionError('jobs.stale');
    if (job.task || job.queued) return;
    if (!resume && !job.record.data.results.length) throw userError(hostText('imageAi.missing'));
    job.abort = new AbortController();
    job.timedOut = false;
    if (resume && job.record.data.narration && !job.record.data.results.length) {
      this.requireExecution();
      const book = job.record.data.narration;
      if (book.parts.length === book.total) this.run(job, () => this.narrate(job));
      else this.enqueue(job, () => this.narrate(job));
    } else if (resume && job.record.data.remote && !job.record.data.remote.complete) {
      this.requireExecution();
      const connection = this.options
        .images()
        .connections.find((item) => item.id === job.record.data.draft.connectionId);
      if (
        !connection ||
        digest(generationConfigurationSignature(connection)) !== job.record.data.signature
      )
        throw userError(hostText('comfyui.connectionChanged'));
      const attempt = job.abort;
      const key = connection.authentication === 'bearer' ? await this.options.key(connection) : undefined;
      this.options.background.assertAccepting();
      this.requireExecution();
      if (this.jobs.get(id) !== job || job.abort !== attempt || job.managing || job.task || job.queued || attempt.signal.aborted)
        throw new JobActionError('jobs.stale');
      if (connection.authentication === 'bearer' && !key)
        throw userError(hostText('imageAi.authentication'));
      this.enqueue(job, () => this.image(job, structuredClone(connection), key));
    } else this.run(job, () => this.save(job));
    this.changed();
  }
  stop(panel = this.panel) {
    if (!panel.playback) return;
    panel.playback?.abort.abort();
    panel.playback = undefined;
    this.changed();
  }
  reconcile(keyChanged?: string) {
    for (const job of this.jobs.values()) {
      const consumer = job.record.data.consumer;
      if (consumer && this.options.currentSession) {
        const session = this.options.currentSession(consumer.principal);
        this.cache.clear((id, cachedSession) => id === job.record.id && cachedSession !== session);
        if (session !== consumer.session) {
          if (!consumer.retain) {
            job.removed = true;
            this.jobs.delete(job.record.id);
            job.bytes.clear();
          }
          if (!job.abort?.signal.aborted && (job.task || job.queued)) this.cancelDetached(job);
          continue;
        }
      }
      if (job.record.kind !== 'image' || !(job.task || job.queued)) continue;
      const connection = this.options
        .images()
        .connections.find((connection) => connection.id === job.record.data.draft.connectionId);
      if (
        !connection ||
        keyChanged === connection.id ||
        digest(generationConfigurationSignature(connection)) !== job.record.data.signature
      )
        this.cancel(job.record.id);
    }
  }
  suspend(panel = this.panel) {
    panel.removal = undefined;
    panel.targetJobId = undefined;
    this.stop(panel);
  }
  private actionHost(panel = this.panel): SpaceGenerationActionHost {
    return {
      store: this.options.store,
      background: this.options.background,
      files: () => this.spaceFiles.files,
      jobs: this.jobs,
      references: panel.references,
      textReferences: panel.textReferences,
      drafts: panel.drafts,
      getActive: () => panel.active,
      setActive: (media) => {
        panel.active = media;
      },
      getTargetJobId: () => panel.targetJobId,
      setTargetJobId: (id) => {
        panel.targetJobId = id;
      },
      bumpDraftRevision: () => {
        panel.draftRevision++;
      },
      setError: (error) => {
        panel.error = error;
      },
      getPlayback: () => panel.playback,
      setPlayback: (playback) => {
        panel.playback = playback;
      },
      job: (id) => this.job(id),
      bytes: (job, id) => this.bytes(job, id),
      resultBytes: (job, result) => this.resultBytes(job, result),
      clearStage: (job, result) => this.clearStage(job, result),
      checkpoint: (job) => this.checkpoint(job),
      checkpointWrite: (job) => this.checkpointWrite(job),
      releaseSavedFallbacks: (job) => this.releaseSavedFallbacks(job),
      pruneDraftReferences: (media) => this.pruneDraftReferences(media, panel),
      open: (media, selected, current) => this.open(media, selected, current, panel),
      closePanel: () => this.closePanel(panel),
      stop: () => this.stop(panel),
      sample: (draft, signal) => this.sample(panel, draft, signal),
      remix: (id, timing) => this.remix(id, timing),
      register: (media, draft, location) => this.register(media, draft, location, undefined, panel),
      cancel: (id) => this.cancel(id),
      retry: (id, resume) => this.retry(id, resume),
      changed: () => this.changed(),
      diagnostic: (error) => this.options.diagnostic(error),
      decode: (bytes, maxDimension) => this.options.decode(bytes, maxDimension),
      play: (request) => this.options.play(request),
      failed: (media, message) => this.options.failed(media, message),
      reveal: (file) => this.options.reveal(file),
      openFolder: (directory) => this.options.openFolder(directory),
      openFile: this.options.openFile,
      copyText: this.options.copyText,
      exportOutputs: panel.exportOutputs ?? this.options.export,
    };
  }
  matchesRemoval(id: string, token: string, panel = this.panel) {
    return !!panel.removal && panel.removal.jobId === id && panel.removal.token === token;
  }
  async act(
    action: SpaceGenerationAction,
    folder: SpaceLocation,
    selected: SpaceEntry[],
    current = () => true,
    panel = this.panel,
  ) {
    if (action.kind === 'confirm-remove' || action.kind === 'dismiss-remove') {
      if (!this.matchesRemoval(action.jobId, action.token, panel))
        throw new JobActionError('jobs.stale');
      panel.removal = undefined;
      if (action.kind === 'dismiss-remove') return;
    }
    if (action.kind === 'prepare-remove' || action.kind === 'confirm-remove') {
      const job = this.jobs.get(action.jobId);
      if (
        !current() ||
        !job ||
        job.record.data.view.media !== panel.active ||
        !canRemoveSpaceJob(job)
      )
        throw new JobActionError('jobs.stale');
      this.requireSpaceKind(panel.active);
      if (action.kind === 'prepare-remove') {
        panel.removal = { jobId: action.jobId, token: randomUUID() };
        return { token: panel.removal.token };
      }
      return manageSpaceGenerationJob(this.actionHost(panel), action.jobId, 'remove');
    }
    const media =
      'media' in action
        ? action.media
        : action.kind === 'restore' && this.jobs.get(action.jobId)?.record.data.view.media;
    if (media) this.requireSpaceKind(media);
    return runSpaceGenerationAction(
      this.actionHost(panel),
      action,
      folder,
      selected,
      () => current() && (!media || this.space?.enabled(media) !== false),
    );
  }
  private async manage(id: string, action: JobManagementCommand) {
    return manageSpaceGenerationJob(this.actionHost(), id, action);
  }
  private background(): BackgroundJob[] {
    return buildBackgroundJobs(
      this.jobs.values(),
      !!this.options.export,
      this.options.executionAvailable(),
    );
  }
  private backgroundJob(job: Job): BackgroundJob | undefined {
    return buildBackgroundJob(job, !!this.options.export, this.options.executionAvailable());
  }
  async settle() {
    for (const job of this.jobs.values()) if (job.task || job.queued) this.cancel(job.record.id);
    await Promise.allSettled([...this.jobs.values()].map((job) => job.task));
    if (this.writeRecovery) await Promise.allSettled([this.writeRecovery]);
    for (const job of this.jobs.values()) {
      try {
        this.preserve(job);
      } catch {
        job.storageError = true;
      }
    }
  }
}
