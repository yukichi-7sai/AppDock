import type { SpaceGenerationKind } from '../../../shared/space-generation';
import type {
  JobCleanupResult,
  JobCommand,
  JobGroup,
  JobGenerationDetails,
} from '../../../shared/job-center';
import { hostText } from '../../../shared/i18n';

type SourceCommand = Exclude<JobCommand, 'space'>;
export type JobManagementCommand = Exclude<SourceCommand, 'cancel' | 'retry'>;
export class JobActionError extends Error {
  constructor(readonly issue: NonNullable<JobCleanupResult['problem']>) {
    super(hostText(issue));
  }
}

export interface BackgroundJob {
  jobId: string;
  kind: string;
  owner: string;
  origin: string;
  state: 'queued' | 'running' | 'canceling' | 'attention' | 'completed' | 'failed' | 'canceled';
  phase: string;
  presentation?: {
    media: SpaceGenerationKind;
    title?: string;
    apiDisplayTitle?: string;
    failureNotificationId?: string;
    folder?: string;
    resumable?: boolean;
    preservedPending: number;
    parametersReady?: boolean;
  };
  createdAt: string;
  updatedAt: string;
  actions: (SourceCommand | 'details')[];
  shutdownImpact: { active: boolean; preserved: number; volatile: number };
  resultSummary: { saved: number; pending: number };
  error?: { code: string; message: string };
}
export function backgroundJobGroup(job: BackgroundJob): Exclude<JobGroup, 'all'> {
  if (job.shutdownImpact.active || ['queued', 'running', 'canceling'].includes(job.state))
    return 'active';
  return job.state === 'attention' ? 'attention' : 'ended';
}

export interface BackgroundJobSource {
  snapshot(): BackgroundJob[];
  find?(id: string): BackgroundJob | undefined;
  parameters?(id: string): JobGenerationDetails | undefined;
  cancel(id: string): void | Promise<unknown>;
  retry(id: string): void | Promise<unknown>;
  manage?(id: string, action: JobManagementCommand): Promise<void>;
  close(): Promise<unknown>;
  settle(): Promise<unknown>;
}
/** Projects domain state; it deliberately owns no second scheduler. */
export class BackgroundJobs {
  private sources = new Map<string, BackgroundJobSource>();
  private listeners = new Set<() => void>();
  private revision = 0;
  private signature = '';
  private projected?: { revision: number; jobs: BackgroundJob[] };
  private projecting = false;
  private notifiedRevision = -1;
  private stopping = false;
  private approval?: Promise<boolean>;
  async prepareStop(confirm: (jobs: BackgroundJob[], loss: boolean) => Promise<boolean>) {
    if (this.approval) return this.approval;
    if (this.stopping) return true;
    this.approval = (async () => {
      const acknowledged = new Set<string>();
      for (;;) {
        const jobs = this.snapshot().jobs;
        const active = jobs.filter((job) => job.shutdownImpact.active);
        if (!active.some((job) => !acknowledged.has(job.jobId))) break;
        if (!(await confirm(jobs, false))) return false;
        for (const job of active) acknowledged.add(job.jobId);
      }
      await this.settle();
      const jobs = this.snapshot().jobs;
      if (jobs.some((job) => job.shutdownImpact.volatile) && !(await confirm(jobs, true))) {
        this.resume();
        return false;
      }
      return true;
    })()
      .catch((error) => {
        this.resume();
        throw error;
      })
      .finally(() => {
        this.approval = undefined;
      });
    return this.approval;
  }
  resume() {
    this.stopping = false;
  }
  async settle() {
    this.stopping = true;
    await Promise.all([...this.sources.values()].map((source) => source.settle()));
  }
  register(kind: string, source: BackgroundJobSource) {
    if (this.sources.has(kind)) throw Error('Duplicate background job source');
    this.sources.set(kind, source);
  }
  assertAccepting() {
    if (this.stopping) throw Error('AppDock is stopping');
  }
  snapshot() {
    if (this.projected) return this.projected;
    const jobs = [...this.sources.values()].flatMap((source) => source.snapshot());
    const signature = JSON.stringify(jobs);
    if (signature !== this.signature) {
      this.signature = signature;
      this.revision++;
    }
    const result = { revision: this.revision, jobs };
    if (this.projecting) this.projected = result;
    return result;
  }
  /** Reuse reads only within one synchronous UI refresh; other reads still query live sources. */
  withSnapshot<T>(action: () => T): T {
    if (this.projecting) return action();
    this.projecting = true;
    try {
      return action();
    } finally {
      this.projecting = false;
      this.projected = undefined;
    }
  }
  summary() {
    const counts = { active: 0, ended: 0, attention: 0, completed: 0, failed: 0, canceled: 0 };
    for (const job of this.snapshot().jobs) {
      const group = backgroundJobGroup(job);
      counts[group]++;
      if (
        group === 'ended' &&
        (job.state === 'completed' || job.state === 'failed' || job.state === 'canceled')
      )
        counts[job.state]++;
    }
    return counts;
  }
  changed() {
    this.projected = undefined;
    const { revision } = this.snapshot();
    if (revision === this.notifiedRevision) return;
    this.notifiedRevision = revision;
    for (const listener of this.listeners) listener();
  }
  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  find(kind: string, id: string) {
    const source = this.sources.get(kind);
    return source?.find ? source.find(id) : source?.snapshot().find((job) => job.jobId === id);
  }
  parameters(kind: string, id: string) {
    return this.sources.get(kind)?.parameters?.(id);
  }
  async act(kind: string, id: string, action: SourceCommand) {
    this.assertAccepting();
    const source = this.sources.get(kind);
    if (!source || !this.find(kind, id)?.actions.includes(action))
      throw Error('Background job action is unavailable');
    if (action === 'cancel' || action === 'retry') await source[action](id);
    else if (source.manage) await source.manage(id, action);
    else throw Error('Background job action is unavailable');
  }
  async close() {
    this.stopping = true;
    await Promise.all([...this.sources.values()].map((source) => source.close()));
  }
}
