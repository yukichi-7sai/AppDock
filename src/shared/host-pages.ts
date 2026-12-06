import type { LogFileEntry, LogFileInfo, LogLayout, LogSourceGroup } from './log-view';

export type HostPageDelta = import('./space-page-update').SpacePageDelta;
export type HostPageUpdate = HostPageModel | HostPageDelta;

export type LogScope = { type: 'all' } | { type: 'applet'; id: string };
export interface LogScrollAnchor {
  index: number;
  offset: number;
  delta: number;
}
export interface LogStorageState {
  mode: 'shared' | 'local' | 'failed';
  directory: string;
  fileName: string;
  cleanupFailed?: boolean;
  auditWriteFailures?: number;
}
export interface LogFilters {
  actor?: string;
  operation?: string;
  target?: string;
  status?: string;
  traceId?: string;
  source: string;
  level: 'all' | 'standard' | 'debug' | 'info' | 'warn' | 'error';
  category: 'all' | 'normal' | 'audit';
  text: string;
  sourceGroup?: 'all' | 'appdock' | 'applets' | 'internal' | 'other';
}
/** Requests belong to a mounted host slot, not to the presentation provider. */
export interface LogPageRequest {
  id: string;
  route: string;
  kind: 'logs';
  scope: LogScope;
  source: string;
}
export type HostPageRequest =
  | import('./command-set-catalog').CatalogPageRequest
  | import('./core-plugin-management').CorePluginManagementRequest
  | import('./job-center').JobCenterRequest
  | import('./space-page').SpacePageRequest
  | LogPageRequest
  | import('./notification-center').NotificationCenterRequest;
export interface LogPageModel {
  schemaVersion: 1;
  id: string;
  contextId: 'primary';
  kind: 'logs';
  revision: number;
  dark: boolean;
  content: {
    management?: import('./system-management').ManagementPresentation;
    scope: LogScope;
    filters: LogFilters;
    sources: { id: string; title: string; group: LogSourceGroup }[];
    fileEntryCount?: number;
    sourceCounts?: [source: string, count: number][];
    files: LogFileInfo[];
    fileId: string;
    pendingFileId?: string;
    entries: LogFileEntry[];
    layout: LogLayout;
    active: boolean;
    loading: boolean;
    loadingMore: boolean;
    older: boolean;
    view: number;
    invalidLines: number;
    error: string;
    scrollTop: number;
    scrollAnchor?: LogScrollAnchor;
    storage?: LogStorageState;
    detail?: { fileId: string; entry: LogFileEntry };
    /** Selection identity while the last complete detail is still displayed. */
    detailPreview?: { fileId: string; entry: LogFileEntry };
    detailTarget?: { fileId: string; offset: number };
    detailFromRelated?: boolean;
    detailLoading?: boolean;
    related?: {
      entries: { fileId: string; entry: LogFileEntry }[];
      loading: boolean;
      cancelled?: boolean;
      cursor?: number;
      error?: string;
    };
  };
}
export type HostPageModel =
  | import('./command-set-catalog').CatalogPageModel
  | import('./core-plugin-management').CorePluginManagementModel
  | import('./job-center').JobCenterModel
  | import('./space-page').SpacePageModel
  | LogPageModel
  | import('./notification-center').NotificationCenterModel;
export type LogFileCommand =
  'open' | 'show-in-folder' | 'copy-path' | 'open-directory' | 'copy-directory-path';
export type HostPageAction =
  | import('./system-management').ManagementAction
  | import('./core-plugin-management').CorePluginManagementAction
  | import('./command-set-catalog').CatalogPageAction
  | import('./job-center').JobCenterAction
  | import('./space-page').SpacePageAction
  | import('./notification-center').NotificationCenterAction
  | { id: string; type: 'filters'; filters: LogFilters }
  | { id: string; type: 'log-file'; fileId: string }
  | { id: string; type: 'log-file-command'; fileId: string; command: LogFileCommand }
  | { id: string; type: 'log-more'; view: number; before: number }
  | { id: string; type: 'log-refresh' }
  | { id: string; type: 'log-layout'; layout: LogLayout }
  | { id: string; type: 'log-scroll'; view: number; top: number; anchor?: LogScrollAnchor }
  | {
      id: string;
      type: 'log-detail';
      fileId: string;
      offset: number;
      eventId?: string;
      fromRelated?: boolean;
    }
  | {
      id: string;
      type: 'log-copy';
      view: number;
      fileId: string;
      offset: number;
      eventId?: string;
      includeDetails: boolean;
      fromDetail?: boolean;
    }
  | { id: string; type: 'log-detail-close' }
  | { id: string; type: 'log-related'; next?: boolean }
  | { id: string; type: 'log-related-cancel' }
  | { id: string; type: 'open-directory' };
/** Private bridge for the trusted host renderer; never exposed to Shells or Applets. */
export interface HostPageApi {
  open(request: HostPageRequest): Promise<HostPageModel | null>;
  get(id?: string): Promise<HostPageModel | null>;
  act(action: HostPageAction): Promise<unknown>;
  close(id: string): Promise<void>;
  onChanged(callback: (model: HostPageUpdate) => void): () => void;
}
