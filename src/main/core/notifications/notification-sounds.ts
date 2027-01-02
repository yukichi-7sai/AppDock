import { hostText } from '../../../shared/i18n';
export type PreparedSound = Buffer | { file: string; hash?: string };
type SoundJob = {
  file: string;
  alive(): boolean;
  failed(): void;
  release(): void;
  order: number;
};
/** Holds Applet sounds while the session is unavailable. The host owns output. */
export class NotificationSounds {
  private paused = false;
  private closed = false;
  private enabled = true;
  private pending: SoundJob[] = [];
  private sources = new Map<AbortSignal, { jobs: Set<SoundJob>; abort(): void }>();
  private active = new Map<
    SoundJob,
    {
      controller: AbortController;
      started: boolean;
      discarded: boolean;
      serial: boolean;
    }
  >();
  private order = 0;
  constructor(
    private options: {
      concurrent?(): boolean;
      read(file: string): Promise<PreparedSound>;
      play(sound: PreparedSound, signal: AbortSignal, beforePlay: () => void): Promise<void>;
    },
  ) {}
  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) this.stopAll();
  }
  stopAll() {
    for (const job of [...this.pending]) this.discard(job);
    for (const job of this.active.keys()) this.discard(job);
  }
  setPaused(paused: boolean) {
    this.paused = paused;
    if (paused) {
      for (const item of this.active.values()) item.controller.abort();
    } else this.pump();
  }
  playbackChanged() {
    this.pump();
  }
  enqueue(file: string, alive: () => boolean, failed: () => void, signal?: AbortSignal) {
    if (this.closed || !this.enabled || !alive() || signal?.aborted) return;
    for (const job of [...this.pending]) if (!job.alive()) this.discard(job);
    if (this.pending.length + this.active.size >= 32)
      throw Error(hostText('services.notificationSounds.queueLimit'));
    const job: SoundJob = { file, alive, failed, order: this.order++, release: () => {} };
    job.release = this.watch(job, signal);
    this.pending.push(job);
    this.pump();
  }
  private watch(job: SoundJob, signal?: AbortSignal): () => void {
    if (!signal) return () => {};
    let source = this.sources.get(signal);
    if (!source) {
      const jobs = new Set<SoundJob>();
      const abort = () => {
        for (const queued of [...jobs]) this.discard(queued);
      };
      source = { jobs, abort };
      this.sources.set(signal, source);
      signal.addEventListener('abort', abort, { once: true });
    }
    const watched = source;
    watched.jobs.add(job);
    let watching = true;
    return () => {
      if (!watching) return;
      watching = false;
      watched.jobs.delete(job);
      if (!watched.jobs.size) {
        signal.removeEventListener('abort', watched.abort);
        this.sources.delete(signal);
      }
    };
  }
  private discard(job: SoundJob) {
    this.pending = this.pending.filter((queued) => queued !== job);
    const active = this.active.get(job);
    if (active) {
      active.discarded = true;
      active.controller.abort();
    }
    job.release();
  }
  private pump() {
    if (this.paused || this.closed || !this.enabled) return;
    const serial = !this.options.concurrent?.();
    while (this.pending.length) {
      if (serial && [...this.active.values()].some((item) => item.serial)) return;
      const job = this.pending.shift()!;
      if (job.alive()) this.start(job, serial);
      else job.release();
    }
  }
  private start(job: SoundJob, serial: boolean) {
    const active = { controller: new AbortController(), started: false, discarded: false, serial };
    this.active.set(job, active);
    void (async () => {
      try {
        const bytes = await this.options.read(job.file);
        if (job.alive() && !active.controller.signal.aborted)
          await this.options.play(bytes, active.controller.signal, () => {
            if (!job.alive() || this.paused) active.controller.abort();
            else active.started = true;
          });
      } catch {
        if (job.alive() && !active.controller.signal.aborted) job.failed();
      } finally {
        if (
          !active.started &&
          !active.discarded &&
          active.controller.signal.aborted &&
          job.alive() &&
          !this.closed
        ) {
          this.pending.push(job);
          this.pending.sort((a, b) => a.order - b.order);
        } else job.release();
        this.active.delete(job);
        this.pump();
      }
    })();
  }
  dispose() {
    this.closed = true;
    this.stopAll();
  }
}
