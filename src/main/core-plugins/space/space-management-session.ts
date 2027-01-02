import { randomUUID } from 'node:crypto';
import type { DataGridLayout } from '../../../shared/data-grid-columns';
import type {
  SpaceManagementLayout,
  SpaceManagementModel,
  SpaceManagementTarget,
} from '../../../shared/space-management';

export interface SpaceManagementHost {
  place(): Pick<SpaceManagementModel, 'visit' | 'retained' | 'target' | 'navigationRequest'> | undefined;
  open(target: SpaceManagementTarget): void | Promise<void>;
  close(): void | Promise<void>;
  layout(): SpaceManagementLayout;
  save(patch: SpaceManagementLayout): void;
}

/** Apply the columns changed by this gesture to the latest shared table layout. */
export function mergeManagementLayout(current: SpaceManagementLayout, patch: SpaceManagementLayout, previous?: SpaceManagementLayout) {
  if (!previous) return patch;
  const merged = { ...patch };
  for (const key of ['folders', 'workViews', 'valueGrid', 'extensions', 'associations'] as const) {
    if (!Object.hasOwn(patch, key) || !patch[key]) continue;
    const before: DataGridLayout<string> = previous[key] ?? {};
    const after: DataGridLayout<string> = patch[key];
    const grid: DataGridLayout<string> = { ...current[key] };
    if (before.forceStacked !== after.forceStacked) grid.forceStacked = after.forceStacked;
    if (after.columnWidths || before.columnWidths) {
      const widths = { ...grid.columnWidths };
      for (const column of new Set([...Object.keys(before.columnWidths ?? {}), ...Object.keys(after.columnWidths ?? {})])) {
        if (after.columnWidths?.[column] === before.columnWidths?.[column]) continue;
        if (after.columnWidths?.[column] === undefined) delete widths[column];
        else widths[column] = after.columnWidths[column];
      }
      grid.columnWidths = widths;
    }
    if (after.hiddenColumns || before.hiddenColumns) {
      const hidden = new Set(grid.hiddenColumns);
      for (const column of new Set([...(before.hiddenColumns ?? []), ...(after.hiddenColumns ?? [])])) {
        if (!!after.hiddenColumns?.includes(column) === !!before.hiddenColumns?.includes(column)) continue;
        if (after.hiddenColumns?.includes(column)) hidden.add(column);
        else hidden.delete(column);
      }
      grid.hiddenColumns = [...hidden];
    }
    Object.assign(merged, { [key]: grid });
  }
  return merged;
}

/** A Back/Forward visit gets fresh operation authority each time it becomes visible. */
export class SpaceManagementSession {
  private visit?: number;
  private section?: SpaceManagementTarget['section'];
  private token?: string;
  private editorMounted = false;
  private leave?: { id: string; result: Promise<boolean>; resolve(allow: boolean): void };
  constructor(private host: SpaceManagementHost | undefined) {}

  snapshot(): SpaceManagementModel | undefined {
    const place = this.host?.place();
    if (this.visit !== place?.visit || this.section !== place?.target.section) {
      this.dispose();
      this.visit = place?.visit;
      this.section = place?.target.section;
      if (place) this.token = randomUUID();
    }
    if (place && this.token && this.host)
      return {
        ...place,
        token: this.token,
        layout: this.host.layout(),
        leaveRequest: this.leave?.id,
      };
  }
  accepts(token: string) {
    return !!token && this.snapshot()?.token === token;
  }
  mountEditor(token: string) {
    if (!this.accepts(token)) return false;
    this.editorMounted = true;
    return true;
  }
  allowNavigation() {
    if (!this.snapshot() || !this.editorMounted) return;
    if (!this.leave) {
      let answer!: (allow: boolean) => void;
      const promise = new Promise<boolean>((resolve) => {
        answer = resolve;
      });
      this.leave = { id: randomUUID(), result: promise, resolve: answer };
      return promise;
    }
    return this.leave.result;
  }
  answer(request: string, allowed: boolean) {
    if (!this.leave || request !== this.leave.id || typeof allowed !== 'boolean') return false;
    const pending = this.leave;
    this.leave = undefined;
    pending.resolve(allowed);
    return true;
  }
  dispose() {
    this.leave?.resolve(false);
    this.leave = undefined;
    this.editorMounted = false;
    this.token = undefined;
    this.visit = undefined;
  }
}
