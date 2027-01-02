import { sameSpaceLocation, type SpaceLocation, type SpacePathChange } from '../../../shared/space';
import { rebaseSpaceLocation } from './space-view-state';

/** Session-only root-aware history, independent from display preferences and Windows Undo. */
export class SpaceNavigation {
  private folders: SpaceLocation[] = [];
  private index = 0;
  sync(folder: SpaceLocation) {
    if (!this.folders.length) this.folders.push({ ...folder });
    else this.folders[this.index] = { ...folder };
  }
  visit(from: SpaceLocation, folder: SpaceLocation, keepForward = false) {
    this.sync(from);
    if (sameSpaceLocation(from, folder)) return;
    const next = this.index + 1;
    this.folders.splice(next, keepForward ? 0 : this.folders.length - next, { ...folder });
    this.index++;
  }
  snapshot(allowed: (folder: SpaceLocation) => boolean = () => true) {
    return {
      back: this.folders.slice(0, this.index).some(allowed),
      forward: this.folders.slice(this.index + 1).some(allowed),
    };
  }
  async move(
    direction: -1 | 1,
    exists: (folder: SpaceLocation) => Promise<boolean>,
    commit: (folder: SpaceLocation) => void,
    allowed: (folder: SpaceLocation) => boolean = () => true,
  ) {
    const current = this.folders[this.index];
    for (
      let next = this.index + direction;
      next >= 0 && next < this.folders.length;
      next += direction
    ) {
      const folder = this.folders[next];
      if (!allowed(folder)) continue;
      if (!sameSpaceLocation(folder, current) && (await exists(folder))) {
        commit(folder);
        this.index = next;
        return folder;
      }
      this.folders.splice(next, 1);
      if (next < this.index) this.index--;
      if (direction > 0) next--;
    }
    return undefined;
  }
  apply(changes: readonly SpacePathChange[]) {
    this.folders = this.folders.map((folder) => rebaseSpaceLocation(folder, changes) ?? folder);
  }
}
