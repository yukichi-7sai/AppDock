import { createHash } from 'node:crypto';
import {
  assertUiStateValue,
  validUiStateKey,
  type AppletUiStateSnapshot,
} from '../../../shared/applet-ui-state';
import { SettingsConflictError, type SettingsStore } from '../settings/settings';
import type { StateStorage } from '../storage/state-storage';
import { hostText } from '../../../shared/i18n';

const revision = (value: unknown) =>
  createHash('sha256')
    .update(JSON.stringify(value ?? null))
    .digest('hex');

export class AppletUiState {
  private stores = new Map<string, Map<string, StateStorage>>();
  constructor(private settings: SettingsStore) {}
  private storage(owner: string, key: unknown) {
    if (!validUiStateKey(owner) || !validUiStateKey(key))
      throw Error('Invalid Applet UI state key');
    let keys = this.stores.get(owner);
    if (!keys) this.stores.set(owner, (keys = new Map()));
    let storage = keys.get(key);
    if (!storage) {
      storage = this.settings.uiStateStorage('applets', owner, key);
      keys.set(key, storage);
    }
    return storage;
  }
  get(owner: string, key: unknown): AppletUiStateSnapshot {
    const value = this.storage(owner, key).read() ?? null;
    return { value: structuredClone(value), revision: revision(value) };
  }
  set(
    owner: string,
    key: unknown,
    value: unknown,
    expectedRevision: unknown,
  ): { revision: string } {
    assertUiStateValue(value);
    const storage = this.storage(owner, key);
    const current = storage.read();
    if (typeof expectedRevision !== 'string' || expectedRevision !== revision(current))
      throw new SettingsConflictError(hostText('services.settings.changedBeforeSave'));
    storage.write(structuredClone(value));
    return { revision: revision(value) };
  }
}
