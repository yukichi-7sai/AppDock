import {
  spaceDetailsMedia,
  spaceLocationIdentity,
  type SpaceEntry,
  type SpaceEntryDetails,
} from '../../../shared/space';

const notApplicable: SpaceEntryDetails = { state: 'not-applicable' };
const unrequested: SpaceEntryDetails = { state: 'unrequested' };

type Record = { entry: SpaceEntry; value: SpaceEntryDetails; controller: AbortController };

/** A page-scoped cache. The queue limits concurrent decoding, never the number of files. */
export class SpaceDetails {
  epoch = 0;
  private changedEntries = new Set<SpaceEntry>();
  takeChanges() {
    const entries = this.changedEntries;
    if (entries.size) this.changedEntries = new Set();
    return entries;
  }
  private records = new Map<string, Record>();
  private queue: Record[] = [];
  private running = 0;
  private closed = false;
  private notification?: ReturnType<typeof setImmediate>;
  constructor(
    private options: {
      read(entry: SpaceEntry, signal: AbortSignal): Promise<SpaceEntryDetails>;
      used?(entry: SpaceEntry): void;
      changed(): void;
      diagnostic(error: unknown): void;
    },
  ) {}
  retain(entries: readonly SpaceEntry[]) {
    if (!this.records.size) return;
    const generations = new Map(
      entries.map((entry) => [spaceLocationIdentity(entry), entry.generation]),
    );
    for (const [id, record] of this.records) {
      if (generations.get(id) === record.entry.generation) continue;
      record.controller.abort();
      this.records.delete(id);
    }
    this.queue = this.queue.filter((record) => !record.controller.signal.aborted);
  }
  value(entry: SpaceEntry): SpaceEntryDetails {
    if (!spaceDetailsMedia(entry)) return notApplicable;
    const record = this.records.get(spaceLocationIdentity(entry));
    if (!record || record.entry.generation !== entry.generation) return unrequested;
    if (record.value.state === 'ready') this.options.used?.(entry);
    return record.value;
  }
  request(entries: readonly SpaceEntry[], prioritize = false) {
    if (this.closed) return;
    for (const entry of entries) {
      if (this.value(entry).state !== 'unrequested') continue;
      const id = spaceLocationIdentity(entry);
      this.records.get(id)?.controller.abort();
      const record: Record = {
        entry,
        value: { state: 'loading' },
        controller: new AbortController(),
      };
      this.changedEntries.add(entry);
      this.records.set(id, record);
      this.queue.push(record);
    }
    if (prioritize) {
      const visible = new Set(entries.map(spaceLocationIdentity));
      this.queue = [
        ...this.queue.filter((record) => visible.has(spaceLocationIdentity(record.entry))),
        ...this.queue.filter((record) => !visible.has(spaceLocationIdentity(record.entry))),
      ];
    }
    this.pump();
  }
  private pump() {
    // Two readers keep the UI responsive while allowing an image to pass an audio probe.
    while (!this.closed && this.running < 2 && this.queue.length) {
      const record = this.queue.shift()!;
      if (record.controller.signal.aborted) continue;
      this.running++;
      void Promise.resolve()
        .then(() => {
          record.controller.signal.throwIfAborted();
          return this.options.read(record.entry, record.controller.signal);
        })
        .then(
          (value) => {
            record.value = value;
          },
          (error) => {
            record.value = { state: 'unavailable' };
            if (!record.controller.signal.aborted) this.options.diagnostic(error);
          },
        )
        .finally(() => {
          if (!record.controller.signal.aborted) this.changedEntries.add(record.entry);
          this.running--;
          if (!this.closed && !record.controller.signal.aborted && !this.notification)
            this.notification = setImmediate(() => {
              this.notification = undefined;
              this.options.changed();
            });
          this.pump();
        });
    }
  }
  clearPersistent() {
    for (const [key, record] of this.records) {
      if (record.entry.link || !record.entry.fileRevision) continue;
      record.controller.abort();
      this.records.delete(key);
      this.changedEntries.add(record.entry);
    }
    this.queue = this.queue.filter((record) => !record.controller.signal.aborted);
    this.epoch++;
  }
  reset() {
    this.epoch++;
    this.changedEntries.clear();
    for (const record of this.records.values()) record.controller.abort();
    this.records.clear();
    this.queue = [];
  }
  dispose() {
    this.closed = true;
    this.reset();
    if (this.notification) clearImmediate(this.notification);
  }
}
