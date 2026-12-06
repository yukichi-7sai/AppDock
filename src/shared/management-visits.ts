import type { ManagementHistory } from './system-management';

/** Back and Forward address the same visit. A new tree selection can inherit the last filters. */
export class ManagementVisits<T> {
  private visits = new Map<number, T>();
  private last?: T;

  open(history: ManagementHistory | undefined, create: (last?: T) => T) {
    if (!history) return;
    for (const id of this.visits.keys()) if (!history.retained.includes(id)) this.visits.delete(id);
    const visit = this.visits.get(history.current) ?? create(this.last);
    this.visits.set(history.current, visit);
    this.last = visit;
    return visit;
  }
}
