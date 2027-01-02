import { speechAdapterDescriptor } from '../../../shared/speech-adapter-settings';
import { deadline } from '../../core/runtime/deadline';
import { beginAudit, auditOwnerSource, hasSpeechAudit } from '../../core/logging/audit-log';
import { recordSpeechTextEnabled } from '../../core/logging/log-privacy';
import { ttsApiKey } from '../../core/security/tts-secrets';
import { generationConfigurationSignature } from './generation-access';
import { hostText } from '../../../shared/i18n';
import { httpFetch, logHttpErrorBody } from '../../core/runtime/http-client';
import { randomUUID, createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runTtsSequence } from './tts-sequence';
import { waveDuration } from './tts-wave';
import {
  observeGenerationFetch,
  type GenerationRequestObserver,
} from './generation-preview-requests';
import type { SpeechArchiveOptions } from '../../../shared/tts-sequences';
import { parseTtsSequence, type TtsSequenceInput } from '../../../shared/tts-sequences';
import { TtsError } from './tts-error';
import { speechAdapters, type SpeechAdapter } from './speech-adapters';
import {
  parseTtsSettings,
  speechInstructionsEnabled,
  parseTtsVoices,
  selectedTtsServer,
  ttsServerSpeech,
  type TtsConfiguration,
  type TtsConnectionsResult,
  type TtsServer,
  type TtsSettings,
  type TtsVoice,
  type TtsJob,
} from '../../../shared/tts';
export { TtsError } from './tts-error';
const fail = (code: string, message: string): never => {
  throw new TtsError(code, message);
};
export const ttsLimits = {
  capacity: 16,
  voicesMs: 5000,
  records: 512,
  retentionMs: 1800000,
};
/** Finalize the unknown lengths used by streamed RIFF/WAV responses (e.g. Ollama).
 * Only the explicit uint32 sentinel is accepted; all other WAV validation stays strict.
 */
