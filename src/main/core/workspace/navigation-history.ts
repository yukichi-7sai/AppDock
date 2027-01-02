import type { HistoryDirection } from '../../../shared/navigation';

export interface NavigationPlace {
  route: string;
  spaceManagement?: import('../../../shared/space-management').SpaceManagementTarget;
  managementView?: import('../../../shared/system-management').ManagementView;
  centerTarget?: import('../../../shared/system-management').ManagementCenterTarget;
  assignmentTarget?: import('../../../shared/system-management').ManagementAssignmentTarget;
  pageId?: string;
  itemId?: string;
  /** A page link can request the form even if the same category last showed JSON. */
  settingsMode?: 'form';
}
function samePlace(a: NavigationPlace, b: NavigationPlace) {
  return (
    a.route === b.route &&
    a.spaceManagement?.section === b.spaceManagement?.section &&
    a.managementView === b.managementView &&
    sameCenterTarget(a.centerTarget, b.centerTarget) &&
    sameAssignmentTarget(a.assignmentTarget, b.assignmentTarget) &&
    a.pageId === b.pageId &&
    a.itemId === b.itemId
  );
}

function sameCenterTarget(a: NavigationPlace['centerTarget'], b: NavigationPlace['centerTarget']) {
  if (a?.view === 'core-plugins' && b?.view === a.view) return a.pluginId === b.pluginId;
  if (a?.view === 'applet-management' && b?.view === a.view) return a.appletId === b.appletId && a.mode === b.mode;
  if (a?.view === 'jobs' && b?.view === 'jobs') return a.group === b.group;
  if (a?.view === 'logs' && b?.view === 'logs') return a.source === b.source;
  if (a?.view === 'notifications' && b?.view === 'notifications')
    return a.notificationId === b.notificationId;
  return a === b;
}

function sameAssignmentTarget(
  a: NavigationPlace['assignmentTarget'],
  b: NavigationPlace['assignmentTarget'],
) {
  if (a?.view === 'custom-commands' && b?.view === 'custom-commands')
    return a.definitionId === b.definitionId;
  if (a?.view === 'commands' && b?.view === 'commands')
    return a.provider === b.provider && a.commandId === b.commandId;
  if (a?.view === 'gesture-assignments' && b?.view === 'gesture-assignments') {
    if ('method' in a) return 'method' in b && a.method === b.method;
    return 'kind' in b && a.kind === b.kind && a.input === b.input;
  }
  return a === b;
}

/** The current place and at most ten transitions live for the primary window's session. */
export class NavigationHistory {
  private places: NavigationPlace[];
  private cursor = 0;
  private entryIds = new WeakMap<NavigationPlace, number>();
  private nextId = 0;
  constructor(initial: NavigationPlace) {
    this.places = [initial];
  }
  get availability() {
    return { back: this.cursor > 0, forward: this.cursor + 1 < this.places.length };
  }
  /** View state can follow an entry through Back/Forward and be released when it leaves history. */
  entryKeys() {
    const retained = this.places.map((place) => {
      let id = this.entryIds.get(place);
      if (id === undefined) {
        id = ++this.nextId;
        this.entryIds.set(place, id);
      }
      return id;
    });
    return { current: retained[this.cursor], retained };
  }
  visit(place: NavigationPlace, replace = false) {
    if (samePlace(this.places[this.cursor], place)) {
      // Repeating a count or provider link reapplies its filter without adding a Back step.
      if (place.centerTarget) this.places[this.cursor] = place;
      return false;
    }
    if (replace) {
      const current = this.places[this.cursor];
      const visit = current.spaceManagement && place.spaceManagement && this.entryIds.get(current);
      if (visit !== undefined) this.entryIds.set(place, visit);
      this.places[this.cursor] = place;
    }
    else {
      this.places.splice(this.cursor + 1, Infinity, place);
      if (this.places.length > 11) this.places.shift();
      this.cursor = this.places.length - 1;
    }
    return true;
  }
  target(direction: HistoryDirection) {
    return this.places[this.cursor + (direction === 'back' ? -1 : 1)];
  }
  arrive(direction: HistoryDirection, place: NavigationPlace) {
    if (this.target(direction) !== place) return false;
    this.cursor += direction === 'back' ? -1 : 1;
    return true;
  }
  prune(valid: (place: NavigationPlace) => boolean) {
    const kept: NavigationPlace[] = [];
    let cursor = 0;
    this.places.forEach((place, i) => {
      if (i !== this.cursor && !valid(place)) return;
      if (!kept.length || !samePlace(kept[kept.length - 1], place)) kept.push(place);
      if (i === this.cursor) cursor = kept.length - 1;
    });
    this.places = kept;
    this.cursor = cursor;
  }
}
