import type { GestureIndicatorModel } from '../../../shared/gesture-indicator';

interface Presentation {
  model: GestureIndicatorModel;
  followCursor: boolean;
}
interface Output {
  show(model: GestureIndicatorModel, followCursor?: boolean): void;
  hide(): void;
}

/** The newest visible operation owns the window; background updates never steal or hide it. */
export class GestureIndicatorSessions {
  private entries = new Map<string, Presentation>();
  private rendered = '';
  constructor(private output: () => Output | undefined) {}
  show(id: string, model: GestureIndicatorModel, followCursor: boolean) {
    this.entries.set(id, { model, followCursor });
    this.render();
  }
  replace(prefix: string, entries: [string, Presentation][]) {
    const ids = new Set(entries.map(([id]) => id));
    for (const id of this.entries.keys())
      if (id.startsWith(prefix) && !ids.has(id)) this.entries.delete(id);
    for (const [id, presentation] of entries) this.entries.set(id, presentation);
    this.render();
  }
  hide(prefix: string) {
    this.replace(prefix, []);
  }
  clear() {
    this.entries.clear();
    this.render();
  }
  private render() {
    const entry = [...this.entries].at(-1);
    if (!entry) {
      this.rendered = '';
      this.output()?.hide();
      return;
    }
    const key = JSON.stringify(entry);
    if (key === this.rendered) return;
    this.rendered = key;
    this.output()?.show(entry[1].model, entry[1].followCursor);
  }
}