export function finalizeTtsWave(input: Buffer): Buffer {
  if (
    input.length < 44 ||
    input.toString('ascii', 0, 4) !== 'RIFF' ||
    input.toString('ascii', 8, 12) !== 'WAVE' ||
    input.readUInt32LE(4) !== 0xffffffff
  )
    return input;
  const bytes = Buffer.from(input);
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const size = bytes.readUInt32LE(offset + 4);
    if (bytes.toString('ascii', offset, offset + 4) === 'data' && size === 0xffffffff) {
      bytes.writeUInt32LE(bytes.length - offset - 8, offset + 4);
      break;
    }
    if (size > bytes.length - offset - 8) return input;
    offset += 8 + size + (size % 2);
  }
  bytes.writeUInt32LE(bytes.length - 8, 4);
  return bytes;
}
export { waveDuration } from './tts-wave';
export interface TtsInternalOptions {
  sequence?: TtsSequenceInput;
  recording?: SpeechArchiveOptions;
  /** Host-resolved registration for this request. */
  server?: TtsServer;
  configuration?: { settings: TtsSettings; key?: string };
  observeRequest?: GenerationRequestObserver;
  canStart?(): boolean;
  validate?(): void;
  accepted?(id: string): void;
  audio?: { parallel?: boolean; receive(bytes: Buffer, seconds: number): void };
}
interface InternalJob {
  audit?: ReturnType<typeof beginAudit>;
  connectionId?: string;
  view: TtsJob;
  owner: string;
  requestId: string;
  fingerprint: string;
  text?: string;
  voice?: string;
  instructions?: string;
  config?: TtsSettings;
  key?: string;
  abort: AbortController;
  stopTimer?: () => void;
  finished?: Promise<void>;
  ended?: number;
  internal?: TtsInternalOptions;
  wakeSequence?: () => void;
}
export class TtsService {
  private jobs = new Map<string, InternalJob>();
  private listeners = new Set<(owner: string, job: TtsJob) => void>();
  subscribe(callback: (owner: string, job: TtsJob) => void) {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }
  private queue: InternalJob[] = [];
  private active = new Set<InternalJob>();
  private lists = new Map<
    string,
    {
      abort: AbortController;
      promise: Promise<{ voices: TtsVoice[]; source: 'endpoint' | 'manual' }>;
    }
  >();
  private signature: string;
  private epoch = 0;
  private admission: Promise<void> = Promise.resolve();
  private modelLists = new Map<
    string,
    { abort: AbortController; promise: Promise<{ models: TtsVoice[] }> }
  >();
  private closed = false;
  private limits: typeof ttsLimits;
  private adapters: Map<string, SpeechAdapter>;
  constructor(
    private options: {
      settings(): TtsConfiguration;
      key(server: TtsServer): Promise<string | undefined>;
      canUse(owner: string, speak: boolean): boolean;
      play(
        bytes: Buffer,
        seconds: number,
        signal: AbortSignal,
        beforePlay?: () => void,
        onStarted?: () => void,
      ): Promise<void>;
      changed?(): void;
      audit?(owner: string, jobId: string, state: string, code?: string): void;
      sequenceFailed?(owner: string, jobId: string, error: TtsError): void;
      fetcher?: typeof fetch;
      limits?: Partial<typeof ttsLimits>;
      adapters?: SpeechAdapter[];
      sequenceDirectory?: string;
      spaceDirectory?: string;
      archiveFailed?(jobId: string, error: unknown): void;
      soundEnabled?(): boolean;
    },
  ) {
    this.signature = generationConfigurationSignature(options.settings());
    this.limits = { ...ttsLimits, ...options.limits };
    this.adapters = new Map(
      (options.adapters ?? speechAdapters).map((adapter) => [adapter.id, adapter]),
    );
    if (this.adapters.size !== (options.adapters ?? speechAdapters).length)
      throw Error('Duplicate speech adapter');
    // A previous host process may have exited before its temporary spool was removed.
    if (options.sequenceDirectory && fs.existsSync(options.sequenceDirectory))
      for (const entry of fs.readdirSync(options.sequenceDirectory, { withFileTypes: true }))
        if (entry.isDirectory() && /^sequence-[a-zA-Z0-9]+$/.test(entry.name))
          fs.rmSync(path.join(options.sequenceDirectory, entry.name), {
            recursive: true,
            force: true,
          });
  }
  playbackChanged() {
    for (const job of this.jobs.values()) job.wakeSequence?.();
  }
  private adapter(settings: TtsSettings) {
    const adapter = this.adapters.get(settings.adapter?.id ?? 'openai-speech');
    if (!adapter || adapter.schemaVersion !== (settings.adapter?.schemaVersion ?? 1))
      return fail('TTS_ADAPTER_UNSUPPORTED', hostText('services.ttsService.adapterUnsupported'));
    return adapter;
  }
  private apiKey(server: TtsServer) {
    return ttsApiKey(server, () => this.options.key(server));
  }
  private connection(id?: string) {
    const server = selectedTtsServer(this.options.settings(), id);
    if (!server)
      return fail(
        id === undefined ? 'TTS_NOT_CONFIGURED' : 'NOT_FOUND',
        hostText('settings.ttsServers.missingServer'),
      );
    return server;
  }
  connections(owner: string): TtsConnectionsResult {
    this.authorize(owner, false);
    const config = this.options.settings();
    return {
      connections: config.connections.map(({ id, name }) => ({ id, name })),
      ...(config.defaultConnectionId === undefined
        ? {}
        : { defaultConnectionId: config.defaultConnectionId }),
    };
  }
  private config(requireModel = true, configuration?: { settings: TtsSettings }, id?: string) {
    const config = parseTtsSettings(
      configuration?.settings ?? ttsServerSpeech(this.connection(id)),
    );
    if (!config.baseUrl) fail('TTS_NOT_CONFIGURED', hostText('services.ttsService.configure'));
    this.adapter(config);
    if (requireModel) {
      try {
        speechAdapterDescriptor(config.adapter)?.speech?.validateGeneration?.(config);
      } catch {
        fail('TTS_NOT_CONFIGURED', hostText('services.ttsService.configure'));
      }
    }
    return config;
  }
  private authorize(owner: string, speak: boolean) {
    if (this.closed) fail('NOT_READY', hostText('services.ttsService.closed'));
    if (!this.options.canUse(owner, speak))
      fail('API_DISABLED', hostText('services.ttsService.permission'));
  }
  private prune() {
    const ended = [...this.jobs.values()]
      .filter((j) => j.ended !== undefined)
      .sort((a, b) => a.ended! - b.ended!);
    for (let i = 0; i < ended.length; i++)
      if (
        Date.now() - ended[i].ended! >= this.limits.retentionMs ||
        i < ended.length - this.limits.records
      )
        this.jobs.delete(ended[i].view.jobId);
  }
  /** Host-only generation uses the same request, credentials, queue and validation as speech. */
  generate(
    owner: string,
    input: Record<string, unknown>,
    signal: AbortSignal,
    progress?: (state: 'queued' | 'generating') => void,
    receive?: (audio: { bytes: Buffer; seconds: number }) => void,
    resolved?: (value: {
      model?: string;
      voice?: string;
      instructions?: string;
      adapter: string;
    }) => void,
    parallel = false,
  ) {
    return new Promise<{ bytes: Buffer; seconds: number }>((resolve, reject) => {
      if (signal.aborted) return reject(new DOMException('Cancelled', 'AbortError'));
      let id: string | undefined;
      let audio: { bytes: Buffer; seconds: number } | undefined;
      const abort = () => {
        if (id) void this.stop(owner, id).catch(() => {});
      };
      const unsubscribe = this.subscribe((jobOwner, job) => {
        if (jobOwner !== owner || job.jobId !== id) return;
        if (job.state === 'queued' || job.state === 'generating') progress?.(job.state);
        if (!['completed', 'failed', 'canceled'].includes(job.state)) return;
        unsubscribe();
        signal.removeEventListener('abort', abort);
        const complete = () => {
          if (job.state === 'completed' && audio) resolve(audio);
          else if (job.state === 'canceled') reject(new DOMException('Cancelled', 'AbortError'));
          else
            reject(
              new TtsError(
                job.error?.code ?? 'TTS_INVALID_AUDIO',
                job.error?.message ?? hostText('services.ttsService.failed'),
              ),
            );
        };
        // Cancellation acknowledgement can precede the final response callback.
        // Keep the generation job alive until the underlying operation has settled.
        void Promise.resolve(this.jobs.get(job.jobId)?.finished).then(complete, complete);
      });
      void this.speak(
        owner,
        { ...input, requestId: randomUUID() },
        {
          validate: () => signal.throwIfAborted(),
          accepted: (jobId) => {
            id = jobId;
            const job = this.jobs.get(id);
            if (job?.config) {
              const adapter = speechAdapterDescriptor(job.config.adapter);
              resolved?.({
                adapter: adapter?.id ?? 'openai-speech',
                model: adapter?.controls?.(job.config.adapter?.config ?? {}).includes('model')
                  ? job.config.model
                  : undefined,
                voice: job.voice,
                instructions: job.instructions,
              });
            }
            progress?.('queued');
            signal.addEventListener('abort', abort, { once: true });
            if (signal.aborted) abort();
          },
          audio: {
            parallel,
            receive: (bytes, seconds) => {
              audio = { bytes, seconds };
              receive?.(audio);
            },
          },
        },
      ).catch((error) => {
        unsubscribe();
        reject(error);
      });
    });
  }
  async speakSelected(
    owner: string,
    input: Record<string, unknown>,
    requestId: string = randomUUID(),
  ) {
    if (
      Object.keys(input).some(
        (key) => !['connectionId', 'connectionName', 'text', 'instructions'].includes(key),
      ) ||
      (input.connectionName !== undefined && typeof input.connectionName !== 'string') ||
      (input.connectionId !== undefined &&
        (typeof input.connectionId !== 'string' ||
          !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(input.connectionId)))
    )
      fail('INVALID_ARGUMENT', hostText('services.ttsService.requestFormat'));
    const settings = this.options.settings();
    const server =
      input.connectionId !== undefined
        ? settings.connections.find((entry) => entry.id === input.connectionId)
        : (settings.connections.find((entry) => entry.name === input.connectionName) ??
          selectedTtsServer(settings));
    if (!server)
      fail(
        input.connectionId === undefined ? 'TTS_NOT_CONFIGURED' : 'NOT_FOUND',
        hostText('settings.ttsServers.missingServer'),
      );
    await this.speak(
      owner,
      { text: input.text, instructions: input.instructions, connectionId: server!.id, requestId },
      { server: structuredClone(server!) },
    );
    return { accepted: true };
  }
  async speakSequence(
    owner: string,
    input: Record<string, unknown>,
    requestId: string = randomUUID(),
    recording?: SpeechArchiveOptions,
    validate?: () => void,
  ) {
    let plan: TtsSequenceInput;
    try {
      plan = parseTtsSequence(input);
    } catch {
      return fail('INVALID_ARGUMENT', hostText('services.ttsService.requestFormat'));
    }
    const configuration = this.options.settings();
    const { connectionId, connectionName, connectionNameMatch } = plan;
    const server =
      connectionId !== undefined
        ? configuration.connections.find((entry) => entry.id === connectionId)
        : (configuration.connections.find(({ name }) =>
            connectionNameMatch === 'prefix'
              ? !!connectionName && name.startsWith(connectionName)
              : name === connectionName,
          ) ?? selectedTtsServer(configuration));
    if (!server)
      return fail(
        connectionId === undefined ? 'TTS_NOT_CONFIGURED' : 'NOT_FOUND',
        hostText('settings.ttsServers.missingServer'),
      );
    const receipt = await this.speak(
      owner,
      {
        text: plan.segments[0],
        connectionId: server.id,
        instructions: plan.instructions,
        requestId,
      },
      { server: structuredClone(server), sequence: plan, recording, validate },
    );
    return {
      sequenceId: receipt.jobId as string,
      state: receipt.state as TtsJob['state'],
      completion: 'accepted' as const,
    };
  }
  getSequence(owner: string, id: unknown) {
    const { jobId, ...job } = this.get(owner, id);
    if (!job.sequence) return fail('NOT_FOUND', hostText('services.ttsService.jobMissing'));
    return { sequenceId: jobId, ...job };
  }
  async stopSequence(owner: string, id: unknown) {
    this.getSequence(owner, id);
    await this.stop(owner, id);
    return this.getSequence(owner, id);
  }
  async speak(
    owner: string,
    input: Record<string, unknown>,
    internal?: TtsInternalOptions,
  ): Promise<Record<string, unknown>> {
    this.authorize(owner, true);
    const { text, connectionId, instructions, requestId } = input;
    if (
      Object.keys(input).some(
        (k) => !['text', 'connectionId', 'instructions', 'requestId'].includes(k),
      ) ||
      (instructions !== undefined && typeof instructions !== 'string') ||
      typeof text !== 'string' ||
      !text.trim() ||
      typeof requestId !== 'string' ||
      !requestId ||
      requestId.length > 100 ||
      (connectionId !== undefined &&
        (typeof connectionId !== 'string' ||
          !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(connectionId)))
    )
      fail('INVALID_ARGUMENT', hostText('services.ttsService.requestFormat'));
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          text,
          connectionId,
          instructions,
          configuration: internal?.configuration?.settings,
          generationOnly: !!internal?.audio,
          sequence: internal?.sequence,
          recording: internal?.recording,
        }),
      )
      .digest('hex');
    this.prune();
    const previousJob = () => {
      const previous = [...this.jobs.values()].find(
        (j) => j.owner === owner && j.requestId === requestId,
      );
      if (previous) {
        if (previous.fingerprint !== fingerprint)
          fail('TTS_REQUEST_CONFLICT', hostText('services.ttsService.requestIdConflict'));
        return { ...previous.view, completion: 'accepted' };
      }
    };
    const prior = previousJob();
    if (prior) return prior;
    const selectedServer =
      internal?.server ??
      (internal?.configuration ? undefined : this.connection(connectionId as string | undefined));
    const selectedId = internal?.configuration ? undefined : selectedServer!.id;

    const config = this.config(
      true,
      internal?.configuration ??
        (selectedServer ? { settings: ttsServerSpeech(selectedServer) } : undefined),
      connectionId as string | undefined,
    );
    const selectedInstructions = !speechInstructionsEnabled(config)
      ? ''
      : [
          config.alwaysInstructions,
          (instructions as string | undefined) ?? config.defaultInstructions,
        ]
          .filter((part) => part.trim())
          .join('\n');
    const epoch = this.epoch;
    // Preserve submission order when a later server can resolve its key first.
    const priorAdmission = internal?.audio ? undefined : this.admission;
    const lookup = internal?.configuration
      ? Promise.resolve(internal.configuration.key)
      : this.apiKey(selectedServer!);
    let key: string | undefined;
    try {
      if (priorAdmission) {
        const ordered = Promise.allSettled([priorAdmission, lookup]);
        this.admission = ordered.then(() => {});
        const [, result] = await ordered;
        if (result.status === 'rejected') throw result.reason;
        key = result.value;
      } else key = await lookup;
    } catch {
      fail('TTS_AUTH_FAILED', hostText('services.ttsService.apiKey'));
    }
    this.authorize(owner, true);
    internal?.validate?.();
    if (epoch !== this.epoch) throw new DOMException('Cancelled', 'AbortError');
    const existing = previousJob();
    if (existing) return existing;
    if (
      !internal?.audio &&
      [...this.jobs.values()].filter((j) => !j.ended && !j.internal?.audio).length >=
        this.limits.capacity
    )
      fail('TTS_QUEUE_FULL', hostText('services.ttsService.queueLimit'));
    const now = new Date().toISOString();
    const j: InternalJob = {
      owner,
      connectionId: selectedId,
      internal: internal && { ...internal, validate: undefined, accepted: undefined },
      requestId: requestId as string,
      fingerprint,
      text: text as string,
      voice: config.defaultVoice,
      instructions: selectedInstructions,
      config,
      key,
      abort: new AbortController(),
      view: { jobId: randomUUID(), state: 'queued', createdAt: now, updatedAt: now },
    };
    if (internal?.sequence)
      j.view.sequence = {
        generated: 0,
        played: 0,
        parts: internal.sequence.segments.map(() => ({
          generation: 'pending',
          playback: 'pending',
        })),
      };
    j.audit = beginAudit({
      source: auditOwnerSource(
        owner,
        ['host', 'notification-preview'].includes(owner) ? 'host' : 'automation',
      ),
      name: 'tts.job',
      jobId: j.view.jobId,
      clientRequestId: j.requestId,
      request: internal?.audio ? { text, instructions } : { instructions },
      speech:
        internal?.audio || hasSpeechAudit()
          ? undefined
          : {
              text: recordSpeechTextEnabled()
                ? ((internal?.sequence?.segments.join('\n') ?? text) as string)
                : undefined,
            },
      secrets: key ? [key] : [],
      destination: {
        kind: 'tts',
        id: selectedId,
        name: selectedServer?.name ?? 'preview',
        identitySource: 'host-registry',
      },
    });
    j.audit.start();
    j.audit.emit({
      event: 'state',
      status: 'accepted',
      stage: 'queued',
      resolved: {
        model: config.model,
        voice: config.defaultVoice,
        instructions: selectedInstructions,
      },
    });
    this.jobs.set(j.view.jobId, j);
    try {
      internal?.accepted?.(j.view.jobId);
    } catch (error) {
      this.cancel(j);
      throw error;
    }
    this.queue.push(j);
    this.options.changed?.();
    // Deliver the receipt before generation listeners can run or cancel the job.
    setImmediate(() => this.pump());
    return { ...j.view, completion: 'accepted' };
  }
  get(owner: string, id: unknown): TtsJob {
    this.prune();
    const j = typeof id === 'string' ? this.jobs.get(id) : undefined;
    if (!j || j.owner !== owner) fail('NOT_FOUND', hostText('services.ttsService.jobMissing'));
    return structuredClone(j!.view);
  }
  async stop(owner: string, id: unknown): Promise<TtsJob> {
    this.get(owner, id);
    const j = this.jobs.get(id as string)!;
    this.cancel(j);
    await j.finished;
    return this.get(owner, id);
  }
  private state(j: InternalJob, state: TtsJob['state']) {
    j.view.state = state;
    j.view.updatedAt = new Date().toISOString();
    j.audit?.emit({
      event: 'state',
      stage: state,
      status:
        state === 'completed'
          ? 'succeeded'
          : state === 'failed'
            ? 'failed'
            : state === 'canceled'
              ? 'cancelled'
              : 'accepted',
      error: j.view.error,
      evidence:
        state === 'completed'
          ? {
              playback: j.internal?.audio ? 'not-requested' : 'player-completed',
              physicalOutput: 'unconfirmed',
            }
          : undefined,
    });
    for (const listener of this.listeners) listener(j.owner, structuredClone(j.view));
    this.options.changed?.();
  }
  private finish(j: InternalJob, state: 'completed' | 'failed' | 'canceled', error?: TtsError) {
    if (j.ended !== undefined) return;
    j.stopTimer?.();
    j.ended = Date.now();
    if (error) j.view.error = { code: error.code, message: error.message };
    j.text = j.voice = j.key = j.instructions = undefined;
    j.config = undefined;
    this.state(j, state);
    j.audit?.releaseSecrets();
    j.internal = undefined;
    this.options.audit?.(j.owner, j.view.jobId, state, error?.code);
    if (state === 'failed' && error && j.view.sequence)
      this.options.sequenceFailed?.(j.owner, j.view.jobId, error);
    this.prune();
  }
  private cancel(j: InternalJob) {
    if (j.ended !== undefined) return;
    j.abort.abort();
    this.queue = this.queue.filter((v) => v !== j);
    this.finish(j, 'canceled');
  }
  reconcile(keyChanged = false) {
    const signature = generationConfigurationSignature(this.options.settings());
    const changed = keyChanged || signature !== this.signature;
    this.signature = signature;
    if (changed) this.epoch++;
    for (const j of this.jobs.values())
      if (
        !j.ended &&
        (!this.options.canUse(j.owner, true) ||
          // Speech owns its accepted settings/key snapshot through the final part.
          // The generation-only requests keep their existing cancellation policy.
          (changed && !!j.internal?.audio))
      )
        this.cancel(j);
    for (const [owner, list] of this.lists)
      if (changed || !this.options.canUse(owner, false)) list.abort.abort();
    for (const [owner, list] of this.modelLists)
      if (changed || !this.options.canUse(owner, false)) list.abort.abort();
  }
  async stopAll() {
    this.epoch++;
    for (const j of this.jobs.values()) this.cancel(j);
    await Promise.all([...this.active].map((job) => job.finished));
  }
  async close() {
    this.closed = true;
    for (const v of this.lists.values()) v.abort.abort();
    for (const v of this.modelLists.values()) v.abort.abort();
    await this.stopAll();
  }
  private pump() {
    if (this.closed) return;
    // Playback keeps its FIFO. Independent generation-only connections can receive audio concurrently.
    const waiting = new Set<string | undefined>();
    let playbackPending = [...this.active].some((job) => !job.internal?.audio);
    for (const job of [...this.queue]) {
      const index = this.queue.indexOf(job);
      if (index < 0) continue;
      const playback = !job.internal?.audio;
      const blocked =
        waiting.has(job.connectionId) ||
        (playback && playbackPending) ||
        [...this.active].some(
          (a) =>
            a.connectionId === job.connectionId &&
            !(a.internal?.audio?.parallel && job.internal?.audio?.parallel),
        );
      if (playback) playbackPending = true;
      if (blocked) {
        waiting.add(job.connectionId);
        continue;
      }
      this.queue.splice(index, 1);
      this.active.add(job);
      let running: Promise<void>;
      try {
        running = job.audit ? job.audit.run(() => this.run(job)) : this.run(job);
      } catch {
        this.active.delete(job);
        if (job.ended === undefined)
          this.finish(
            job,
            'failed',
            new TtsError('TTS_PLAYBACK_FAILED', hostText('services.ttsService.failed')),
          );
        queueMicrotask(() => this.pump());
        continue;
      }
      job.finished = running.finally(() => {
        this.active.delete(job);
        queueMicrotask(() => this.pump());
      });
    }
  }
  private checkStart(j: InternalJob) {
    if (j.ended !== undefined || j.internal?.canStart?.() === false) {
      this.cancel(j);
      throw new TtsError('TTS_START_CANCELED', hostText('services.ttsService.cancelled'));
    }
  }
  private async run(j: InternalJob) {
    if (j.internal?.sequence) return this.runSequence(j, j.internal.sequence);
    const capture = j.internal?.audio;
    const config = j.config,
      text = j.text,
      voice = j.voice,
      instructions = j.instructions,
      key = j.key;
    try {
      this.authorize(j.owner, true);

      this.checkStart(j);
      if (!config || text === undefined || voice === undefined || instructions === undefined) {
        this.cancel(j);
        return;
      }
      this.state(j, 'generating');
      if (j.ended !== undefined) return;
      const controller = j.abort;
      j.stopTimer = deadline(config.timeoutSeconds ? config.timeoutSeconds * 1000 : undefined, () =>
        controller.abort(new DOMException('Timeout', 'TimeoutError')),
      );
      const received = await this.adapter(config).generate(
        config,
        {
          text,
          voice,
          instructions,
        },
        {
          key,
          signal: controller.signal,
          download: (url, init) => this.download(url, init, false, j.internal?.observeRequest),
          json: async (url, init) => {
            const bytes = await this.download(url, init, 'json', j.internal?.observeRequest);
            try {
              return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
            } catch {
              return fail('TTS_INVALID_RESPONSE', hostText('services.ttsService.responseFormat'));
            }
          },
        },
      );
      j.stopTimer?.();
      let bytes: Buffer;
      try {
        bytes = finalizeTtsWave(received);
      } catch (error) {
        capture?.receive(received, 0);
        throw error;
      }
      const seconds = waveDuration(bytes);
      // File generation preserves complete audio before cancellation/permission checks.
      capture?.receive(bytes, seconds);
      if (j.ended !== undefined) return;
      this.authorize(j.owner, true);

      this.checkStart(j);
      if (!capture) {
        this.state(j, 'waitingPlayback');
        if (j.ended === undefined)
          await this.options.play(bytes, seconds, controller.signal, () => {
            this.authorize(j.owner, true);

            this.checkStart(j);
            this.state(j, 'playing');
          });
      }
      if (j.ended === undefined) this.finish(j, 'completed');
    } catch (error) {
      if (j.ended === undefined)
        this.finish(
          j,
          'failed',
          error instanceof TtsError
            ? error
            : new TtsError('TTS_PLAYBACK_FAILED', hostText('services.ttsService.failed')),
        );
    } finally {
      j.stopTimer?.();
    }
  }
  private async runSequence(j: InternalJob, plan: TtsSequenceInput) {
    const config = j.config,
      key = j.key,
      voice = j.voice,
      instructions = j.instructions;
    try {
      this.authorize(j.owner, true);
      this.checkStart(j);
      if (!config || voice === undefined || instructions === undefined) {
        this.cancel(j);
        return;
      }
      this.state(j, 'generating');
      if (j.ended !== undefined) return;
      await runTtsSequence({
        plan,
        recording: j.internal?.recording && {
          ...j.internal.recording,
          server: j.internal.server!.name,
          space: this.options.spaceDirectory ?? '',
          createdAt: j.view.createdAt,
          failed: (error) => this.options.archiveFailed?.(j.view.jobId, error),
        },
        directory:
          this.options.sequenceDirectory ??
          path.join(os.tmpdir(), `appdock-tts-sequences-${process.pid}`),
        signal: j.abort.signal,
        progress: j.view.sequence!,
        enabled: () => this.options.soundEnabled?.() !== false,
        wake: (listener) => {
          j.wakeSequence = listener;
          return () => {
            j.wakeSequence = undefined;
          };
        },
        changed: (state) => {
          if (j.ended === undefined) this.state(j, state ?? j.view.state);
        },
        generate: async (text, signal) => {
          this.authorize(j.owner, true);
          this.checkStart(j);
          const controller = new AbortController();
          const abort = () => controller.abort();
          signal.addEventListener('abort', abort, { once: true });
          if (signal.aborted) controller.abort();
          const stop = deadline(
            config.timeoutSeconds ? config.timeoutSeconds * 1000 : undefined,
            () => controller.abort(new DOMException('Timeout', 'TimeoutError')),
          );
          try {
            const received = await this.adapter(config).generate(
              config,
              { text, voice, instructions },
              {
                key,
                signal: controller.signal,
                download: (url, init) => this.download(url, init, false),
                json: async (url, init) => {
                  const bytes = await this.download(url, init, 'json');
                  try {
                    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
                  } catch {
                    return fail(
                      'TTS_INVALID_RESPONSE',
                      hostText('services.ttsService.responseFormat'),
                    );
                  }
                },
              },
            );
            const bytes = finalizeTtsWave(received);
            return { bytes, seconds: waveDuration(bytes) };
          } finally {
            stop();
            signal.removeEventListener('abort', abort);
          }
        },
        play: async (file, seconds, signal, beforePlay, onStarted) => {
          const bytes = await fs.promises.readFile(file);
          this.checkStart(j);
          await this.options.play(
            bytes,
            seconds,
            signal,
            () => {
              this.authorize(j.owner, true);
              this.checkStart(j);
              beforePlay();
            },
            onStarted,
          );
        },
      });
      if (j.ended === undefined) this.finish(j, 'completed');
    } catch (error) {
      if (j.ended === undefined)
        this.finish(
          j,
          'failed',
          error instanceof TtsError
            ? error
            : new TtsError('TTS_PLAYBACK_FAILED', hostText('services.ttsService.failed')),
        );
    }
  }
  private async download(
    url: string,
    init: RequestInit,
    voices: boolean | 'models' | 'json',
    observer?: GenerationRequestObserver,
  ): Promise<Buffer> {
    const invalidCode =
      voices === 'json'
        ? 'TTS_INVALID_RESPONSE'
        : voices === 'models'
          ? 'TTS_INVALID_MODELS'
          : voices
            ? 'TTS_INVALID_VOICES'
            : 'TTS_INVALID_AUDIO';
    let response: Response | undefined;
    try {
      response = await httpFetch(
        'tts',
        observeGenerationFetch(this.options.fetcher ?? fetch, observer),
        url,
        {
          ...init,
          redirect: 'error',
        },
      );
      if (!response.ok) {
        const s = response.status;
        if (s === 401 || s === 403)
          fail('TTS_AUTH_FAILED', hostText('services.ttsService.authentication'));
        if (s === 429) fail('TTS_RATE_LIMITED', hostText('services.ttsService.rateLimited'));
        if ((voices === true || voices === 'models') && [404, 405].includes(s))
          fail(
            voices === 'models' ? 'TTS_MODELS_UNSUPPORTED' : 'TTS_VOICES_UNSUPPORTED',
            voices === 'models'
              ? hostText('services.ttsService.modelsUnsupported')
              : hostText('services.ttsService.voicesUnsupported'),
          );
        fail('TTS_SERVER_ERROR', hostText('services.ttsService.httpError', { status: String(s) }));
      }
      const mime = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
      if (!voices && (mime === 'application/json' || mime.endsWith('+json'))) {
        logHttpErrorBody('tts', response.status, await response.text());
        fail(invalidCode, hostText('services.ttsService.responseFormat'));
      }
      if (
        voices
          ? mime !== 'application/json'
          : ![
              'audio/wav',
              'audio/x-wav',
              'audio/wave',
              'audio/vnd.wave',
              'application/octet-stream',
            ].includes(mime)
      )
        fail(invalidCode, hostText('services.ttsService.responseFormat'));
      if (!response.body) fail(invalidCode, hostText('services.ttsService.emptyResponse'));
      const reader = response.body!.getReader(),
        chunks: Buffer[] = [];
      let size = 0;
      try {
        for (;;) {
          const next = await reader.read();
          if (next.done) break;
          size += next.value.length;
          chunks.push(Buffer.from(next.value));
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      const bytes = Buffer.concat(chunks, size);
      if (voices) logHttpErrorBody('tts', response.status, bytes.toString('utf8'));
      return bytes;
    } catch (error) {
      if (error instanceof TtsError) throw error;
      if (init.signal?.aborted)
        fail('TTS_TIMEOUT', hostText('services.ttsService.responseTimeout'));
      return fail('TTS_CONNECTION_FAILED', hostText('services.ttsService.connectionFailed'));
    } finally {
      if (response?.body && !response.body.locked) await response.body.cancel().catch(() => {});
    }
  }
  models(
    owner: string,
    configuration?: { settings: TtsSettings; key?: string },
  ): Promise<{ models: TtsVoice[] }> {
    this.authorize(owner, false);

    const config = this.config(false, configuration);
    const adapter = this.adapter(config);
    if (!adapter.canList(config, 'models'))
      return Promise.reject(
        new TtsError('TTS_MODELS_UNSUPPORTED', hostText('services.ttsService.modelsUnsupported')),
      );
    const existing = this.modelLists.get(owner);
    if (existing && !existing.abort.signal.aborted) {
      if (!configuration) return existing.promise;
      existing.abort.abort();
    }
    const abort = new AbortController();
    const promise = (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        let key: string | undefined;
        try {
          key = configuration ? configuration.key : await this.apiKey(this.connection());
        } catch {
          fail('TTS_AUTH_FAILED', hostText('services.ttsService.apiKey'));
        }
        if (abort.signal.aborted)
          fail('TTS_TIMEOUT', hostText('services.ttsService.modelsCancelled'));
        this.authorize(owner, false);
        timer = setTimeout(
          () => abort.abort(new DOMException('Timeout', 'TimeoutError')),
          this.limits.voicesMs,
        );
        let models: TtsVoice[];
        try {
          models = parseTtsVoices(
            await adapter.list(config, 'models', {
              key,
              signal: abort.signal,
              download: (url, init) => this.download(url, init, 'models'),
            }),
          );
        } catch (error) {
          if (error instanceof TtsError) throw error;
          return fail('TTS_INVALID_MODELS', hostText('services.ttsService.modelsFormat'));
        }
        if (abort.signal.aborted)
          fail('TTS_TIMEOUT', hostText('services.ttsService.modelsCancelled'));
        this.authorize(owner, false);

        return { models };
      } finally {
        clearTimeout(timer);
        if (this.modelLists.get(owner)?.abort === abort) this.modelLists.delete(owner);
      }
    })();
    this.modelLists.set(owner, { abort, promise });
    return promise;
  }
  voices(
    owner: string,
    configuration?: { settings: TtsSettings; key?: string },
  ): Promise<{ voices: TtsVoice[]; source: 'endpoint' | 'manual' }> {
    this.authorize(owner, false);

    const config = parseTtsSettings(configuration?.settings ?? ttsServerSpeech(this.connection()));
    if (config.voicesSource === 'manual')
      return Promise.resolve({ voices: config.manualVoices, source: 'manual' });
    const adapter = this.adapter(config);
    if (!adapter.canList(config, 'voices'))
      return Promise.reject(
        new TtsError('TTS_VOICES_UNSUPPORTED', hostText('services.ttsService.voicesUnsupported')),
      );
    if (!config.baseUrl)
      fail('TTS_NOT_CONFIGURED', hostText('services.ttsService.configureConnection'));
    const existing = this.lists.get(owner);
    if (existing && !existing.abort.signal.aborted) {
      if (!configuration) return existing.promise;
      existing.abort.abort();
    }
    const abort = new AbortController();
    const promise = (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        let key: string | undefined;
        try {
          key = configuration ? configuration.key : await this.apiKey(this.connection());
        } catch {
          fail('TTS_AUTH_FAILED', hostText('services.ttsService.apiKey'));
        }
        if (abort.signal.aborted)
          fail('TTS_TIMEOUT', hostText('services.ttsService.voicesCancelled'));
        this.authorize(owner, false);
        timer = setTimeout(
          () => abort.abort(new DOMException('Timeout', 'TimeoutError')),
          this.limits.voicesMs,
        );
        let voices: TtsVoice[];
        try {
          voices = parseTtsVoices(
            await adapter.list(config, 'voices', {
              key,
              signal: abort.signal,
              download: (url, init) => this.download(url, init, true),
            }),
          );
        } catch (error) {
          if (error instanceof TtsError) throw error;
          return fail('TTS_INVALID_VOICES', hostText('services.ttsService.voicesFormat'));
        }
        if (abort.signal.aborted)
          fail('TTS_TIMEOUT', hostText('services.ttsService.voicesCancelled'));
        this.authorize(owner, false);

        return { voices, source: 'endpoint' as const };
      } finally {
        clearTimeout(timer);
        if (this.lists.get(owner)?.abort === abort) this.lists.delete(owner);
      }
    })();
    this.lists.set(owner, { abort, promise });
    return promise;
  }
}
