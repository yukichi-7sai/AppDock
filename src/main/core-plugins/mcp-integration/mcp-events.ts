import fs from 'node:fs';
import { McpEventError } from './mcp-event-provider';
export { McpEventError } from './mcp-event-provider';
import { beginAudit, captureAuditLink } from '../../core/logging/audit-log';
import type { AuditLink } from '../../../shared/audit-log';
import { logHttpErrorBody } from '../../core/runtime/http-client';
import { logFailureDiagnostic } from '../../core/logging/failure-diagnostics';
import path from 'node:path';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { atomicWrite } from '../../core/settings/settings';
import {
  notificationTypeKey,
  type NotificationTypeEntry,
  type NotificationOwner,
} from '../../../shared/notification-types';
import type { NotificationPublication } from '../../core/notifications/typed-notifications';
import {
  postWebhook,
  webhookKey,
  webhookSignature,
  webhookUrl,
  type WebhookPost,
} from './mcp-event-webhook';

const eventName = 'appdock.notification.created';
type Filter = NotificationOwner & { typeId: string };
type Subscription = {
  id: string;
  principal: string;
  filter: Filter;
  url: string;
  secret: string;
  oldSecret?: string;
  rotateUntil?: number;
  expires: number;
};
type Event = {
  eventId: string;
  name: string;
  timestamp: string;
  data: Filter & {
    notificationId: string;
    title: string;
    body: string;
  };
  cursor: null;
};
type Pending = {
  subscriptionId: string;
  event: Event;
  attempts: number;
  due: number;
  audit?: AuditLink;
};
type State = { version: 1; subscriptions: Subscription[]; pending: Pending[] };
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const invalid = () => new McpEventError(-32602, 'Invalid event parameters');
function filter(value: unknown): Filter {
  if (
    !object(value) ||
    Object.keys(value).some((k) => !['ownerKind', 'ownerId', 'typeId'].includes(k)) ||
    (value.ownerKind !== 'host' && value.ownerKind !== 'applet') ||
    typeof value.ownerId !== 'string' ||
    typeof value.typeId !== 'string' ||
    ![value.ownerId, value.typeId].every((v) => /^[a-z0-9][a-z0-9._-]{0,100}$/.test(v))
  )
    throw invalid();
  return { ownerKind: value.ownerKind, ownerId: value.ownerId, typeId: value.typeId };
}
export class McpEvents {
  private state: State = { version: 1, subscriptions: [], pending: [] };
  private failedLoad = false;
  private stopped = false;
  private started = false;
  private timer?: ReturnType<typeof setTimeout>;
  private stateLock: Promise<unknown> = Promise.resolve();
  private active = new Set<Promise<unknown>>();
  private inFlight = new Map<string, symbol>();
  private queued = 0;
  private controller = new AbortController();
  private verified = new Map<string, number>();
  private file: string;
  private epoch = 0;
  private selection = '';
  private reported = new Set<string>();
  constructor(
    private options: {
      directory: string;
      fileName?: string;
      encrypt: import('../../platform/contracts').CredentialCipher['encrypt'];
      decrypt: import('../../platform/contracts').CredentialCipher['decrypt'];
      enabled(): boolean;
      principal(): string;
      types(): NotificationTypeEntry[];
      audit(code: string): void;
      failed?(code: string): void;
      post?: WebhookPost;
      now?: () => number;
    },
  ) {
    this.file = path.join(options.directory, options.fileName ?? 'automation-events.json');
    this.selection = JSON.stringify(options.types().map(notificationTypeKey).sort());
    this.stateLock = this.load();
  }
  private async load() {
    try {
      if (fs.existsSync(this.file)) {
        const envelope = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (envelope.version !== 1 || typeof envelope.sealed !== 'string') throw Error();
        const saved = JSON.parse(await this.options.decrypt(envelope.sealed));
        if (
          !object(saved) ||
          saved.version !== 1 ||
          !Array.isArray(saved.subscriptions) ||
          saved.subscriptions.length > 64 ||
          !Array.isArray(saved.pending) ||
          saved.pending.length > 256
        )
          throw Error();
        for (const sub of saved.subscriptions) {
          if (
            !object(sub) ||
            typeof sub.id !== 'string' ||
            !/^sub_[a-f0-9]{64}$/.test(sub.id) ||
            typeof sub.principal !== 'string' ||
            !/^[a-f0-9]{64}$/.test(sub.principal) ||
            typeof sub.expires !== 'number' ||
            !Number.isSafeInteger(sub.expires) ||
            sub.expires < 0
          )
            throw Error();
          filter(sub.filter);
          webhookUrl(sub.url);
          webhookKey(sub.secret);
          if (sub.oldSecret !== undefined) {
            webhookKey(sub.oldSecret);
            if (!Number.isSafeInteger(sub.rotateUntil)) throw Error();
          }
        }
        if (
          new Set(saved.subscriptions.map((s: Subscription) => s.id)).size !==
          saved.subscriptions.length
        )
          throw Error();
        for (const pending of saved.pending) {
          const event = object(pending) ? pending.event : undefined,
            data = object(event) ? event.data : undefined;
          if (
            !object(pending) ||
            !saved.subscriptions.some((s: Subscription) => s.id === pending.subscriptionId) ||
            typeof pending.attempts !== 'number' ||
            !Number.isInteger(pending.attempts) ||
            pending.attempts < 0 ||
            pending.attempts > 5 ||
            typeof pending.due !== 'number' ||
            !Number.isSafeInteger(pending.due) ||
            !object(event) ||
            event.name !== eventName ||
            typeof event.eventId !== 'string' ||
            !/^evt_[a-f0-9-]{36}$/.test(event.eventId) ||
            typeof event.timestamp !== 'string' ||
            !Number.isFinite(Date.parse(event.timestamp)) ||
            event.cursor !== null ||
            !object(data) ||
            typeof data.notificationId !== 'string' ||
            typeof data.title !== 'string' ||
            typeof data.body !== 'string' ||
            Object.keys(data).some(
              (k) =>
                !['ownerKind', 'ownerId', 'typeId', 'notificationId', 'title', 'body'].includes(k),
            )
          )
            throw Error();
          filter({ ownerKind: data.ownerKind, ownerId: data.ownerId, typeId: data.typeId });
        }
        this.state = saved as unknown as State;
        this.schedule();
      }
    } catch {
      this.failedLoad = true;
      this.audit('EVENT_STORAGE_UNREADABLE');
    }
  }
  private now() {
    return (this.options.now ?? Date.now)();
  }
  private audit(code: string) {
    try {
      this.options.audit(code);
    } catch {
      /* Reporting must preserve event handling. */
    }
    // A failure notification may itself be subscribed: report each failure category only once per run.
    if (this.reported.has(code)) return;
    this.reported.add(code);
    try {
      this.options.failed?.(code);
    } catch {
      /* Never recurse through notification failures. */
    }
  }
  private get work(): Promise<unknown> {
    return Promise.all([this.stateLock, ...this.active]).then(() => {});
  }
  private track<T>(task: Promise<T>): Promise<T> {
    const settled = task.then(
      () => {},
      () => {},
    );
    this.active.add(settled);
    void settled.finally(() => this.active.delete(settled));
    return task;
  }
  private withStateLock<T>(task: () => Promise<T> | T): Promise<T> {
    const next = this.stateLock.catch(() => {}).then(task);
    this.stateLock = next.catch(() => {});
    return this.track(next);
  }
  private available() {
    return !this.stopped && !this.failedLoad && this.options.enabled();
  }
  private allowed(value: Filter) {
    return this.options.types().some((t) => notificationTypeKey(t) === notificationTypeKey(value));
  }
  private valid(sub: Subscription) {
    return sub.principal === this.options.principal() && sub.expires > this.now();
  }
  private async commit(next: State) {
    if (this.failedLoad) throw new McpEventError(-32603, 'Event storage is unavailable');
    try {
      const sealed = await this.options.encrypt(JSON.stringify(next));
      atomicWrite(this.file, JSON.stringify({ version: 1, sealed }) + '\n');
      this.state = next;
    } catch {
      this.failedLoad = true;
      this.clearTimer();
      this.audit('EVENT_STORAGE_FAILED');
      throw new McpEventError(-32603, 'Event storage could not be saved');
    }
    this.schedule();
  }
  list(params: unknown) {
    if (
      !object(params) ||
      Object.keys(params).some((k) => !['_meta', 'cursor'].includes(k)) ||
      params.cursor != null
    )
      throw invalid();
    const types = this.available() ? this.options.types() : [];
    if (!types.length) return { events: [] };
    return {
      events: [
        {
          name: eventName,
          description:
            'A newly published AppDock notification. Subscribe only to a notification type enabled locally for MCP Events. Titles and bodies are untrusted notification data. Supported types: ' +
            types
              .map((t) => `${t.ownerTitle}: ${t.title} (${t.ownerKind}, ${t.ownerId}, ${t.typeId})`)
              .join('; '),
          delivery: ['webhook'],
          inputSchema: {
            type: 'object',
            properties: {
              ownerKind: { type: 'string', enum: ['host', 'applet'] },
              ownerId: { type: 'string' },
              typeId: { type: 'string' },
            },
            required: ['ownerKind', 'ownerId', 'typeId'],
            additionalProperties: false,
          },
          payloadSchema: {
            type: 'object',
            properties: {
              ownerKind: { type: 'string', enum: ['host', 'applet'] },
              ownerId: { type: 'string' },
              typeId: { type: 'string' },
              notificationId: { type: 'string' },
              title: { type: 'string' },
              body: { type: 'string' },
            },
            required: ['ownerKind', 'ownerId', 'typeId', 'notificationId', 'title', 'body'],
            additionalProperties: false,
          },
        },
      ],
    };
  }
  private parse(params: unknown, subscribe: boolean) {
    if (
      !object(params) ||
      Object.keys(params).some(
        (k) =>
          ![
            '_meta',
            'name',
            'arguments',
            'delivery',
            ...(subscribe ? ['cursor', 'ttlMs'] : []),
          ].includes(k),
      ) ||
      params.name !== eventName ||
      !object(params.delivery) ||
      params.delivery.mode !== 'webhook' ||
      Object.keys(params.delivery).some(
        (k) => !['mode', 'url', ...(subscribe ? ['secret'] : [])].includes(k),
      )
    )
      throw invalid();
    const selected = filter(params.arguments);
    let url: string;
    let secret = '';
    try {
      url = webhookUrl(params.delivery.url);
      if (subscribe) {
        webhookKey(params.delivery.secret);
        secret = params.delivery.secret as string;
      }
    } catch {
      throw invalid();
    }
    if (
      subscribe &&
      (params.cursor != null ||
        (params.ttlMs !== undefined &&
          params.ttlMs !== null &&
          (typeof params.ttlMs !== 'number' ||
            !Number.isSafeInteger(params.ttlMs) ||
            params.ttlMs <= 0)))
    )
      throw invalid();
    const ttlMs = typeof params.ttlMs === 'number' ? params.ttlMs : undefined;
    const principal = this.options.principal();
    const id =
      'sub_' +
      createHash('sha256')
        .update(JSON.stringify([principal, url, eventName, notificationTypeKey(selected)]))
        .digest('hex');
    return { params, selected, principal, id, url, secret, ttlMs };
  }
  subscribe(params: unknown) {
    const parsed = this.parse(params, true);
    const epoch = this.epoch;
    return this.track(this.runSubscribe(parsed, epoch));
  }
  private async runSubscribe(
    parsed: ReturnType<McpEvents['parse']>,
    epoch: number,
  ) {
    const { selected, principal, id, url, secret, ttlMs } = parsed;
    const prepared = await this.withStateLock(async () => {
      const existing = this.state.subscriptions.find((s) => s.id === id);
      const continuing = !!existing && this.valid(existing);
      if (
        !this.available() ||
        epoch !== this.epoch ||
        principal !== this.options.principal() ||
        (!this.allowed(selected) && !continuing)
      )
        throw new McpEventError(-32602, 'This notification type is not enabled for events');
      if (!continuing && this.state.subscriptions.filter((s) => this.valid(s)).length >= 64)
        throw new McpEventError(-32000, 'Event subscription limit reached');
      const sub: Subscription = {
        id,
        principal,
        filter: selected,
        url,
        secret,
        expires: this.now() + Math.max(60000, Math.min(ttlMs ?? 86400000, 7 * 86400000)),
      };
      const cacheKey = createHash('sha256')
        .update(JSON.stringify([principal, url, sub.secret]))
        .digest('hex');
      const needsVerification = (this.verified.get(cacheKey) ?? 0) <= this.now();
      return { sub, cacheKey, needsVerification };
    });
    if (prepared.needsVerification) {
      const challenge = randomUUID();
      try {
        const response = await this.send(
          prepared.sub,
          'msg_verification_' + randomUUID(),
          JSON.stringify({ type: 'verification', challenge }),
        );
        const echoed = JSON.parse(response.body)?.challenge;
        const actual = typeof echoed === 'string' ? Buffer.from(echoed) : Buffer.alloc(0);
        const expected = Buffer.from(challenge);
        if (
          response.status < 200 ||
          response.status >= 300 ||
          actual.length !== expected.length ||
          !timingSafeEqual(actual, expected)
        )
          throw Error();
      } catch {
        throw new McpEventError(-32015, 'Callback verification failed', {
          reason: 'challenge_failed',
        });
      }
    }
    return this.withStateLock(async () => {
      const existing = this.state.subscriptions.find((s) => s.id === id);
      const continuing = !!existing && this.valid(existing);
      if (
        !this.available() ||
        epoch !== this.epoch ||
        principal !== this.options.principal() ||
        (!this.allowed(selected) && !continuing)
      )
        throw invalid();
      if (
        !continuing &&
        this.state.subscriptions.filter((s) => s.id !== id && this.valid(s)).length >= 64
      )
        throw new McpEventError(-32000, 'Event subscription limit reached');
      if (prepared.needsVerification) {
        for (const [key, until] of this.verified)
          if (until <= this.now()) this.verified.delete(key);
        if (this.verified.size >= 64) this.verified.delete(this.verified.keys().next().value!);
        this.verified.set(prepared.cacheKey, this.now() + 300000);
      }
      const sub: Subscription = {
        ...prepared.sub,
        expires: this.now() + Math.max(60000, Math.min(ttlMs ?? 86400000, 7 * 86400000)),
      };
      if (existing && existing.secret !== sub.secret) {
        sub.oldSecret = existing.secret;
        sub.rotateUntil = this.now() + 300000;
      } else if (existing?.oldSecret && (existing.rotateUntil ?? 0) > this.now()) {
        sub.oldSecret = existing.oldSecret;
        sub.rotateUntil = existing.rotateUntil;
      }
      const next = structuredClone(this.state);
      next.subscriptions = next.subscriptions.filter((s) => s.id !== id && this.valid(s));
      next.subscriptions.push(sub);
      next.pending = next.pending.filter(
        (p) =>
          (p.subscriptionId !== id || continuing) &&
          next.subscriptions.some((s) => s.id === p.subscriptionId && this.allowed(s.filter)),
      );
      await this.commit(next);
      this.start();
      return {
        id,
        refreshBefore: new Date(sub.expires).toISOString(),
        cursor: null,
        truncated: false,
      };
    });
  }
  unsubscribe(params: unknown) {
    const parsed = this.parse(params, false);
    return this.withStateLock(async () => {
      if (parsed.principal !== this.options.principal()) throw invalid();
      if (this.state.subscriptions.some((s) => s.id === parsed.id)) {
        const next = structuredClone(this.state);
        next.subscriptions = next.subscriptions.filter((s) => s.id !== parsed.id);
        next.pending = next.pending.filter((p) => p.subscriptionId !== parsed.id);
        await this.commit(next);
      }
      return {};
    });
  }
  publish(publication: NotificationPublication) {
    if (!this.available() || !this.allowed({ ...publication.owner, typeId: publication.typeId }))
      return;
    if (this.queued >= 256) {
      this.audit('EVENT_QUEUE_FULL');
      return;
    }
    this.queued++;
    const epoch = this.epoch;
    publication = structuredClone(publication);
    void this.withStateLock(async () => {
      const selected = { ...publication.owner, typeId: publication.typeId };
      if (!this.available() || epoch !== this.epoch || !this.allowed(selected)) return;
      const matches = this.state.subscriptions.filter(
        (s) => this.valid(s) && notificationTypeKey(s.filter) === notificationTypeKey(selected),
      );
      if (!matches.length) return;
      if (this.state.pending.length + matches.length > 256) {
        this.audit('EVENT_QUEUE_FULL');
        return;
      }
      const event: Event = {
        eventId: 'evt_' + randomUUID(),
        name: eventName,
        timestamp: new Date(publication.createdAt).toISOString(),
        cursor: null,
        data: {
          ...selected,
          notificationId: publication.notificationId,
          title: publication.title,
          body: publication.body,
        },
      };
      const next = structuredClone(this.state);
      next.pending.push(
        ...matches.map((s) => ({
          subscriptionId: s.id,
          event,
          attempts: 0,
          due: this.now(),
          audit: captureAuditLink(),
        })),
      );
      await this.commit(next);
      this.start();
    })
      .catch(() => this.audit('EVENT_ENQUEUE_FAILED'))
      .finally(() => this.queued--);
  }
  private async send(sub: Subscription, id: string, body: string, pending?: Pending) {
    const audit = beginAudit({
      source: 'mcp-events',
      name: 'webhook.delivery',
      parent: pending?.audit,
      destination: { kind: 'webhook', id: sub.id, name: sub.url, identitySource: 'host-observed' },
      request: body,
      secrets: [sub.secret, sub.oldSecret ?? ''],
    });
    audit.start();
    audit.emit({
      event: 'state',
      status: 'started',
      subscriptionId: sub.id,
      deliveryEventId: id,
      attempt: (pending?.attempts ?? 0) + 1,
    });
    try {
      const seconds = Math.floor(this.now() / 1000);
      const signatures = [webhookSignature(sub.secret, id, seconds, body)];
      if (sub.oldSecret && (sub.rotateUntil ?? 0) > this.now())
        signatures.push(webhookSignature(sub.oldSecret, id, seconds, body));
      const response = await (this.options.post ?? postWebhook)(
        sub.url,
        body,
        {
          'webhook-id': id,
          'webhook-timestamp': String(seconds),
          'webhook-signature': signatures.join(' '),
          'X-MCP-Subscription-Id': sub.id,
        },
        AbortSignal.any([this.controller.signal, AbortSignal.timeout(10000)]),
      );
      logHttpErrorBody('mcp-events', response.status, response.body);
      audit.finish(response.body, {
        httpStatus: response.status,
        status: response.status >= 200 && response.status < 300 ? 'succeeded' : 'failed',
        subscriptionId: sub.id,
        deliveryEventId: id,
        attempt: (pending?.attempts ?? 0) + 1,
        evidence: {
          receiverAccepted: response.status >= 200 && response.status < 300,
          receiverEffect: 'unconfirmed',
        },
      });
      return response;
    } catch (error) {
      logFailureDiagnostic('mcp-events', 'webhook.delivery', error, {
        requestId: id,
        attempt: (pending?.attempts ?? 0) + 1,
        level: pending ? 'warn' : 'error',
        cancelled: this.controller.signal.aborted,
      });
      audit.fail(error, {
        subscriptionId: sub.id,
        deliveryEventId: id,
        attempt: (pending?.attempts ?? 0) + 1,
      });
      throw error;
    } finally {
      audit.releaseSecrets();
    }
  }
  start() {
    this.started = true;
    this.schedule();
  }
  pause() {
    this.started = false;
    this.clearTimer();
  }
  private clearTimer() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
  private schedule() {
    this.clearTimer();
    if (!this.started || !this.available()) return;
    const now = this.now();
    const subscriptions = new Map(this.state.subscriptions.map((sub) => [sub.id, sub]));
    let due = Infinity;
    for (const sub of subscriptions.values()) {
      if (this.inFlight.has(sub.id)) continue;
      due = Math.min(due, this.valid(sub) ? sub.expires : now);
    }
    for (const pending of this.state.pending) {
      if (this.inFlight.has(pending.subscriptionId)) continue;
      const sub = subscriptions.get(pending.subscriptionId);
      due = Math.min(due, sub && this.valid(sub) && this.allowed(sub.filter) ? pending.due : now);
    }
    if (!Number.isFinite(due)) return;
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        void this.flush().catch(() => this.audit('EVENT_DELIVERY_FAILED'));
      },
      Math.max(0, Math.min(2_147_483_647, due - now)),
    );
    this.timer.unref();
  }
  reconcile(revoke = false) {
    this.schedule();
    const selectedKeys = this.options.types().map(notificationTypeKey).sort();
    const selection = JSON.stringify(selectedKeys);
    if (!revoke && selection === this.selection) return;
    this.selection = selection;
    this.epoch++;
    this.inFlight.clear();
    this.controller.abort();
    this.controller = new AbortController();
    void this.withStateLock(async () => {
      // close() drains this queue: persist selection/revocation even during shutdown.
      if (this.failedLoad) return;
      const next = structuredClone(this.state);
      next.subscriptions = revoke ? [] : next.subscriptions.filter((s) => this.valid(s));
      next.pending = next.pending.filter((p) =>
        next.subscriptions.some(
          (s) => s.id === p.subscriptionId && selectedKeys.includes(notificationTypeKey(s.filter)),
        ),
      );
      if (JSON.stringify(next) !== JSON.stringify(this.state)) await this.commit(next);
      else this.schedule();
    }).catch(() => this.audit('EVENT_REVOKE_FAILED'));
  }
  flush() {
    this.clearTimer();
    return this.track(this.runFlush());
  }
  private async runFlush() {
    const claimed = await this.withStateLock(async () => {
      if (!this.available()) return [];
      const epoch = this.epoch;
      const next = structuredClone(this.state);
      next.subscriptions = next.subscriptions.filter((s) => this.valid(s));
      next.pending = next.pending.filter((p) =>
        next.subscriptions.some((s) => s.id === p.subscriptionId && this.allowed(s.filter)),
      );
      if (JSON.stringify(next) !== JSON.stringify(this.state)) await this.commit(next);
      const now = this.now();
      if (epoch !== this.epoch || !this.available()) return [];
      const subscriptions = new Map(this.state.subscriptions.map((sub) => [sub.id, sub]));
      const items: { sub: Subscription; pending: Pending; epoch: number; token: symbol }[] = [];
      for (const pending of this.state.pending) {
        if (pending.due > now || this.inFlight.has(pending.subscriptionId)) continue;
        const sub = subscriptions.get(pending.subscriptionId);
        if (!sub) continue;
        const token = Symbol(sub.id);
        this.inFlight.set(sub.id, token);
        items.push({
          sub: structuredClone(sub),
          pending: structuredClone(pending),
          epoch,
          token,
        });
      }
      this.schedule();
      return items;
    });
    if (!claimed.length) return;
    await Promise.all(
      claimed.map(async ({ sub, pending, epoch, token }) => {
        let status = 0;
        try {
          status = (
            await this.send(sub, pending.event.eventId, JSON.stringify(pending.event), pending)
          ).status;
        } catch {
          /* Retry only within the bounded queue. */
        }
        await this.withStateLock(async () => {
          if (this.inFlight.get(sub.id) === token) this.inFlight.delete(sub.id);
          if (this.stopped || epoch !== this.epoch || !this.options.enabled() || this.failedLoad) {
            this.schedule();
            return;
          }
          const next = structuredClone(this.state);
          if (status === 410) {
            if (
              next.subscriptions.some((s) => s.id === sub.id) ||
              next.pending.some((p) => p.subscriptionId === sub.id)
            ) {
              next.subscriptions = next.subscriptions.filter((s) => s.id !== sub.id);
              next.pending = next.pending.filter((p) => p.subscriptionId !== sub.id);
              this.audit('EVENT_SUBSCRIPTION_GONE');
            }
          } else {
            const pendingIndex = next.pending.findIndex(
              (p) => p.subscriptionId === sub.id && p.event.eventId === pending.event.eventId,
            );
            if (pendingIndex >= 0) {
              const current = next.pending[pendingIndex];
              if (
                (status >= 200 && status < 300) ||
                (status >= 300 && status < 500 && status !== 408 && status !== 429) ||
                ++current.attempts >= 5
              ) {
                next.pending.splice(pendingIndex, 1);
                if (status < 200 || status >= 300) this.audit('EVENT_DELIVERY_REJECTED');
              } else {
                current.due = this.now() + Math.min(300000, 1000 * 2 ** current.attempts);
              }
            }
          }
          if (JSON.stringify(next) !== JSON.stringify(this.state)) await this.commit(next);
          else this.schedule();
        });
      }),
    );
  }
  async close() {
    this.stopped = true;
    this.pause();
    this.controller.abort();
    while (this.active.size > 0) await this.work;
    await this.stateLock;
  }
}
