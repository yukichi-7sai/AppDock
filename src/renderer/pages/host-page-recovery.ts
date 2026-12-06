import type { HostPageModel, HostPageUpdate } from '../../shared/host-pages';
import type { SpacePageModel } from '../../shared/space-page';
import type { SpacePageDelta } from '../../shared/space-page-update';

export interface HostPageRecoveryOptions {
  pageId: string;
  getCurrent(): HostPageModel | undefined;
  accept(next: HostPageModel | null): void;
  applyDelta?(base: SpacePageModel, delta: SpacePageDelta): SpacePageModel | null | undefined;
  fetchFull(pageId: string): Promise<HostPageModel | null>;
  onError(message: string): void;
}

/** Coordinates space-delta merging and bounded full-snapshot recovery without spinning. */
export function createHostPageRecovery(options: HostPageRecoveryOptions) {
  let live = true;
  let recovering = false;
  let wantedRevision = 0;

  const recover = async () => {
    if (recovering) return;
    recovering = true;
    try {
      while (live && (options.getCurrent()?.revision ?? -1) < wantedRevision) {
        const target = wantedRevision;
        const before = options.getCurrent()?.revision ?? -1;
        const full = await options.fetchFull(options.pageId);
        if (!live || !full) return;
        options.accept(full);
        const after = options.getCurrent()?.revision ?? -1;
        // Stop immediately when the host did not advance past the revision we already hold
        // and no newer delta raised the target while the request was in flight.
        if (after <= before && wantedRevision <= target) break;
      }
    } catch (e) {
      if (live) options.onError(e instanceof Error ? e.message : String(e));
    } finally {
      recovering = false;
    }
  };

  return {
    handleUpdate(update: HostPageUpdate) {
      if (!live || update.id !== options.pageId) return;
      if (update.kind !== 'space-delta') {
        options.accept(update);
        return;
      }
      const base = options.getCurrent();
      if (base && update.revision <= base.revision) return;
      const merged = base?.kind === 'space' ? options.applyDelta?.(base, update) : null;
      if (merged) {
        options.accept(merged);
        return;
      }
      wantedRevision = Math.max(wantedRevision, update.revision);
      void recover();
    },
    dispose() {
      live = false;
    },
  };
}
