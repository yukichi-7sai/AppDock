import { createHash, randomUUID } from 'node:crypto';
import { hostText, type HostTextKey } from '../../../shared/i18n';
import { effectiveHostLanguage } from '../../../shared/host-language';
import type { HostPageAction } from '../../../shared/host-pages';
import { spaceGenerationKinds, type SpaceGenerationKind } from '../../../shared/space-generation';
import {
  jobGroupLabels,
  jobMediaLabels,
  isJobCleanup,
  type JobCleanupTarget,
  type JobCleanupResult,
  type JobCenterLayout,
  type JobCenterModel,
  type JobCenterRequest,
  type JobCenterRow,
  type JobCommand,
} from '../../../shared/job-center';
import type { HostPageController } from '../workspace/host-page-controller';
import {
  backgroundJobGroup,
  JobActionError,
  type BackgroundJob,
  type BackgroundJobs,
} from './background-jobs';
import type { CenterLayoutState } from '../workspace/center-layout-state';

const phaseLabels: Record<string, HostTextKey> = {
  queued: 'spaceGeneration.status.queued',
  running: 'spaceGeneration.status.running',
  saving: 'spaceGeneration.status.saving',
  unsaved: 'spaceGeneration.status.unsaved',
  saved: 'spaceGeneration.status.saved',
  partial: 'spaceGeneration.status.partial',
  failed: 'spaceGeneration.status.failed',
  canceled: 'spaceGeneration.status.canceled',
};

function source(job: BackgroundJob, names: Map<string, string>) {
  if (job.origin === 'space' && job.kind === 'space-generation' && job.owner === 'host')
    return { origin: 'space' as const, sourceId: 'space', sourceTitle: hostText('space.title') };
  if (job.origin !== 'applet' || job.kind !== 'space-generation')
    return { origin: 'other' as const, sourceId: job.kind, sourceTitle: hostText('jobs.other') };
  let owners: unknown;
  try {
    owners = JSON.parse(job.owner);
  } catch {
    /* Legacy or unavailable owner. */
  }
  const title =
    Array.isArray(owners) && owners.every((id) => typeof id === 'string')
      ? owners.length
        ? owners.map((id) => names.get(id) ?? hostText('jobs.unknownApplet')).join(' / ')
        : 'AppDock'
      : hostText('jobs.unknownApplet');
  return {
    origin: 'api' as const,
    sourceId: createHash('sha256').update(job.owner).digest('hex'),
    sourceTitle: title,
  };
}

function project(
  job: BackgroundJob,
  names: Map<string, string>,
  spaceEnabled: boolean,
): JobCenterRow {
  const owner = source(job, names),
    group = backgroundJobGroup(job),
    meta = job.presentation;
  const kindTitle = meta ? hostText(jobMediaLabels[meta.media]) : hostText('jobs.job');
  const status =
    job.state === 'canceling'
      ? hostText('jobs.canceling')
      : hostText(phaseLabels[job.phase] ?? jobGroupLabels[group]);
  const actions: JobCommand[] = [];
  if (owner.origin === 'space') {
    for (const action of job.actions)
      if (action !== 'details' && action !== 'hide') actions.push(action);
    if (spaceEnabled) actions.push('space');
  } else if (owner.origin === 'api' && group === 'ended' && job.actions.includes('hide')) {
    actions.push('hide');
  }
  const folder = owner.origin === 'space' ? meta?.folder : undefined;
  const resumable = owner.origin === 'space' && !!meta?.resumable;
  const { saved, pending } = job.resultSummary;
  const summary = [kindTitle];
  if (folder) summary.push(folder);
  if (saved)
    summary.push(
      hostText(owner.origin === 'api' ? 'jobs.availableCount' : 'jobs.savedCount', {
        count: saved,
      }),
    );
  if (pending)
    summary.push(
      hostText(owner.origin === 'api' ? 'jobs.apiPendingCount' : 'jobs.pendingCount', {
        count: pending,
      }),
    );
  if (!saved && !pending && group === 'ended') summary.push(hostText('jobs.noResults'));
  if (resumable && group === 'attention') summary.push(hostText('jobs.awaitingRetrieval'));
  const issue =
    job.shutdownImpact.volatile && owner.origin === 'space'
      ? hostText('jobs.volatile')
      : resumable && !pending
        ? hostText('jobs.resumable')
        : group === 'attention'
          ? hostText(owner.origin === 'space' ? 'jobs.saveIssue' : 'jobs.apiIssue')
          : job.error && group === 'ended' && job.state === 'failed'
            ? hostText(owner.origin === 'space' ? 'jobs.failedIssue' : 'jobs.apiFailed')
            : undefined;
  const row = {
    id: JSON.stringify([job.kind, job.jobId]),
    ...owner,
    title:
      (owner.origin === 'space'
        ? meta?.title
        : owner.origin === 'api'
          ? meta?.apiDisplayTitle
          : undefined) ||
      (folder ? hostText('jobs.folderJob', { folder, kind: kindTitle }) : kindTitle),
    kindTitle,
    parametersReady: meta?.parametersReady,
    ...(meta?.failureNotificationId && { failureNotificationId: meta.failureNotificationId }),
    summary,
    folder,
    resumable,
    group,
    status,
    createdAt: job.createdAt,
    saved: job.resultSummary.saved,
    pending: job.resultSummary.pending,
    preservedPending: meta?.preservedPending ?? 0,
    issue,
    actions,
  };
  return { ...row, token: createHash('sha256').update(JSON.stringify(row)).digest('hex') };
}

