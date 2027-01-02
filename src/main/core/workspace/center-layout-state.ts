import type { StateStorage } from '../storage/state-storage';

export class CenterLayoutState<Layout> {
  private layout: Layout;
  private blocked = false;
  constructor(
    private storage: StateStorage,
    defaults: Layout,
    private valid: (value: unknown) => value is Layout,
  ) {
    this.layout = structuredClone(defaults);
    try {
      const value = storage.read();
      if (value !== undefined) {
        if (!valid(value)) throw Error('Invalid center layout');
        this.layout = structuredClone(value);
      }
    } catch {
      this.blocked = true;
    }
  }
  snapshot() {
    return { layout: structuredClone(this.layout), layoutUnavailable: this.blocked };
  }
  save(value: unknown) {
    if (this.blocked || !this.valid(value)) throw Error('Invalid center layout');
    this.storage.write(value);
    this.layout = structuredClone(value);
  }
}
