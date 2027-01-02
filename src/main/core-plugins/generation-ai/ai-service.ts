import { generationConfigurationSignature } from './generation-access';
import { deadline } from '../../core/runtime/deadline';
import { beginAudit, auditOwnerSource } from '../../core/logging/audit-log';
import { hostText } from '../../../shared/i18n';
import { createHash, randomUUID } from 'node:crypto';
import {
  aiObject,
  aiString,
  aiMessages,
  parseAiSettings,
  aiTokenLimit,
  aiTimeoutLimits,
  type AiConnectionSettings,
  type AiSettings,
  type AiJob,
  type AiGenerateInput,
} from '../../../shared/ai';
import { AiError, aiFail } from './ai-openai-chat';
import type { GenerationRequestObserver } from './generation-preview-requests';
import {
  textAdapters,
  selectTextAdapter,
  type TextAdapter,
  type TextAdapterRequest,
} from './text-adapters';
export const aiLimits = {
  modelMs: 5000,
  modelLists: 8,
};
type Record = {
  parallel?: boolean;
  audit?: ReturnType<typeof beginAudit>;
  owner: string;
  connectionId: string;
  requestId: string;
  fingerprint: string;
  view: AiJob;
  c?: AiConnectionSettings;
  request?: TextAdapterRequest;
  observeRequest?: GenerationRequestObserver;
  key?: string;
  abort: AbortController;
  stopTimer?: () => void;
  finished?: (job: AiJob) => void;
  progress?: () => void;
  receivePartialText?: (text: string) => void;
  ended?: number;
  timeoutMs: number;
  configSignature: string;
};
type Kind = 'generate' | 'models' | 'read' | 'cancel';
export class AiService {
  private records = new Map<string, Record>();
  private queue: Record[] = [];
  private active = new Set<Record>();
  private lists = new Map<
    string,
    { owner: string; c: AiConnectionSettings; abort: AbortController; promise: Promise<unknown> }
  >();
  private closed = false;
  private limits: typeof aiLimits;
  private adapters: TextAdapter[];
  private signature: string;
  constructor(
    private options: {
      settings(): AiSettings;
      key(c: AiConnectionSettings): Promise<string | undefined>;
      canUse(owner: string, kind: Kind): boolean;
      changed?(): void;
      audit?(owner: string, id: string, state: string, code?: string): void;
      failed?(owner: string, id: string, error: { code: string; message: string }): void;
      fetcher?: typeof fetch;
      adapters?: TextAdapter[];
      limits?: Partial<typeof aiLimits>;
    },
  ) {
    this.limits = { ...aiLimits, ...options.limits };
    this.adapters = options.adapters ?? textAdapters(options.fetcher);
    if (new Set(this.adapters.map((adapter) => adapter.id)).size !== this.adapters.length)
      throw Error('Duplicate text adapter');
    this.signature = generationConfigurationSignature(options.settings());
  }
  private authorize(owner: string, kind: Kind) {
    if (this.closed) aiFail('NOT_READY', hostText('services.aiService.closed'));
    if (!this.options.canUse(owner, kind))
      aiFail('API_DISABLED', hostText('services.aiService.permission'));
  }
  private connection(id: unknown) {
    const settings = parseAiSettings(this.options.settings());
    const selected = id ?? settings.defaultConnectionId;
    if (id !== undefined && (typeof id !== 'string' || !id))
      aiFail('INVALID_ARGUMENT', hostText('services.aiService.connectionId'));
    const c = settings.connections.find((c) => c.id === selected);
    if (!c || !c.baseUrl)
      return aiFail('AI_NOT_CONFIGURED', hostText('services.aiService.configureConnection'));
    return c;
  }
  private async apiKey(c: AiConnectionSettings) {
    let key: string | undefined;
    try {
      key = c.authentication === 'bearer' ? await this.options.key(c) : undefined;
    } catch {
      return aiFail('AI_AUTH_FAILED', hostText('services.aiService.resetKey'));
    }
    if (c.authentication === 'bearer' && !key)
      aiFail('AI_AUTH_FAILED', hostText('services.aiService.configureKey'));
    return key;
  }
  async generate(
    owner: string,
    value: unknown,
    observeRequest?: GenerationRequestObserver,
    signal?: AbortSignal,
  ): Promise<AiJob & { completion: 'accepted' }> {
    this.authorize(owner, 'generate');
    if (
      !aiObject(value) ||
      Object.keys(value).some(
        (k) =>
          ![
            'requestId',
            'connectionId',
            'additionalPrompt',
            'input',
            'timeoutMs',
            'maxOutputTokens',
          ].includes(k),
      ) ||
      typeof value.requestId !== 'string' ||
      !value.requestId ||
      value.requestId.length > 100 ||
      /[\x00-\x1f\x7f]/.test(value.requestId) ||
      (value.additionalPrompt !== undefined && !aiString(value.additionalPrompt)) ||
      !aiString(value.input ?? '') ||
      (value.timeoutMs !== undefined &&
        (!Number.isInteger(value.timeoutMs) ||
          Number(value.timeoutMs) < aiTimeoutLimits.minimumSeconds * 1000 ||
          Number(value.timeoutMs) > aiTimeoutLimits.maximumSeconds * 1000)) ||
      (value.maxOutputTokens !== undefined && !aiTokenLimit(value.maxOutputTokens))
    )
      return aiFail('INVALID_ARGUMENT', hostText('services.aiService.requestFormat'));
    const input = {
      ...value,
      additionalPrompt: value.additionalPrompt,
      input: value.input ?? '',
    } as unknown as AiGenerateInput & { input: string };
    // Canonical fields make idempotency independent of JSON property order.
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          input.connectionId ?? null,
          input.additionalPrompt ?? null,
          input.input,
          input.timeoutMs ?? null,
          input.maxOutputTokens ?? null,
        ]),
      )
      .digest('hex');
    const previous = () => {
      const job = [...this.records.values()].find(
        (j) => j.owner === owner && j.requestId === input.requestId,
      );
      if (!job) return;
      if (job.fingerprint !== fingerprint)
        aiFail('AI_REQUEST_CONFLICT', hostText('services.aiService.requestIdConflict'));
      return { ...this.view(job), completion: 'accepted' as const };
    };
    const prior = previous();
    if (prior) return prior;
    const c = this.connection(input.connectionId);
    const key = c.authentication === 'bearer' ? await this.apiKey(c) : undefined;
    signal?.throwIfAborted();
    this.authorize(owner, 'generate');
    const concurrent = previous();
    if (concurrent) return concurrent;
    if (
      generationConfigurationSignature(
        this.options.settings().connections.find((v) => v.id === c.id),
      ) !== generationConfigurationSignature(c)
    )
      aiFail('AI_CANCELED', hostText('services.aiService.generationFailed'));
    const model = c.defaultModel ?? '';
    const adapter = selectTextAdapter(this.adapters, c);
    const prompt = input.additionalPrompt ?? c.defaultPrompt;
    if (![c.alwaysPrompt, prompt, input.input].some((v) => v.trim()))
      aiFail('INVALID_ARGUMENT', hostText('services.aiService.promptRequired'));
    const request: TextAdapterRequest = {
      messages: aiMessages(c.alwaysPrompt, prompt, input.input, c),
      maxOutputTokens: input.maxOutputTokens ?? c.defaultMaxOutputTokens,
    };
    adapter.validate(c, request);
    const now = Date.now();
    const time = new Date(now).toISOString();
    const j: Record = {
      owner,
      connectionId: c.id,
      requestId: input.requestId,
      fingerprint,
      c,
      request,
      observeRequest,
      key,
      abort: new AbortController(),
      timeoutMs: input.timeoutMs ?? c.defaultTimeoutSeconds * 1000,
      configSignature: generationConfigurationSignature(c),
      view: {
        jobId: randomUUID(),
        state: 'queued',
        model,
        connectionId: c.id,
        createdAt: time,
        updatedAt: time,
      },
    };
    j.audit = beginAudit({
      source: auditOwnerSource(owner, 'host'),
      name: 'ai.job',
      jobId: j.view.jobId,
      clientRequestId: j.requestId,
      request,
      secrets: key ? [key] : [],
      destination: { kind: 'ai', id: c.id, name: c.name, identitySource: 'host-registry' },
    });
    j.audit.start();
    j.audit.emit({ event: 'state', status: 'accepted', stage: 'queued', resolved: { model } });
    this.records.set(j.view.jobId, j);
    this.queue.push(j);
    this.options.changed?.();
    // Let the caller attach cancellation and progress to the accepted job first.
    setImmediate(() => this.pump());
    return { ...j.view, completion: 'accepted' };
  }
  /** Keep partial text out of AiJob, errors and notifications, even when Space can save it. */
  async generateText(
    input: Omit<AiGenerateInput, 'requestId'>,
    signal: AbortSignal,
    running: () => void,
    resolved?: (value: {
      model: string;
      maxOutputTokens?: number;
      instructions?: string;
      adapter?: string;
    }) => void,
    options: { recoverPartialText?: boolean; parallel?: boolean } = {},
  ) {
    signal.throwIfAborted();
    const accepted = await this.generate(
      'host',
      { ...input, requestId: randomUUID() },
      undefined,
      signal,
    );
    const record = this.records.get(accepted.jobId)!;
    record.parallel = options.parallel;
    const abort = () => {
      this.finish(record, 'canceled');
      record.abort.abort();
    };
    try {
      resolved?.({
        model: record.view.model ?? '',
        adapter: record.c?.adapter?.id ?? record.c?.protocol,
        maxOutputTokens: record.request?.maxOutputTokens,
        instructions: record.request?.messages.find((message) => message.role === 'system')
          ?.content,
      });
      let partialText: string | undefined;
      const result = await new Promise<AiJob>((resolve) => {
        if (record.ended !== undefined) {
          resolve(this.view(record));
          return;
        }
        record.finished = resolve;
        record.progress = running;
        if (options.recoverPartialText)
          record.receivePartialText = (text) => {
            partialText = text;
          };
        signal.addEventListener('abort', abort, { once: true });
        if (signal.aborted) abort();
      });
      if (result.error?.code === 'AI_OUTPUT_LIMIT' && partialText !== undefined)
        return { text: partialText, outputLimited: true };
      if (result.state !== 'completed' || result.text === undefined)
        throw new AiError(
          result.error?.code ?? 'AI_CANCELED',
          result.error?.message ?? hostText('services.aiService.generationFailed'),
        );
      return { text: result.text, outputLimited: false };
    } finally {
      signal.removeEventListener('abort', abort);
      this.records.delete(accepted.jobId);
    }
  }
  private view(j: Record): AiJob {
    return structuredClone(j.view);
  }
  get(owner: string, id: unknown): AiJob {
    this.authorize(owner, 'read');
    const j = typeof id === 'string' ? this.records.get(id) : undefined;
    if (!j || j.owner !== owner)
      return aiFail('NOT_FOUND', hostText('services.aiService.jobMissing'));
    return this.view(j);
  }
  cancel(owner: string, id: unknown): AiJob {
    this.authorize(owner, 'cancel');
    this.get(owner, id);
    const j = this.records.get(id as string)!;
    if (j.ended === undefined) {
      this.finish(j, 'canceled');
      j.abort.abort();
    }
    return this.view(j);
  }
  private finish(j: Record, state: 'completed' | 'failed' | 'canceled', error?: AiError) {
    if (j.ended !== undefined) return;
    j.stopTimer?.();
    j.ended = Date.now();
    j.view.state = state;
    j.view.updatedAt = new Date().toISOString();
    if (error) j.view.error = { code: error.code, message: error.message };
    j.audit?.emit({
      event: 'state',
      stage: state,
      status: state === 'completed' ? 'succeeded' : state === 'canceled' ? 'cancelled' : 'failed',
      response: { format: 'json', value: j.view },
      error: j.view.error,
    });
    j.request = undefined;
    j.observeRequest = undefined;
    j.receivePartialText = undefined;
    j.audit?.releaseSecrets();
    j.key = undefined;
    j.c = undefined;
    this.queue = this.queue.filter((v) => v !== j);
    this.options.audit?.(j.owner, j.view.jobId, state, error?.code);
    if (state === 'failed' && j.view.error && !j.finished) {
      try {
        this.options.failed?.(j.owner, j.view.jobId, { ...j.view.error });
      } catch {
        // Reporting failures must not alter the terminal job or strand its queue.
      }
    }
    j.finished?.(this.view(j));
    this.options.changed?.();
    // Let the caller attach cancellation and progress to the accepted job first.
    setImmediate(() => this.pump());
  }
  private valid(j: Record) {
    if (!j.c || !this.options.canUse(j.owner, 'generate')) return false;
    const current = this.options.settings();
    const c = current.connections.find((v) => v.id === j.c!.id);
    return !!c && generationConfigurationSignature(c) === j.configSignature;
  }
  private pump() {
    if (this.closed) return;
    while (this.queue.length) {
      const waiting = new Set<string>();
      const index = this.queue.findIndex((j) => {
        if (j.ended !== undefined || waiting.has(j.connectionId)) return false;
        waiting.add(j.connectionId);
        return ![...this.active].some(
          (a) => a.connectionId === j.connectionId && !(j.parallel && a.parallel),
        );
      });
      if (index < 0) return;
      const j = this.queue.splice(index, 1)[0];
      if (!this.valid(j)) {
        this.finish(j, 'canceled');
        continue;
      }
      const c = j.c,
        key = j.key,
        request = j.request;
      if (!c || !request) {
        this.finish(j, 'canceled');
        continue;
      }
      const started = Date.now();
      this.active.add(j);
      let settledByPromise = false;
      try {
        j.stopTimer = deadline(j.timeoutMs || undefined, () => {
          this.finish(
            j,
            'failed',
            new AiError('AI_TIMEOUT', hostText('services.aiService.timeout')),
          );
          j.abort.abort(new DOMException('Timeout', 'TimeoutError'));
        });
        j.progress?.();
        if (j.ended !== undefined) continue;
        j.view.state = 'running';
        j.audit?.emit({ event: 'state', status: 'accepted', stage: 'running' });
        j.view.updatedAt = new Date().toISOString();
        this.options.changed?.();
        if (j.ended !== undefined) continue;
        if (!this.valid(j)) {
          this.finish(j, 'canceled');
          continue;
        }
        // Keep the network slot until the aborted transport actually settles.
        const generate = () =>
          Promise.resolve(
            selectTextAdapter(this.adapters, c).generate(
              c,
              key,
              request,
              j.abort.signal,
              j.observeRequest,
              j.receivePartialText,
            ),
          );
        const running = j.audit ? j.audit.run(generate) : generate();
        settledByPromise = true;
        void running
          .then((result) => {
            if (j.ended !== undefined) return;
            if (!this.valid(j)) {
              this.finish(j, 'canceled');
              return;
            }
            if (j.timeoutMs && Date.now() - started >= j.timeoutMs) {
              this.finish(
                j,
                'failed',
                new AiError('AI_TIMEOUT', hostText('services.aiService.timeout')),
              );
              return;
            }
            Object.assign(j.view, result);
            this.finish(j, 'completed');
          })
          .catch((e) => {
            if (j.ended === undefined)
              this.finish(
                j,
                'failed',
                e instanceof AiError
                  ? e
                  : new AiError(
                      'AI_CONNECTION_FAILED',
                      hostText('services.aiService.generationFailed'),
                    ),
              );
          })
          .finally(() => {
            this.active.delete(j);
            this.pump();
          });
      } catch (e) {
        if (j.ended === undefined)
          this.finish(
            j,
            'failed',
            e instanceof AiError
              ? e
              : new AiError(
                  'AI_CONNECTION_FAILED',
                  hostText('services.aiService.generationFailed'),
                ),
          );
      } finally {
        if (!settledByPromise) {
          j.stopTimer?.();
          this.active.delete(j);
        }
      }
    }
  }
  models(owner: string, id?: unknown): Promise<{ models: import('../../../shared/ai').AiModel[] }> {
    this.authorize(owner, 'models');
    const c = this.connection(id);
    const adapter = selectTextAdapter(this.adapters, c);
    if (!adapter.models)
      aiFail('AI_MODELS_UNSUPPORTED', hostText('services.aiOpenaiChat.modelListUnsupported'));
    const identity = JSON.stringify([owner, c.id]);
    const prior = this.lists.get(identity);
    if (prior && !prior.abort.signal.aborted)
      return prior.promise as Promise<{ models: import('../../../shared/ai').AiModel[] }>;
    if (!prior && this.lists.size >= this.limits.modelLists)
      aiFail('AI_QUEUE_FULL', hostText('services.aiService.listQueueLimit'));
    const abort = new AbortController();
    const timer = setTimeout(
      () => abort.abort(new DOMException('Timeout', 'TimeoutError')),
      this.limits.modelMs,
    );
    const load = async () => {
      const key = c.authentication === 'bearer' ? await this.apiKey(c) : undefined;
      if (abort.signal.aborted)
        return aiFail('AI_CANCELED', hostText('services.aiService.staleList'));
      this.authorize(owner, 'models');
      return adapter.models!(c, key, abort.signal);
    };
    const promise = load()
      .then((value) => {
        this.authorize(owner, 'models');
        if (
          abort.signal.aborted ||
          generationConfigurationSignature(
            this.options.settings().connections.find((v) => v.id === c.id),
          ) !== generationConfigurationSignature(c)
        )
          return aiFail('AI_CANCELED', hostText('services.aiService.staleList'));
        return value;
      })
      .finally(() => {
        clearTimeout(timer);
        if (this.lists.get(identity)?.abort === abort) this.lists.delete(identity);
      });
    this.lists.set(identity, { owner, c, abort, promise });
    return promise;
  }
  reconcile(keyChanged: boolean | string = false) {
    const current = this.options.settings(),
      signature = generationConfigurationSignature(current),
      changed = signature !== this.signature;
    this.signature = signature;
    for (const j of this.records.values()) {
      if (
        j.ended === undefined &&
        (keyChanged === true || keyChanged === j.connectionId || !this.valid(j))
      ) {
        this.finish(j, 'canceled');
        j.abort.abort();
      }
      const currentConnection = current.connections.find((c) => c.id === j.connectionId);
      if (!this.options.canUse(j.owner, 'generate') || !currentConnection) {
        delete j.view.text;
        delete j.view.usage;
        if (j.view.state === 'completed') j.view.resultExpired = true;
      }
    }
    for (const list of this.lists.values())
      if (
        changed ||
        keyChanged === true ||
        keyChanged === list.c.id ||
        !this.options.canUse(list.owner, 'models')
      )
        list.abort.abort();
  }
  forgetOwner(owner: string) {
    for (const j of [...this.records.values()])
      if (j.owner === owner) {
        this.finish(j, 'canceled');
        j.abort.abort();
        this.records.delete(j.view.jobId);
      }
    for (const list of this.lists.values()) if (list.owner === owner) list.abort.abort();
  }
  close() {
    this.closed = true;
    for (const j of this.records.values()) {
      this.finish(j, 'canceled');
      j.abort.abort();
      delete j.view.text;
      delete j.view.usage;
    }
    for (const list of this.lists.values()) list.abort.abort();
    this.records.clear();
  }
}
