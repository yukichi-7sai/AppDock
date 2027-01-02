import {
  defaultCommandCenterLayout,
  validCommandCenterLayout,
  type CommandCenterLayout,
} from '../../../shared/command-center-layout';
import type { StateStorage } from '../storage/state-storage';

export class CommandCenterState {
  private layout = structuredClone(defaultCommandCenterLayout);
  private blocked = false;
  constructor(private storage: StateStorage) {
    try {
      const value = storage.read();
      if (value !== undefined) {
        if (!validCommandCenterLayout(value)) throw Error('Invalid command center layout');
        this.layout = structuredClone(value);
      }
    } catch {
      this.blocked = true;
    }
  }
  snapshot() {
    return { layout: structuredClone(this.layout), unavailable: this.blocked };
  }
  save(layout: unknown) {
    if (this.blocked || !validCommandCenterLayout(layout))
      throw Error('Invalid command center layout');
    this.storage.write(layout);
    this.layout = structuredClone(layout);
  }
}
