import { hostText } from '../../../../shared/i18n';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { atomicWriteFileSync } from '../../../core/storage/atomic-replace';
import type { TypedNotifications } from '../../../core/notifications/typed-notifications';
/** A PC-local receipt prevents replaying the same updater result after another ordinary restart. */
export function publishUpdateResult(
  bytes: string,
  options: {
    typed: TypedNotifications;
    receiptFile: string;
    openDetails(): Promise<void>;
    warn(message: string): void;
  },
) {
  const result = JSON.parse(bytes);
  if (result?.ok !== true) return false;
  const hash = createHash('sha256').update(bytes).digest('hex');
  let writable = true;
  if (fs.existsSync(options.receiptFile)) {
    try {
      const previous = JSON.parse(fs.readFileSync(options.receiptFile, 'utf8'));
      if (previous.schemaVersion === 1 && previous.lastHash === hash) return true;
      if (previous.schemaVersion !== 1) {
        writable = false;
        options.warn(hostText('services.updateResultNotification.unsupportedRecord'));
      }
    } catch {
      options.warn(hostText('services.updateResultNotification.readFailed'));
    }
  }
  options.typed.publish({ ownerKind: 'host', ownerId: 'updates' }, 'available', {
    level: 'info',
    title: hostText('services.updateResultNotification.title'),
    body: hostText('services.updateResultNotification.completed'),
    dedupeKey: hash,
    historyText: {
      title: hostText('services.updateResultNotification.title'),
      body: hostText('services.updateResultNotification.historyCompleted'),
    },
    actions: [
      {
        key: 'details',
        opensPage: true,
        label: hostText('services.updateResultNotification.openUpdates'),
        run: options.openDetails,
      },
    ],
  });
  // Suppressed results are consumed too, so switching preferences back on does not replay old updates.
  if (!writable) return true;
  try {
    atomicWriteFileSync(options.receiptFile, JSON.stringify({ schemaVersion: 1, lastHash: hash }));
  } catch {
    options.warn(hostText('services.updateResultNotification.saveFailed'));
  }
  return true;
}