export class JobCenterController implements HostPageController {
  readonly kind = 'jobs';
  readonly route: JobCenterRequest['route'];
  readonly id: string;
  private off: () => void;
  private revision = 0;
  private signature = '';
  private cached?: { key: string; items: JobCenterRow[] };
  private running = new Set<string>();
  private cleaning = false;
  private pending?: { id: string; targets: (JobCleanupTarget & { title: string })[] };
  constructor(
    request: JobCenterRequest,
    private options: {
      jobs: BackgroundJobs;
      state: CenterLayoutState<JobCenterLayout>;
      management(): import('../../../shared/system-management').ManagementCenterPresentation;
      openNotification?(id: string): Promise<void> | void;
      applets(): { id: string; displayName: string }[];
      spaceEnabled(media?: SpaceGenerationKind): boolean;
      openSpace(id: string, media?: SpaceGenerationKind): Promise<void>;
      dark(): boolean;
      changed(): void;
    },
  ) {
    if (
      request.kind !== 'jobs' ||
      request.route !== 'system-management' ||
      !request.id ||
      Object.keys(request).some((key) => !['id', 'kind', 'route'].includes(key))
    )
      throw Error('Invalid job center request');
    this.id = request.id;
    this.route = request.route;
    this.off = options.jobs.subscribe(() => {
      if (!this.cleaning) options.changed();
    });
  }
  dispose() {
    this.pending = undefined;
    this.off();
  }
  passive(request: HostPageAction) {
    return (
      request.id === this.id && request.type === 'jobs' && request.action?.type === 'parameters'
    );
  }
  dialogAction(request: HostPageAction) {
    return (
      request.id === this.id &&
      request.type === 'jobs' &&
      (request.action?.type === 'confirm' || request.action?.type === 'dismiss') &&
      this.pending?.id === request.action.confirmation &&
      !!this.pending
    );
  }
  snapshot(): JobCenterModel {
    const snapshot = this.options.jobs.snapshot();
    const names = new Map(this.options.applets().map((a) => [a.id, a.displayName]));
    const enabled = this.options.spaceEnabled();
    const enabledKinds = spaceGenerationKinds.filter((media) => this.options.spaceEnabled(media));
    const key = JSON.stringify([snapshot.revision, [...names], enabled, enabledKinds, effectiveHostLanguage()]);
    if (this.cached?.key !== key)
      this.cached = {
        key,
        items: snapshot.jobs
          .map((job) => project(job, names, job.presentation ? enabledKinds.includes(job.presentation.media) : enabled))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)),
      };
    const items = this.cached.items;
    const counts = { all: items.length, active: 0, ended: 0, attention: 0 };
    for (const row of items) counts[row.group]++;
    const layout = this.options.state.snapshot(),
      dark = this.options.dark();
    const management = this.options.management();
    const signature = JSON.stringify([key, layout, management, dark]);
    if (signature !== this.signature) {
      this.signature = signature;
      this.revision++;
    }
    return {
      schemaVersion: 1,
      kind: 'jobs',
      contextId: 'primary',
      id: this.id,
      revision: this.revision,
      dark,
      content: { items, counts, ...layout, management },
    };
  }
  async act(request: HostPageAction) {
    if (request.id !== this.id || request.type !== 'jobs' || !request.action)
      throw Error('Invalid job center action');
    const a = request.action;
    if (a.type === 'notification') {
      const row = this.snapshot().content.items.find((item) => item.id === a.job);
      if (!row?.failureNotificationId || !this.options.openNotification)
        throw new JobActionError('jobs.stale');
      return this.options.openNotification(row.failureNotificationId);
    }
    if (a.type === 'parameters') {
      const row = this.snapshot().content.items.find((item) => item.id === a.job);
      if (!row) throw new JobActionError('jobs.stale');
      const [kind, id] = JSON.parse(row.id) as [string, string];
      return this.options.jobs.parameters(kind, id);
    }
    if (a.type === 'layout') {
      this.options.state.save(a.layout);
      return;
    }
    if (a.type === 'prepare') {
      if (
        this.cleaning ||
        !Array.isArray(a.targets) ||
        !a.targets.length ||
        typeof a.bulk !== 'boolean' ||
        (!a.bulk && a.targets.length !== 1)
      )
        throw Error(hostText('jobs.stale'));
      const rows = new Map(this.snapshot().content.items.map((row) => [row.id, row]));
      const targets = a.targets.map((target) => {
        const row = target && rows.get(target.job);
        if (
          !row ||
          row.token !== target.token ||
          !isJobCleanup(target.command) ||
          !row.actions.includes(target.command) ||
          this.running.has(row.id) ||
          (a.bulk &&
            (row.group !== 'ended' || (target.command !== 'remove' && target.command !== 'hide')))
        )
          throw Error(hostText('jobs.stale'));
        rows.delete(row.id);
        return { job: row.id, token: row.token, command: target.command, title: row.title };
      });
      // A reconnected page can supersede an abandoned confirmation.
      this.pending = { id: randomUUID(), targets };
      return { confirmation: this.pending.id };
    }
    if (a.type === 'dismiss' || a.type === 'confirm') {
      if (!this.pending || this.pending.id !== a.confirmation) throw Error(hostText('jobs.stale'));
      const { targets } = this.pending;
      this.pending = undefined;
      if (a.type === 'dismiss') return;
      const result: JobCleanupResult = { done: 0, remaining: 0, firstTitle: '' };
      this.cleaning = true;
      try {
        for (const target of targets) {
          try {
            if (!(await this.run(target))) throw new JobActionError('jobs.stale');
            result.done++;
          } catch (error) {
            if (error instanceof JobActionError && error.issue === 'jobs.retiredCleanup')
              result.done++;
            else result.remaining++;
            if (result.problem) continue;
            result.firstTitle = target.title;
            result.problem = error instanceof JobActionError ? error.issue : 'jobs.cleanupFailed';
          }
        }
      } finally {
        this.cleaning = false;
        this.options.changed();
      }
      return result;
    }
    if (a.type !== 'run' || isJobCleanup(a.command)) throw Error('Invalid job operation');
    await this.run(a);
  }
  private async run(a: { job: string; token: string; command: JobCommand }) {
    let key: unknown;
    try {
      key = JSON.parse(a.job);
    } catch {
      return false;
    }
    if (!Array.isArray(key) || key.length !== 2 || !key.every((v) => typeof v === 'string'))
      return false;
    const live = this.options.jobs.find(key[0], key[1]);
    if (!live) return false;
    const row = project(
      live,
      new Map(this.options.applets().map((x) => [x.id, x.displayName])),
      this.options.spaceEnabled(live.presentation?.media),
    );
    if (
      row.id !== a.job ||
      !row.actions.includes(a.command) ||
      a.token !== row.token ||
      this.running.has(row.id)
    )
      return false;
    this.running.add(row.id);
    try {
      if (a.command === 'space') await this.options.openSpace(live.jobId, live.presentation?.media);
      else await this.options.jobs.act(live.kind, live.jobId, a.command);
      return true;
    } finally {
      this.running.delete(row.id);
    }
  }
}
