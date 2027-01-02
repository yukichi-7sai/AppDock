import { hostText } from '../../../shared/i18n';
import { randomUUID } from 'node:crypto';
import {
  showNotification,
  type NativeNotificationInput,
  type NativeNotificationHandle,
} from '../electron/notifications';
import type { NotificationService } from '../../core/notifications/notification-service';
type Slot = {
  signature: string;
  handle?: NativeNotificationHandle;
  activated?: boolean;
  paused?: boolean;
  browserUrl?: string;
};
/** Best-effort OS projection. OS timeout/close never resolves the business notification. */
export class NotificationWindowsAdapter {
  private slots = new Map<string, Slot>();
  private stop: () => void;
  private stopEnded: () => void;
  private queued = false;
  private disposed = false;
  constructor(
    private service: NotificationService,
    private options: {
      openCenter(): Promise<void>;
      showHost(): Promise<void>;
      failed(): void;
      ready?(): boolean;
      deliver?(input: NativeNotificationInput): NativeNotificationHandle;
    },
  ) {
    this.stopEnded = service.subscribeEnded((id, status) => {
      if (status !== 'acknowledged') return;
      const slot = this.slots.get(id);
      if (!slot) return;
      this.slots.delete(id);
      try {
        slot.handle?.close();
      } catch {
        this.options.failed();
      }
    });
    this.stop = service.subscribe(() => {
      if (!this.queued) {
        this.queued = true;
        queueMicrotask(() => {
          this.queued = false;
          this.refresh();
        });
      }
    });
    this.refresh();
  }
  private async activate(id: string, advertisedAction?: string) {
    const item = this.service.activeItem(id);
    const { actionId, showHost } = this.service.windowsOptions(id);
    if (
      !this.service.isPaused() &&
      item?.targets.includes('windows') &&
      actionId &&
      actionId === advertisedAction
    ) {
      if (showHost) await this.options.showHost();
      await this.service.invoke({
        notificationId: id,
        revision: item.revision,
        requestId: randomUUID(),
        type: 'invoke',
        actionId,
      });
    } else await this.options.openCenter();
  }
  refresh() {
    if (this.disposed || this.options.ready?.() === false) return;
    if (this.service.isPaused()) {
      for (const slot of this.slots.values()) {
        if (slot.paused) continue;
        slot.paused = true;
        const handle = slot.handle;
        slot.handle = undefined;
        try {
          handle?.close();
        } catch {
          this.options.failed();
        }
      }
      return;
    }
    const items = this.service.targetItems('windows'),
      ids = new Set(items.map((i) => i.id));
    for (const [id, slot] of this.slots)
      if (!ids.has(id)) {
        this.slots.delete(id);
        try {
          if (slot.browserUrl && !this.service.windowsOptions(id).active) slot.handle?.release();
          else slot.handle?.close();
        } catch {
          this.options.failed();
        }
      }
    for (const item of items) {
      const { silent, actionId, browserUrl } = this.service.windowsOptions(item.id);
      const signature = JSON.stringify([item.title, item.body, item.level, silent, actionId, browserUrl]);
      const old = this.slots.get(item.id);
      if (old?.signature === signature && !old.paused) continue;
      // Replace only changed content; reads, delivery reports and busy state never repost a toast.
      this.slots.delete(item.id);
      try {
        old?.handle?.close();
      } catch {
        this.options.failed();
      }
      const slot: Slot = { signature, browserUrl };
      this.slots.set(item.id, slot);
      this.service.setDelivery('windows', [item.id], 'pending');
      const state = (value: 'accepted' | 'hidden' | 'failed') => {
        if (this.disposed || this.slots.get(item.id) !== slot) return;
        this.service.setDelivery('windows', [item.id], value);
      };
      try {
        const hasAction = actionId !== undefined;
        const labels = {
          info: hostText('services.notificationWindowsAdapter.information'),
          warning: hostText('services.notificationWindowsAdapter.warning'),
          error: hostText('services.notificationWindowsAdapter.error'),
        };
        slot.handle = (this.options.deliver ?? showNotification)({
          id: item.id,
          title: hasAction
            ? item.title
            : hostText('services.notificationWindowsAdapter.titleWithLevel', {
                level: labels[item.level],
                title: item.title,
              }),
          body:
            item.actions.length && !hasAction
              ? hostText('services.notificationWindowsAdapter.bodyWithActions', { body: item.body })
              : item.body,
          level: item.level,
          browserUrl,
          silent: silent || (old?.paused === true && old.signature === signature),
          clicked: () => {
            if (this.disposed || this.slots.get(item.id) !== slot || slot.activated) return;
            slot.activated = true;
            void this.activate(item.id, actionId).catch(() => this.options.failed());
          },
          failed: () => {
            state('failed');
            this.options.failed();
          },
          closed: () => state('hidden'),
        });
        // A synchronous transport failure callback must not be overwritten as accepted.
        const current = this.service.activeItem(item.id);
        if (current?.delivery.windows === 'pending') state('accepted');
      } catch {
        state('failed');
        this.options.failed();
      }
    }
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.stopEnded();
    // Keep Windows history at shutdown; invalidate in-memory callbacks without restoring them next launch.
    for (const slot of this.slots.values()) {
      try {
        slot.handle?.release();
      } catch {
        this.options.failed();
      }
    }
    this.slots.clear();
  }
}
