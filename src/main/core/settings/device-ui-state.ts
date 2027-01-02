import { validSpaceManagementLayout, type SpaceManagementLayout } from '../../../shared/space-management';
import { validGroupId } from '../../../shared/applet-pages';
import {
  isManagementView,
  managementDefaultWidth,
  managementSplitSections,
  managementSectionKey,
  managementViews,
  validManagementLayout,
  validManagementWidth,
  type ManagementLayout,
} from '../../../shared/system-management';
import {
  validGestureAssignmentLayout,
  type GestureAssignmentLayout,
} from '../../../shared/gesture-assignment-layout';
import { validJobCenterLayout, type JobCenterLayout } from '../../../shared/job-center';
import {
  validCommandCenterLayout,
  type CommandCenterLayout,
} from '../../../shared/command-center-layout';
import { validLogLayout, type LogLayout } from '../../../shared/log-view';
import {
  validNotificationCenterLayout,
  type NotificationCenterLayout,
} from '../../../shared/notification-center-layout';
import { parseWindowState, type WindowState } from '../workspace/window-state';
import { validSpaceViewState, type SpaceViewState } from '../../../shared/space';
import { assertUiStateValue, validUiStateKey } from '../../../shared/applet-ui-state';

export interface DeviceUiState {
  applets?: Record<string, Record<string, unknown>>;
  ribbon?: {
    schemaVersion: 1;
    expanded: Record<string, boolean>;
    /** Accepted for older device files only; manual size is now a host setting. */
    displayMode?: 'compact' | 'expanded';
  };
  spaceView?: SpaceViewState;
  spaceManagement?: SpaceManagementLayout;
  logs?: LogLayout;
  commandCenter?: CommandCenterLayout;
  gestureAssignments?: GestureAssignmentLayout;
  notificationCenter?: NotificationCenterLayout;
  jobCenter?: JobCenterLayout;
  systemManagement?: ManagementLayout;
  windows?: Record<string, WindowState>;
}
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function readLogLayout(value: unknown): LogLayout {
  if (validLogLayout(value)) return value;
  if (!object(value)) throw Error('Invalid log UI state');
  const layout = { ...value };
  if (object(value.columnWidths)) {
    const { time, kind, ...widths } = value.columnWidths;
    layout.columnWidths = {
      ...(time !== undefined && { timeOfDay: time }),
      ...(kind !== undefined && { category: kind }),
      ...widths,
    };
  }
  if (Array.isArray(value.hiddenColumns))
    layout.hiddenColumns = [...value.hiddenColumns].flatMap((column) => {
      if (column === 'time') return ['date', 'timeOfDay'];
      if (column === 'kind') return ['level', 'category'];
      return [column];
    });
  if (!validLogLayout(layout)) throw Error('Invalid log UI state');
  return layout;
}

function withoutRemovedAppletColumn(layout: Record<string, unknown>) {
  const lists = layout.lists;
  if (!object(lists) || !object(lists['applet-management'])) return layout;
  const applets = { ...lists['applet-management'] };
  if (object(applets.columnWidths)) {
    const { administrator: _removed, ...widths } = applets.columnWidths;
    applets.columnWidths = widths;
  }
  if (Array.isArray(applets.hiddenColumns))
    applets.hiddenColumns = [...applets.hiddenColumns].filter(
      (column) => column !== 'administrator',
    );
  return { ...layout, lists: { ...lists, 'applet-management': applets } };
}

