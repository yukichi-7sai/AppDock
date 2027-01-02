import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { hostText } from '../../../shared/i18n';
import type { DeviceSettingsStore } from '../../core/settings/device-settings-store';
import { gesturePasteContents, type GestureFileChange } from './gesture-files';
import type { fileClipboard } from '../../core/storage/file-clipboard';

/** Clipboard paths stay in the main process; only the confirmation token leaves the host. */
export function gestureAssignmentActions(
  store: DeviceSettingsStore,
  clipboard: typeof fileClipboard,
  assertWritable: () => void,
) {
  let pending: { token: string; change: GestureFileChange } | undefined;
  const save = (change: GestureFileChange) => {
    assertWritable();
    store.saveGestureAssignment(change);
  };
  const clipboardFile = async () => {
    const file = await clipboard.readSingleFile();
    if (file && path.isAbsolute(file) && path.extname(file).toLowerCase() === '.json') return file;
  };
  const assignedTarget = (expected: unknown) => {
    const target = store.gestureAssignmentTarget(expected);
    if (!target.assigned || target.change.before === null)
      throw Error(hostText('settings.commandTriggers.conflict'));
    return target;
  };
  return {
    canPasteGestureAssignment: async () => !!(await clipboardFile()),
    copyGestureAssignment: async ([expected]: unknown[]) => {
      const { change } = assignedTarget(expected);
      await clipboard.copyFile(store.gestureClipboardFile(change));
    },
    pasteGestureAssignment: async ([expected]: unknown[]) => {
      pending = undefined;
      const file = await clipboardFile();
      if (!file) throw Error(hostText('gestureAssignments.noClipboardFile'));
      let bytes: Buffer;
      try {
        if (!(await fs.lstat(file)).isFile()) throw Error();
        bytes = await fs.readFile(file);
      } catch {
        throw Error(hostText('gestureAssignments.unreadableClipboardFile'));
      }
      const { assigned, change } = store.gestureAssignmentTarget(expected);
      change.after = gesturePasteContents(change, bytes).toString('base64');
      if (!assigned) {
        save(change);
        return null;
      }
      // Keep both sides of the proposed replacement stable while the dialog is open.
      pending = { token: randomUUID(), change };
      return pending.token;
    },
    replaceGestureAssignment: async ([token]: unknown[]) => {
      if (!pending || pending.token !== token)
        throw Error(hostText('settings.commandTriggers.conflict'));
      save(pending.change);
      pending = undefined;
    },
    deleteGestureAssignment: async ([expected]: unknown[]) => {
      save(assignedTarget(expected).change);
    },
  };
}
