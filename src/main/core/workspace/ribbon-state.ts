import { hostText } from '../../../shared/i18n';
import { stateStorage, type StateStorage } from '../storage/state-storage';
import { validGroupId } from '../../../shared/applet-pages';

/** PC-local UI state. A failed write never changes the published state. */
export class RibbonState {
  private expanded: Record<string, boolean> = {};
  private storage: StateStorage;
  constructor(
    storage: StateStorage | string,
    private changed: () => void,
    private failed: (error: unknown) => void,
    private groupIds?: () => string[],
  ) {
    this.storage = stateStorage(storage);
    try {
      const value = this.storage.read();
      if (value === undefined) return;
      if (!value || typeof value !== 'object' || Array.isArray(value))
        throw Error(hostText('services.ribbonState.readFailed'));
      const record = value as Record<string, unknown>;
      if (
        record.schemaVersion !== 1 ||
        !record.expanded ||
        Array.isArray(record.expanded) ||
        typeof record.expanded !== 'object' ||
        (record.displayMode !== undefined &&
          record.displayMode !== 'compact' &&
          record.displayMode !== 'expanded') ||
        Object.entries(record.expanded).some(
          ([id, open]) => !validGroupId(id) || typeof open !== 'boolean',
        )
      )
        throw Error(hostText('services.ribbonState.readFailed'));
      this.expanded = record.expanded as Record<string, boolean>;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') failed(error);
    }
  }
  isExpanded(id: string) {
    return (!this.groupIds || this.groupIds().includes(id)) && this.expanded[id] === true;
  }
  set(id: string, open: boolean) {
    if (!validGroupId(id) || (this.groupIds && !this.groupIds().includes(id)))
      throw Error(hostText('services.ribbonState.invalidId'));
    if (this.isExpanded(id) === open) return false;
    const next = {
      ...Object.fromEntries(
        Object.entries(this.expanded).filter(
          ([key]) => !this.groupIds || this.groupIds().includes(key),
        ),
      ),
      [id]: open,
    };
    this.write(next);
    this.expanded = next;
    this.changed();
    return true;
  }
  private write(expanded: Record<string, boolean>) {
    try {
      this.storage.write({ schemaVersion: 1, expanded });
    } catch (error) {
      this.failed(error);
      throw Error(hostText('services.ribbonState.saveFailed'));
    }
  }
}