function readToolbarBoundaries({
  boundaries,
  ...layout
}: Record<string, unknown>): ManagementLayout {
  if (!object(boundaries) || 'sectionSplits' in layout)
    throw Error('Invalid system management boundaries');
  const sectionSplits: Record<string, unknown> = {};
  for (const [id, ratio] of Object.entries(boundaries)) {
    if (
      !managementViews.some((view) => managementSplitSections(view).some((key) => key === id)) ||
      typeof ratio !== 'number' ||
      !Number.isFinite(ratio) ||
      ratio < 0 ||
      ratio > 1
    )
      throw Error('Invalid system management boundary');
    // The old filter position applied to every view. Subsequent edits are independent.
    if (id === 'filters') {
      for (const view of managementViews)
        sectionSplits[managementSectionKey(view, id)] = { pinned: true, ratio };
    } else sectionSplits[id] = { pinned: true, ratio };
  }
  const current = { ...layout, sectionSplits };
  if (!validManagementLayout(current)) throw Error('Invalid system management layout');
  return current;
}
function readManagementLayout(stored: unknown): ManagementLayout {
  if (validManagementLayout(stored)) return stored;
  if (!object(stored)) throw Error('Invalid system management layout');
  const value = withoutRemovedAppletColumn(stored);
  if (validManagementLayout(value)) return value;
  if ('sectionWidths' in value) return readToolbarBoundaries(value);
  if (!validManagementWidth(value.sidebarWidth)) throw Error('Invalid system management layout');
  const { sidebarWidth, secondaryWidth, columnWidths, columnStarts, boundaries, ...rest } = value;
  const widths = columnWidths ?? (secondaryWidth === undefined ? [] : [secondaryWidth]);
  if (
    (columnWidths !== undefined && secondaryWidth !== undefined) ||
    columnWidths === null ||
    !Array.isArray(widths) ||
    ![...widths].every(validManagementWidth) ||
    !object(boundaries) ||
    'centers' in boundaries ||
    (columnStarts !== undefined && !object(columnStarts))
  )
    throw Error('Invalid system management layout');

  // The old navigation split was immediately above the second (input-tools) heading.
  const movedBoundary = (id: unknown) => (id === 'input-tools' ? 'centers' : id);
  const sectionWidths: ManagementLayout['sectionWidths'] = {
    centers: sidebarWidth,
    'input-tools': sidebarWidth,
  };
  const starts: NonNullable<ManagementLayout['columnStarts']> = {};
  for (const [view, saved] of Object.entries(columnStarts ?? {})) {
    const ids = typeof saved === 'string' ? [saved] : saved;
    if (!isManagementView(view) || !Array.isArray(ids) || ids.includes('centers'))
      throw Error('Invalid system management columns');
    const mapped = ids.map(movedBoundary);
    const ordered = managementSplitSections(view, true).filter((id) => mapped.includes(id));
    if (mapped.length !== ordered.length) throw Error('Invalid system management columns');
    starts[view] = ordered;
    ordered.forEach((id, index) => {
      const width = widths[index];
      // Before reordering, input-tools owned the column on the right of this split.
      if (id === 'centers') sectionWidths['input-tools'] = width ?? managementDefaultWidth;
      else if (width !== undefined) sectionWidths[managementSectionKey(view, id)] = width;
    });
  }
  const layout = {
    ...rest,
    sectionWidths,
    ...(columnStarts !== undefined && { columnStarts: starts }),
    boundaries: Object.fromEntries(
      Object.entries(boundaries).map(([id, fraction]) => [movedBoundary(id), fraction]),
    ),
  };
  return readToolbarBoundaries(layout);
}
function readSpaceView(value: unknown): unknown {
  if (!object(value) || value.schemaVersion !== 3) return value;
  // Retired controls must not invalidate the other saved layout values.
  const { rightPaneMinimized: _minimized, ...current } = value;
  if (current.view === 'list') current.view = 'details';
  const workViews = current.workViews;
  if (object(workViews) && object(workViews.layouts)) {
    const layouts = Object.fromEntries(
      Object.entries(workViews.layouts).map(([id, layout]) => {
        if (!object(layout)) return [id, layout];
        const next = { ...layout };
        if (object(layout.right)) {
          const { rightPaneMinimized: _minimized, ...right } = layout.right;
          next.right = right;
        }
        if (Array.isArray(layout.inherited) && layout.inherited.includes('rightPaneMinimized')) {
          const inherited = layout.inherited.filter((item) => item !== 'rightPaneMinimized');
          if (inherited.length) next.inherited = inherited;
          else delete next.inherited;
        }
        return [id, next];
      }),
    );
    current.workViews = { ...workViews, layouts };
  }
  return current;
}

