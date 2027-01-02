import type { Settings, ExtensionSnapshot } from '../../../shared/contracts';
import { generationConfigurationSignature } from '../../core-plugins/generation-ai/generation-access';
import {
  notificationCatalog,
  notificationTypeKey,
  notificationSpeechEnabled,
  resolveNotificationSpeech,
} from '../../../shared/notification-types';
import type { NotificationPublication } from './typed-notifications';
import type { NotificationService } from './notification-service';
import type { NotificationAvailability } from './notification-availability';
import type { TtsService } from '../../core-plugins/generation-ai/tts-service';
type Record = Omit<NotificationPublication, 'title' | 'body'> & {
  input?: import('../../../shared/tts').TtsSpeakInput;
  jobId?: string;
  done: boolean;
  ended: boolean;
  waitingSound?: boolean;
};
export class NotificationSpeechService {
  private records = new Map<string, Record>();
  private closed = false;
  private signature: string;
  private stops: (() => void)[];
  constructor(
    private options: {
      settings(): Settings;
      applets(): ExtensionSnapshot[];
      generation(id: string): string | undefined;
      ready(): boolean;
      service: NotificationService;
      tts: TtsService;
      availability: NotificationAvailability;
      failed(id: string, code: string): void;
    },
  ) {
    this.signature = generationConfigurationSignature(options.settings().tts);
    this.stops = [
      options.service.subscribeEnded((id, status) => {
        const r = this.records.get(id);
        if (!r) return;
        r.ended = true;
        if (status !== 'expired') this.cancel(r);
        if (r.done) this.records.delete(id);
      }),
      options.availability.subscribe(() => this.reconcile()),
      options.tts.subscribe((owner, job) => {
        const r = this.records.get(owner.slice('notification:'.length));
        if (!owner.startsWith('notification:') || !r || r.jobId !== job.jobId) return;
        if (['completed', 'failed', 'canceled'].includes(job.state)) {
          r.done = true;
          if (job.state === 'failed')
            options.failed(r.notificationId, job.error?.code ?? 'TTS_PLAYBACK_FAILED');
          if (r.ended) this.records.delete(r.notificationId);
          this.updateUse();
        }
      }),
    ];
  }
  allows(owner: string) {
    if (!owner.startsWith('notification:')) return false;
    const r = this.records.get(owner.slice('notification:'.length));
    return !!r && !r.done && this.valid(r) && this.options.ready();
  }
  private valid(r: Record) {
    if (this.closed) return false;
    const type = notificationCatalog(this.options.applets()).find(
      (t) => notificationTypeKey(t) === notificationTypeKey({ ...r.owner, typeId: r.typeId }),
    );
    return (
      !!type &&
      notificationSpeechEnabled(type, this.options.settings()) &&
      (r.owner.ownerKind !== 'applet' ||
        (!!r.generation && this.options.generation(r.owner.ownerId) === r.generation))
    );
  }
  private updateUse() {
    this.options.availability.use(
      'speech',
      [...this.records.values()].some((r) => !r.done),
    );
  }
  publish(event: NotificationPublication, soundQueued?: Promise<void>) {
    if (this.closed || this.records.has(event.notificationId)) return;
    const { title, body, ...identity } = event;
    const r: Record = { ...identity, done: false, ended: false };
    this.records.set(r.notificationId, r);
    if (!this.valid(r)) {
      r.done = true;
      return;
    }
    const text = [title, body]
      .map((s) => s.replace(/\s+/gu, ' ').trim())
      .filter(Boolean)
      .join('。');
    if (!text) {
      r.done = true;
      return;
    }
    if ([...this.records.values()].filter((v) => !v.done).length > 16) {
      r.done = true;
      this.options.failed(r.notificationId, 'TTS_QUEUE_FULL');
      return;
    }
    r.input = {
      text,
      ...resolveNotificationSpeech(this.options.settings()),
      requestId: 'notification:' + r.notificationId,
    };
    if (soundQueued) {
      r.waitingSound = true;
      // Capture speech settings now, but enqueue the chime first.
      void soundQueued
        .catch(() => {})
        .then(() => {
          r.waitingSound = false;
          this.reconcile();
        });
    }
    this.updateUse();
    this.options.availability.prepareDelivery();
    this.reconcile();
  }
  private cancel(r: Record) {
    if (r.done) return;
    r.done = true;
    r.input = undefined;
    if (r.jobId)
      void this.options.tts.stop('notification:' + r.notificationId, r.jobId).catch(() => {});
    if (r.ended) this.records.delete(r.notificationId);
    this.updateUse();
  }
  reconcile(keyChanged = false) {
    const signature = generationConfigurationSignature(this.options.settings().tts);
    const changed = keyChanged || signature !== this.signature;
    this.signature = signature;
    const status = this.options.availability.status();
    for (const r of [...this.records.values()]) {
      if (r.done) continue;
      // Once accepted by TTS, the job owns its settings and credentials snapshot.
      if (changed && !r.jobId) {
        this.cancel(r);
        continue;
      }
      if (!this.valid(r) || status === 'blocked' || status === 'failed') {
        this.cancel(r);
        continue;
      }
      if (r.jobId) continue;
      if (!this.options.ready() || status !== 'allowed' || !r.input || r.waitingSound) continue;
      const input = r.input;
      r.input = undefined;
      void this.options.tts
        .speak('notification:' + r.notificationId, input, {
          accepted: (id) => {
            r.jobId = id;
          },
          validate: () => {
            if (r.done) throw new DOMException('Cancelled', 'AbortError');
          },
          canStart: () => {
            // Only previously authorized jobs reach this guard. Another notice's
            // fresh query must not revoke them before suppression is confirmed.
            const current = this.options.availability.status();
            return this.valid(r) && (current === 'allowed' || current === 'unknown');
          },
        })
        .catch((error) => {
          if (r.done) return;
          this.options.failed(
            r.notificationId,
            error &&
              typeof error === 'object' &&
              'code' in error &&
              typeof (error as { code?: unknown }).code === 'string'
              ? (error as { code: string }).code
              : 'TTS_PLAYBACK_FAILED',
          );
          this.cancel(r);
        });
    }
  }
  stopAll() {
    for (const r of [...this.records.values()]) this.cancel(r);
  }
  dispose() {
    this.closed = true;
    for (const stop of this.stops) stop();
    for (const r of [...this.records.values()]) this.cancel(r);
    this.records.clear();
    this.options.availability.use('speech', false);
  }
}
