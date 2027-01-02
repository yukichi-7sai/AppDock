import { hostText } from '../../../shared/i18n';
import type { HostSettings } from '../../../shared/contracts';

type PlaybackKind = 'general' | 'notification' | 'speech';
type PlaybackSettings = Pick<
  HostSettings,
  | 'speechPlaybackEnabled'
  | 'speechPlaybackVolume'
  | 'notificationSoundEnabled'
  | 'notificationSoundVolume'
  | 'notificationSoundMode'
>;

export type AudioPlaybackRequest = (
  { file: string; hash?: string; bytes?: never } | { bytes: Buffer; file?: never; hash?: never }
) & {
  kind?: PlaybackKind;
  signal?: AbortSignal;
  /** null waits for natural completion, errors, or owner cancellation. */
  playbackTimeoutMs: number | null;
  beforePlay?: () => void;
  /** Called when the media element confirms playback has started. */
  onStarted?: () => void;
};

export type AudioPlayerRequest = AudioPlaybackRequest & {
  signal: AbortSignal;
  volume?: () => number;
};

type Entry = {
  kind: PlaybackKind;
  play(signal: AbortSignal): Promise<void>;
  controller: AbortController;
  resolve(): void;
  reject(error: unknown): void;
  cleanup(): void;
};

export class AudioPlaybackQueue {
  private queue: Entry[] = [];
  private active?: Entry;
  private playing = new Map<Entry, Promise<void>>();
  private closed = false;
  private settings: PlaybackSettings = {
    speechPlaybackEnabled: true,
    speechPlaybackVolume: 100,
    notificationSoundEnabled: true,
    notificationSoundVolume: 100,
    notificationSoundMode: 'queued',
  };

  constructor(
    private player: (request: AudioPlayerRequest) => Promise<void>,
    private capacity = 48,
  ) {}

  get notificationMode() {
    return this.settings.notificationSoundMode;
  }

  configure(settings: PlaybackSettings) {
    this.settings = settings;
    this.discard((entry) => !this.enabled(entry.kind));
  }

  private enabled(kind: PlaybackKind) {
    if (kind === 'speech') return this.settings.speechPlaybackEnabled;
    if (kind === 'notification') return this.settings.notificationSoundEnabled;
    return true;
  }

  private volume(kind: PlaybackKind) {
    if (kind === 'speech') return this.settings.speechPlaybackVolume / 100;
    if (kind === 'notification') return this.settings.notificationSoundVolume / 100;
    return 1;
  }

  play(request: AudioPlaybackRequest): Promise<void> {
    const kind = request.kind ?? 'general';
    return this.enqueue(
      kind,
      (signal) =>
        this.player({
          ...request,
          signal,
          volume: () => this.volume(kind),
        }),
      request.signal,
      kind === 'notification' && this.notificationMode === 'overlay',
    );
  }

  playInQueue(play: Entry['play'], signal?: AbortSignal): Promise<void> {
    return this.enqueue('general', play, signal, false);
  }

  private enqueue(
    kind: PlaybackKind,
    play: Entry['play'],
    signal: AbortSignal | undefined,
    overlay: boolean,
  ): Promise<void> {
    if (this.closed) return Promise.reject(Error(hostText('services.audioPlayback.closed')));
    if (!this.enabled(kind) || signal?.aborted) return Promise.resolve();
    if (this.queue.length + this.playing.size >= this.capacity)
      return Promise.reject(Error(hostText('services.audioPlayback.queueLimit')));
    return new Promise((resolve, reject) => {
      const controller = new AbortController();
      const entry: Entry = { kind, play, controller, resolve, reject, cleanup: () => {} };
      const abort = () => this.cancel(entry);
      entry.cleanup = () => signal?.removeEventListener('abort', abort);
      signal?.addEventListener('abort', abort, { once: true });
      if (overlay) this.start(entry);
      else {
        this.queue.push(entry);
        queueMicrotask(() => this.pump());
      }
    });
  }

  private start(entry: Entry) {
    const job = Promise.resolve().then(async () => {
      try {
        if (!entry.controller.signal.aborted) await entry.play(entry.controller.signal);
        entry.resolve();
      } catch (error) {
        if (entry.controller.signal.aborted) entry.resolve();
        else entry.reject(error);
      } finally {
        entry.cleanup();
        this.playing.delete(entry);
        if (this.active === entry) {
          this.active = undefined;
          this.pump();
        }
      }
    });
    this.playing.set(entry, job);
  }

  private pump() {
    if (this.active || this.closed) return;
    const entry = this.queue.shift();
    if (!entry) return;
    this.active = entry;
    this.start(entry);
  }

  private cancel(entry: Entry) {
    entry.controller.abort();
    const index = this.queue.indexOf(entry);
    if (index < 0) return;
    this.queue.splice(index, 1);
    entry.cleanup();
    entry.resolve();
  }

  private discard(matches: (entry: Entry) => boolean) {
    for (const entry of [...this.queue, ...this.playing.keys()]) {
      if (matches(entry)) this.cancel(entry);
    }
  }

  async stopAll() {
    this.discard(() => true);
    await Promise.all(this.playing.values());
  }

  async close() {
    this.closed = true;
    await this.stopAll();
  }
}