export function parseDeviceUiState(value: unknown): DeviceUiState {
  if (
    !object(value) ||
    Object.keys(value).some(
      (key) =>
        ![
          'applets',
          'ribbon',
          'gallery',
          'imageGallery',
          'soundGallery',
          'textGallery',
          'spaceView',
          'spaceManagement',
          'logs',
          'commandCenter',
          'gestureAssignments',
          'notificationCenter',
          'jobCenter',
          'systemManagement',
          'windows',
        ].includes(key),
    )
  )
    throw Error('Invalid device UI state');
  if (value.applets !== undefined) {
    if (!object(value.applets)) throw Error('Invalid Applet UI state');
    for (const [owner, entries] of Object.entries(value.applets)) {
      if (!validUiStateKey(owner) || !object(entries)) throw Error('Invalid Applet UI state owner');
      for (const [key, entry] of Object.entries(entries)) {
        if (!validUiStateKey(key)) throw Error('Invalid Applet UI state key');
        assertUiStateValue(entry);
      }
    }
  }
  if (value.ribbon !== undefined) {
    const r = value.ribbon;
    if (
      !object(r) ||
      r.schemaVersion !== 1 ||
      !object(r.expanded) ||
      Object.keys(r).some((key) => !['schemaVersion', 'expanded', 'displayMode'].includes(key)) ||
      (r.displayMode !== undefined &&
        (typeof r.displayMode !== 'string' || !['compact', 'expanded'].includes(r.displayMode))) ||
      Object.entries(r.expanded).some(
        ([key, open]) => !validGroupId(key) || typeof open !== 'boolean',
      )
    )
      throw Error('Invalid ribbon UI state');
  }
  const retiredSpaceView =
    object(value.spaceView) && [1, 2].includes(value.spaceView.schemaVersion as number);
  const spaceView = readSpaceView(value.spaceView);
  if (spaceView !== undefined && !retiredSpaceView && !validSpaceViewState(spaceView))
    throw Error('Invalid space UI state');
  if (value.spaceManagement !== undefined && !validSpaceManagementLayout(value.spaceManagement))
    throw Error('Invalid space management layout');
  if (value.commandCenter !== undefined && !validCommandCenterLayout(value.commandCenter))
    throw Error('Invalid command center UI state');
  if (
    value.gestureAssignments !== undefined &&
    !validGestureAssignmentLayout(value.gestureAssignments)
  )
    throw Error('Invalid gesture assignment UI state');
  if (
    value.notificationCenter !== undefined &&
    !validNotificationCenterLayout(value.notificationCenter)
  )
    throw Error('Invalid notification center UI state');
  if (value.jobCenter !== undefined && !validJobCenterLayout(value.jobCenter))
    throw Error('Invalid job center UI state');
  if (value.windows !== undefined) {
    if (!object(value.windows)) throw Error('Invalid window UI state');
    for (const [key, state] of Object.entries(value.windows)) {
      if (!key || ['__proto__', 'constructor', 'prototype'].includes(key))
        throw Error('Invalid window state key');
      parseWindowState(state);
    }
  }
  // The retired image key is discarded without importing its display preferences.
  const {
    gallery: _obsoleteGallery,
    imageGallery: _images,
    soundGallery: _sounds,
    textGallery: _texts,
    ...current
  } = value;
  if (value.logs !== undefined) current.logs = readLogLayout(value.logs);
  if (value.systemManagement !== undefined)
    current.systemManagement = readManagementLayout(value.systemManagement);
  if (spaceView !== undefined) current.spaceView = spaceView;
  // Retired per-folder Space preferences are not imported into the new global view.
  if (retiredSpaceView) delete current.spaceView;
  return structuredClone(current) as DeviceUiState;
}
