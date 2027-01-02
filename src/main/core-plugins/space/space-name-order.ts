/** A mounted page retains only its current names. OS ordering is batched off the UI thread. */
export class SpaceNameOrder {
  private wanted = new Set<string>();
  private order = new Map<string, number>();
  private newlyRanked = new Set<string>();
  private running = false;
  private closed = false;
  private failed?: Set<string>;
  constructor(
    private sort: (names: string[], sorted: string[]) => Promise<string[]>,
    private changed: () => void,
    private diagnostic: (error: unknown) => void,
  ) {}
  retain(names: string[]) {
    if (this.closed) return;
    this.wanted = new Set(names);
    for (const name of this.order.keys()) if (!this.wanted.has(name)) this.order.delete(name);
    this.prepareIfNeeded();
  }
  add(names: string[]) {
    if (this.closed) return;
    for (const name of names) this.wanted.add(name);
    this.prepareIfNeeded();
  }
  takeChanges() {
    const ranked = this.newlyRanked;
    if (ranked.size) this.newlyRanked = new Set();
    return ranked;
  }
  get ready() {
    return this.order.size === this.wanted.size;
  }
  get pending() {
    return !this.ready && this.running;
  }
  canDisplay(name: string) {
    // If the helper fails, keep the files accessible with the existing fallback order.
    return this.order.has(name) || this.failed?.has(name) === true;
  }
  compare = (left: string, right: string) =>
    (this.order.get(left) ?? Number.MAX_SAFE_INTEGER) -
    (this.order.get(right) ?? Number.MAX_SAFE_INTEGER);
  private prepareIfNeeded() {
    if (this.closed || this.running || this.ready) return;
    const failed = this.failed;
    if (failed?.size === this.wanted.size && [...this.wanted].every((name) => failed.has(name)))
      return;
    void this.prepare();
  }
  private async prepare() {
    this.running = true;
    const previous = [...this.order.keys()];
    const added = [...this.wanted].filter((name) => !this.order.has(name));
    const expected = new Set(this.wanted);
    try {
      const sorted = await this.sort(added, previous);
      if (this.closed) return;
      if (
        sorted.length !== expected.size ||
        sorted.some((name) => !expected.has(name)) ||
        new Set(sorted).size !== expected.size
      )
        throw Error('INVALID_NAME_ORDER');
      const order = new Map<string, number>();
      for (const name of sorted) {
        if (!this.wanted.has(name)) continue;
        if (!this.order.has(name)) this.newlyRanked.add(name);
        order.set(name, order.size);
      }
      this.order = order;
      this.failed = undefined;
    } catch (error) {
      if (!this.closed) {
        this.failed = expected;
        this.diagnostic(error);
      }
    } finally {
      this.running = false;
      if (!this.closed) {
        this.prepareIfNeeded();
        this.changed();
      }
    }
  }
  reset() {
    this.failed = undefined;
    this.prepareIfNeeded();
  }
  dispose() {
    this.closed = true;
    this.order.clear();
    this.wanted.clear();
    this.newlyRanked.clear();
    this.failed = undefined;
  }
}
