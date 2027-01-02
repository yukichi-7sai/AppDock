import fs from 'node:fs';
import path from 'node:path';
import { hostText } from '../../../shared/i18n';
import type {
  LogScrollAnchor,
  HostPageRequest,
  HostPageAction,
  LogFilters,
  LogFileCommand,
  LogPageModel,
  LogPageRequest,
} from '../../../shared/host-pages';
import {
  defaultLogLayout,
  validLogLayout,
  logSourceGroup,
  knownLogSources,
  logEntryCopyText,
  sameLogCountFilters,
  type LogLayout,
  type LogFileEntry,
  type LogFileInfo,
} from '../../../shared/log-view';
import type { HostPageController } from '../workspace/host-page-controller';
import type { StateStorage } from '../storage/state-storage';
import type { HostLog } from './log';
import { LogFiles, logPageSize, matchesLog } from './log-files';

export function parseLogPageRequest(value: LogPageRequest): LogPageRequest {
  if (
    !value ||
    typeof value.id !== 'string' ||
    !value.id ||
    value.id.length > 100 ||
    value.kind !== 'logs' ||
    !['extensions', 'system-management'].includes(value.route) ||
    typeof value.source !== 'string' ||
    value.source.length > 200 ||
    !value.scope ||
    !['all', 'applet'].includes(value.scope.type) ||
    (value.scope.type === 'applet' &&
      (typeof value.scope.id !== 'string' || !value.scope.id || value.scope.id.length > 200)) ||
    (value.scope.type === 'all' ? value.route === 'extensions' : value.route !== 'extensions') ||
    (value.route === 'system-management' && value.source !== '')
  )
    throw Error('Invalid log page request');
  return structuredClone(value);
}

/** Only navigation survives a hidden/closed page; never log payloads. */
export class LogPagePosition {
  fileId = '';
  filters: LogFilters = {
    source: '',
    sourceGroup: 'all',
    level: 'standard',
    category: 'normal',
    text: '',
  };
  /** First snapshot end, followed by the byte cursors of successfully loaded batches. */
  ends: (number | undefined)[] = [undefined];
  scrollTop = 0;
  scrollAnchor?: LogScrollAnchor;
  fileVersion?: { identity: string; size: number };
  selection?: { offset: number; eventId?: string; open: boolean };
}

export class LogPageState extends LogPagePosition {
  layout: LogLayout = structuredClone(defaultLogLayout);
  error = '';
  constructor(private storage?: StateStorage) {
    super();
    try {
      const value = storage?.read();
      if (value !== undefined) {
        if (!validLogLayout(value)) throw Error('Invalid log layout');
        this.layout = value;
      }
    } catch {
      this.error = hostText('logs.layoutError');
    }
  }
  save(layout: LogLayout) {
    if (!validLogLayout(layout)) throw Error('Invalid log layout');
    if (this.error) throw Error(this.error);
    this.storage?.write(layout);
    this.layout = structuredClone(layout);
  }
}

export class LogPageSession implements HostPageController {
  readonly kind = 'logs';
  readonly id: string;
  readonly route: string;
  private active = false;
  private disposed = false;
  private revision = 0;
  private dark: boolean;
  private generation = 0;
  private view = 0;
  private hydrated = false;
  private abort?: AbortController;
  private pendingFile?: LogFileInfo;
  private detailAbort?: AbortController;
  private relatedAbort?: AbortController;
  private copyAbort?: AbortController;
  private detail?: LogPageModel['content']['detail'];
  private detailPreview?: LogPageModel['content']['detail'];
  private detailTarget?: LogPageModel['content']['detailTarget'];
  private detailFromRelated = false;
  private pendingMainSelection?: { offset: number; eventId?: string };
  private relatedFollowsSelection = false;
  private related?: LogPageModel['content']['related'];
  private detailError = '';
  private queued = false;
  private again = false;
  private watchers: fs.FSWatcher[] = [];
  private unsubscribe?: () => void;
  private data: Pick<
    LogPageModel['content'],
    | 'files'
    | 'sources'
    | 'sourceCounts'
    | 'fileEntryCount'
    | 'entries'
    | 'loading'
    | 'loadingMore'
    | 'older'
    | 'invalidLines'
    | 'error'
  > = {
    files: [],
    sources: [],
    entries: [],
    loading: false,
    loadingMore: false,
    older: false,
    invalidLines: 0,
    error: '',
  };
  private pageEnd?: number;
  private readonly state: LogPagePosition;
  private readonly layoutState: LogPageState;
  private readonly files: LogFiles;
  constructor(
    private request: LogPageRequest,
    private options: {
      log: HostLog;
      device: string;
      state?: LogPageState;
      position?: LogPagePosition;
      management?(): import('../../../shared/system-management').ManagementPresentation;
      sources(): { id: string; title: string }[];
      dark(): boolean;
      openDirectory(directory: string): Promise<void>;
      fileCommand(file: string, command: LogFileCommand): void | Promise<void>;
      copyText(text: string): void;
      changed(): void;
    },
  ) {
    this.request = parseLogPageRequest(request);
    this.id = request.id;
    this.route = request.route;
    this.dark = options.dark();
    this.layoutState = options.state ?? new LogPageState();
    this.state = options.position ?? this.layoutState;
    this.files = new LogFiles(options.log.directories, options.device);
    if (request.scope.type === 'applet') {
      this.state.filters = {
        ...this.state.filters,
        source: request.scope.id,
        sourceGroup: 'all',
      };
      this.state.ends = [undefined];
      this.state.scrollTop = 0;
      this.state.scrollAnchor = undefined;
      this.state.selection = undefined;
    }
  }
  update(request: HostPageRequest) {
    if (request.kind !== 'logs') throw Error('Invalid log page request');
    const next = parseLogPageRequest(request);
    if (next.id !== this.id || next.route !== this.route) throw Error('Stale log page request');
    if (
      (next.source !== this.request.source && next.source !== this.state.filters.source) ||
      JSON.stringify(next.scope) !== JSON.stringify(this.request.scope)
    ) {
      this.state.filters = {
        ...this.state.filters,
        source: next.scope.type === 'applet' ? next.scope.id : next.source,
        sourceGroup: 'all',
      };
      this.reset();
    }
    this.request = next;
  }
  private changed() {
    this.revision++;
    this.options.changed();
  }
  visible(value: boolean) {
    if (this.active === value || this.disposed) return;
    this.active = value;
    if (value) {
      this.unsubscribe = this.options.log.subscribe(() => this.schedule());
      for (const directory of [
        path.dirname(this.options.log.directories.shared),
        this.options.log.directories.fallback,
      ]) {
        if (!directory) continue;
        try {
          const watcher = fs.watch(directory, { recursive: true }, (_event, name) => {
            if (!name || /\.log(?:\.\d+)?$/.test(String(name)) || !String(name).includes('.'))
              this.schedule();
          });
          watcher.on('error', () => {
            watcher.close();
          });
          this.watchers.push(watcher);
        } catch {
          /* Manual refresh also works on filesystems without change notifications. */
        }
      }
      this.schedule();
    } else {
      if (this.pendingFile) this.commitFile(this.pendingFile.id);
      else {
        this.copyAbort?.abort();
        this.clearDetail();
      }
      this.cancelRead();
      this.again = false;
      this.unsubscribe?.();
      this.unsubscribe = undefined;
      for (const watcher of this.watchers) watcher.close();
      this.watchers = [];
      this.files.release();
      this.hydrated = false;
      this.data = {
        files: [],
        sources: [],
        entries: [],
        loading: false,
        loadingMore: false,
        older: false,
        invalidLines: 0,
        error: '',
      };
      this.changed();
    }
  }
  private resetPosition() {
    this.copyAbort?.abort();
    this.clearDetail();
    this.state.fileVersion = undefined;
    this.state.selection = undefined;
    this.pageEnd = undefined;
    this.state.ends = [undefined];
    this.state.scrollTop = 0;
    this.state.scrollAnchor = undefined;
    this.hydrated = false;
    this.view++;
  }
  private commitFile(fileId: string) {
    this.resetPosition();
    this.state.fileId = fileId;
    this.pendingFile = undefined;
  }
  private cancelRead() {
    this.generation++;
    this.abort?.abort();
    this.abort = undefined;
  }
  private reset() {
    this.resetPosition();
    this.cancelRead();
    this.data.entries = [];
    this.data.older = false;
    this.data.loadingMore = false;
    this.data.error = '';
    this.schedule();
  }
  private schedule() {
    if (!this.active || this.disposed) return;
    if (this.abort) {
      this.again = true;
      return;
    }
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      if (this.active && !this.disposed) void this.load();
    });
  }
  private async load(before?: number) {
    const more = before !== undefined;
    const pendingFile = this.pendingFile;
    const abort = new AbortController();
    this.abort = abort;
    const generation = ++this.generation;
    const accepts = () =>
      !abort.signal.aborted && generation === this.generation && this.active && !this.disposed;
    this.data.loading = !more;
    this.data.loadingMore = more;
    this.changed();
    try {
      const files = await this.files.list(abort.signal);
      if (!accepts()) return;
      if (!pendingFile) this.data.files = files;
      if (!pendingFile && !this.state.fileId) {
        const storage = this.options.log.storage();
        this.state.fileId = this.files.currentId(storage.directory, storage.fileName);
      }
      const fileId = pendingFile?.id ?? this.state.fileId;
      if (!files.some((file) => file.id === fileId)) throw Error('LOG_FILE_MISSING');
      const applets = this.options.sources();
      const ids = new Set(applets.map((source) => source.id));
      const countFilters = this.request.scope.type === 'all' ? this.state.filters : undefined;
      const [inventory, page] = await Promise.all([
        this.files.sources(fileId, abort.signal, countFilters),
        this.files.page(
          fileId,
          this.state.filters,
          this.request.scope,
          ids,
          pendingFile ? undefined : more ? before : this.state.ends[0],
          abort.signal,
        ),
      ]);
      if (!accepts()) return;
      if (pendingFile) {
        // Publish the file and its first page together without an empty intermediate view.
        this.commitFile(fileId);
        this.data.files = files;
      }
      if (
        this.state.fileVersion &&
        (this.state.fileVersion.identity !== page.identity ||
          page.size < this.state.fileVersion.size)
      ) {
        this.data.sourceCounts = undefined;
        this.reset();
        return;
      }
      this.state.fileVersion = { identity: page.identity, size: page.size };
      const restoreSelection = !this.hydrated && this.state.selection;
      if (more) {
        // Freeze the head before extending history, including a tall viewport at scrollTop 0.
        this.state.ends[0] ??= this.pageEnd;
        this.state.ends.push(before);
        this.data.entries = [...this.data.entries, ...page.entries];
      } else {
        const previousEnd = this.pageEnd;
        const tailEnd = this.state.ends.at(-1) ?? previousEnd;
        let entries = page.entries;
        const readOlder = async (end: number | undefined) => {
          const older = await this.files.page(
            this.state.fileId,
            this.state.filters,
            this.request.scope,
            ids,
            end,
            abort.signal,
          );
          if (older.identity !== page.identity || older.size < page.end)
            throw Error('LOG_FILE_CHANGED');
          return older;
        };
        // Bridge new arrivals to the retained range, even after more than one page arrives.
        while (previousEnd !== undefined && page.more && entries.at(-1)!.offset >= previousEnd) {
          const older = await readOlder(entries.at(-1)!.offset);
          if (!accepts()) return;
          entries.push(...older.entries);
          page.more = older.more;
        }
        if (!this.hydrated) {
          // Reconstruct the loaded range after releasing all payloads while hidden.
          const ends =
            previousEnd !== undefined && page.end > previousEnd
              ? [previousEnd, ...this.state.ends.slice(1)]
              : this.state.ends.slice(1);
          for (const end of ends) {
            const older = await readOlder(end);
            if (!accepts()) return;
            const oldest = entries.at(-1)?.offset ?? Infinity;
            entries.push(...older.entries.filter((entry) => entry.offset < oldest));
            page.more = older.more;
          }
        } else {
          const retained = this.data.entries.filter(
            (entry) => entry.offset < (entries.at(-1)?.offset ?? Infinity),
          );
          if (retained.length) {
            entries = [...entries, ...retained];
            page.more = this.data.older;
          }
        }
        if (tailEnd !== undefined) {
          // Keep compact restore cursors and the original final page, including a partial tail.
          const tailStart = entries.findIndex((entry) => entry.offset < tailEnd);
          const ends = [this.state.ends[0]];
          for (
            let index = logPageSize;
            index < (tailStart > 0 ? tailStart : entries.length);
            index += logPageSize
          )
            ends.push(entries[index - 1].offset);
          if (tailStart > 0) ends.push(tailEnd);
          this.state.ends = ends;
        }
        this.pageEnd = page.end;
        this.data.entries = entries;
      }
      this.hydrated = true;
      const sources = new Map(applets.map((source) => [source.id, source.title]));
      for (const id of [...knownLogSources, ...inventory.sources, this.state.filters.source])
        if (id && !sources.has(id)) sources.set(id, id === 'host' ? 'AppDock' : id);
      this.data.sources = [...sources].map(([id, title]) => ({
        id,
        title,
        group: logSourceGroup(id, ids),
      }));
      this.data.sourceCounts = inventory.counts && [...inventory.counts];
      this.data.fileEntryCount = inventory.counts ? inventory.valid : undefined;
      this.data.older = page.more;
      this.data.invalidLines = inventory.invalid;
      this.data.error = this.files.listingFailed ? hostText('logs.listError') : '';
      if (restoreSelection) {
        const { offset, eventId, open } = restoreSelection;
        if (
          this.data.entries.some((row) => row.offset === offset && row.audit?.eventId === eventId)
        ) {
          const target = { fileId: this.state.fileId, offset };
          if (open) await this.act({ id: this.id, type: 'log-detail', ...target, eventId });
          else this.detailTarget = target;
        } else this.state.selection = undefined;
      }
    } catch (error) {
      if (!accepts()) return;
      const reason = (error as Error).message;
      if (pendingFile) {
        this.pendingFile = undefined;
        this.data.error = hostText('logs.fileSwitchError', {
          file: pendingFile.name,
          reason: hostText(reason === 'LOG_FILE_MISSING' ? 'logs.fileMissing' : 'logs.readError'),
        });
        return;
      }
      if (reason === 'LOG_FILE_CHANGED') {
        this.data.sourceCounts = undefined;
        this.reset();
        return;
      }
      if (!more) {
        this.data.sourceCounts = undefined;
        this.data.entries = [];
        this.hydrated = false;
        this.data.older = false;
      }
      this.data.error = hostText(
        reason === 'LOG_FILE_MISSING' ? 'logs.fileMissing' : 'logs.readError',
      );
    } finally {
      if (this.abort === abort) this.abort = undefined;
      if (accepts()) {
        this.data.loading = false;
        this.data.loadingMore = false;
        this.changed();
        this.continueMainSelection();
      }
      if (this.again) {
        this.again = false;
        this.schedule();
      }
    }
  }
  snapshot(): LogPageModel {
    const dark = this.options.dark();
    if (this.dark !== dark) {
      this.dark = dark;
      this.revision++;
    }
    return {
      schemaVersion: 1,
      id: this.id,
      contextId: 'primary',
      kind: 'logs',
      revision: this.revision,
      dark,
      content: {
        ...this.data,
        ...(this.options.management && { management: this.options.management() }),
        scope: this.request.scope,
        filters: { ...this.state.filters },
        fileId: this.state.fileId,
        pendingFileId: this.pendingFile?.id,
        layout: this.layoutState.layout,
        active: this.active,
        view: this.view,
        scrollTop: this.state.scrollTop,
        scrollAnchor: this.state.scrollAnchor,
        storage: this.options.log.storage(),
        detail: this.detail,
        detailPreview: this.detailPreview,
        detailTarget: this.detailTarget,
        detailFromRelated: this.detailFromRelated,
        detailLoading:
          !!this.detailAbort ||
          (this.active && !this.hydrated && !this.data.error && !!this.state.selection?.open),
        related: this.related,
        error: this.data.error || this.detailError || this.layoutState.error,
      },
    };
  }
  private clearDetail(preserveSelection = false) {
    this.detailAbort?.abort();
    this.detailAbort = undefined;
    this.relatedAbort?.abort();
    this.relatedAbort = undefined;
    this.detail = undefined;
    this.detailPreview = undefined;
    this.pendingMainSelection = undefined;
    this.detailFromRelated = false;
    if (!preserveSelection) this.detailTarget = undefined;
    this.related = undefined;
    this.detailError = '';
  }
  private setMainSelection(entry?: { offset: number; eventId?: string }) {
    this.detailTarget = entry && { fileId: this.state.fileId, offset: entry.offset };
    if (this.options.management) this.state.selection = entry && { ...entry, open: true };
  }
  private continueMainSelection() {
    const target = this.pendingMainSelection;
    if (!target || this.pendingFile || this.abort || this.queued) return;
    if (
      this.data.entries.some(
        (row) => row.offset === target.offset && row.audit?.eventId === target.eventId,
      )
    ) {
      this.pendingMainSelection = undefined;
      this.setMainSelection(target);
      this.changed();
      return;
    }
    const before = this.data.entries.at(-1)?.offset;
    if (!this.data.error && this.data.older && before !== undefined && before > target.offset)
      void this.load(before);
    else this.pendingMainSelection = undefined;
  }
  async act(action: HostPageAction) {
    if (!action || action.id !== this.id) throw Error('Stale page action');
    if (action.type === 'log-scroll') {
      if (!Number.isFinite(action.top) || action.top < 0) throw Error('Invalid scroll position');
      if (!this.active || this.pendingFile || action.view !== this.view) return;
      if (
        action.anchor &&
        (!Number.isSafeInteger(action.anchor.index) ||
          !Number.isFinite(action.anchor.delta) ||
          this.data.entries[action.anchor.index]?.offset !== action.anchor.offset)
      )
        return;
      this.state.scrollTop = action.top;
      this.state.scrollAnchor = action.anchor;
      if (action.top === 0 && this.state.ends[0] !== undefined && this.hydrated && this.active) {
        this.state.ends[0] = undefined;
        this.state.scrollAnchor = undefined;
        this.schedule();
        return;
      }
      if (action.top > 0 && this.active && this.state.ends[0] === undefined) {
        this.state.ends[0] = this.pageEnd;
        this.changed();
      }
      return;
    }
    if (!this.active) throw Error('Log page is hidden');
    if (
      this.pendingFile &&
      (action.type === 'log-copy' || action.type === 'log-detail' || action.type === 'log-related')
    )
      throw Error('Stale log selection');
    if (action.type === 'log-copy') {
      if (action.view !== this.view || typeof action.includeDetails !== 'boolean')
        throw Error('Stale log selection');
      const matches = (entry: LogFileEntry) =>
        entry.offset === action.offset && entry.audit?.eventId === action.eventId;
      const detail =
        this.detail?.fileId === action.fileId && matches(this.detail.entry)
          ? this.detail.entry
          : undefined;
      if (action.fromDetail && (this.detailAbort || !detail)) throw Error('Stale log selection');
      const visible =
        action.fileId === this.state.fileId ? this.data.entries.find(matches) : undefined;
      const entry = (action.includeDetails && detail) || visible;
      if (!entry) throw Error('Invalid log selection');
      this.copyAbort?.abort();
      if (action.includeDetails && entry.audit && !detail) {
        // The row summary omits audit payloads. Read the requested row even if the pane is still loading.
        const abort = new AbortController();
        this.copyAbort = abort;
        try {
          const full = await this.files.detail(
            action.fileId,
            action.offset,
            entry.audit.eventId,
            this.request.scope,
            abort.signal,
          );
          if (
            abort.signal.aborted ||
            !this.active ||
            this.view !== action.view ||
            !this.data.entries.some(matches)
          )
            throw Error('Stale log selection');
          this.options.copyText(logEntryCopyText(full, true));
        } finally {
          if (this.copyAbort === abort) this.copyAbort = undefined;
        }
      } else {
        this.options.copyText(logEntryCopyText(entry, action.includeDetails));
      }
      return;
    }
    if (action.type === 'log-detail-close') {
      if (this.state.selection) this.state.selection.open = false;
      this.clearDetail(true);
      this.changed();
      return;
    }
    if (action.type === 'log-related-cancel') {
      this.relatedAbort?.abort();
      this.relatedAbort = undefined;
      if (this.related?.loading)
        this.related = { ...this.related, loading: false, cancelled: true };
      this.changed();
      return;
    }
    if (action.type === 'log-detail') {
      const matches = (row: LogFileEntry) =>
        row.offset === action.offset && row.audit?.eventId === action.eventId;
      const mainRow = action.fileId === this.state.fileId && this.data.entries.find(matches);
      const selected = action.fromRelated
        ? this.related?.entries.find((row) => row.fileId === action.fileId && matches(row.entry))
            ?.entry
        : mainRow;
      if (!selected) throw Error('Invalid log selection');
      this.detailAbort?.abort();
      const previous = this.detailPreview ?? this.detail;
      if (!selected.audit || previous?.entry.audit?.traceId !== selected.audit.traceId) {
        this.relatedAbort?.abort();
        this.relatedAbort = undefined;
        this.related = undefined;
      } else if (!action.fromRelated && this.relatedAbort && !this.relatedFollowsSelection) {
        this.relatedAbort.abort();
        this.relatedAbort = undefined;
        this.related = this.related && { ...this.related, loading: false };
      }
      this.pendingMainSelection = undefined;
      this.detailFromRelated = action.fromRelated === true;
      const target = { offset: action.offset, eventId: action.eventId };
      this.setMainSelection(mainRow ? target : undefined);
      this.detailError = '';
      if (!selected.audit) {
        this.detail = { fileId: action.fileId, entry: structuredClone(selected) };
        this.detailAbort = undefined;
        this.detailPreview = undefined;
        this.changed();
        return;
      }
      this.detailPreview = { fileId: action.fileId, entry: selected };
      const abort = (this.detailAbort = new AbortController());
      this.changed();
      let entry: LogFileEntry;
      try {
        entry = await this.files.detail(
          action.fileId,
          action.offset,
          selected.audit.eventId,
          this.request.scope,
          abort.signal,
        );
      } catch {
        if (this.detailAbort !== abort) return;
        this.clearDetail();
        this.detailError = hostText('logs.readError');
        this.changed();
        return;
      }
      if (this.detailAbort !== abort || !this.active) return;
      // Publish the full record and its ready state together, before notifying either list.
      this.detail = { fileId: action.fileId, entry };
      this.detailAbort = undefined;
      this.detailPreview = undefined;
      if (action.fromRelated && !mainRow) {
        const sourceIds = new Set(this.options.sources().map((source) => source.id));
        if (matchesLog(entry, this.state.filters, this.request.scope, sourceIds)) {
          this.pendingMainSelection = target;
          this.continueMainSelection();
        }
      }
      if (
        entry.audit &&
        !action.fromRelated &&
        !this.relatedAbort &&
        !this.related?.entries.some((row) => matches(row.entry))
      )
        void this.readRelated(entry.audit.traceId, undefined, true);
      else this.changed();
      return;
    }
    if (action.type === 'log-related') {
      if (this.detailAbort || !this.detail?.entry.audit) throw Error('No audit selection');
      const cursor = action.next ? this.related?.cursor : undefined;
      if (action.next && cursor === undefined) throw Error('No more audit entries');
      return this.readRelated(
        this.detail.entry.audit.traceId,
        cursor,
        !action.next && !this.detailFromRelated,
      );
    }
    if (action.type === 'log-file-command') {
      if (
        !['open', 'show-in-folder', 'copy-path', 'open-directory', 'copy-directory-path'].includes(
          action.command,
        )
      )
        throw Error('Invalid log file command');
      const file = await this.files.filePath(action.fileId);
      if (!this.active || this.disposed) throw Error('Log page is hidden');
      return this.options.fileCommand(file, action.command);
    }
    if (action.type === 'open-directory')
      return this.options.openDirectory(
        this.state.fileId
          ? await this.files.directory(this.state.fileId)
          : this.options.log.storage().directory,
      );
    if (action.type === 'log-layout') {
      this.layoutState.save(action.layout);
      this.changed();
      return;
    }
    if (action.type === 'log-refresh') {
      this.schedule();
      return;
    }
    if (action.type === 'log-file') {
      const file = this.data.files.find((candidate) => candidate.id === action.fileId);
      if (!file) throw Error('Invalid log file');
      if ((this.pendingFile?.id ?? this.state.fileId) === file.id) return;
      this.pendingFile = file.id === this.state.fileId ? undefined : file;
      this.copyAbort?.abort();
      this.cancelRead();
      this.data.error = '';
      this.schedule();
      return;
    }
    if (action.type === 'log-more') {
      if (
        !Number.isSafeInteger(action.before) ||
        action.before < 0 ||
        !Number.isSafeInteger(action.view)
      )
        throw Error('Invalid log cursor');
      // Ignore duplicate requests and requests from an obsolete file/filter snapshot.
      if (
        action.view !== this.view ||
        this.pendingFile ||
        this.abort ||
        this.queued ||
        !this.data.older ||
        action.before !== this.data.entries.at(-1)?.offset
      )
        return;
      await this.load(action.before);
      return;
    }
    if (action.type !== 'filters') throw Error('Unknown log page action');
    const f = action.filters;
    if (
      !f ||
      typeof f.source !== 'string' ||
      f.source.length > 200 ||
      typeof f.text !== 'string' ||
      ['actor', 'operation', 'target', 'status', 'traceId'].some(
        (key) =>
          f[key as keyof LogFilters] !== undefined &&
          typeof f[key as keyof LogFilters] !== 'string',
      ) ||
      !['all', 'standard', 'debug', 'info', 'warn', 'error'].includes(f.level) ||
      !['all', 'normal', 'audit'].includes(f.category) ||
      (f.sourceGroup !== undefined &&
        !['all', 'appdock', 'applets', 'internal', 'other'].includes(f.sourceGroup))
    )
      throw Error('Invalid log filters');
    if (
      this.request.scope.type !== 'all' &&
      (f.source !== this.state.filters.source || (f.sourceGroup && f.sourceGroup !== 'all'))
    )
      throw Error('Log scope is fixed');
    const previous = this.state.filters;
    const sameCounts = sameLogCountFilters(previous, f);
    if (
      sameCounts &&
      previous.source === f.source &&
      (previous.sourceGroup ?? 'all') === (f.sourceGroup ?? 'all')
    )
      return;
    if (!sameCounts) this.data.sourceCounts = undefined;
    this.state.filters = { ...f };
    this.reset();
  }
  private async readRelated(traceId: string, cursor?: number, followSelection = false) {
    const fileId = this.state.fileId;
    this.relatedAbort?.abort();
    const abort = (this.relatedAbort = new AbortController());
    this.relatedFollowsSelection = followSelection;
    const page = (cursor !== undefined && this.related) || { entries: [] };
    this.related = { ...page, loading: true, cancelled: false, error: undefined };
    this.changed();
    try {
      let before = cursor;
      for (;;) {
        const found = await this.files.related(
          fileId,
          traceId,
          this.request.scope,
          abort.signal,
          before,
        );
        if (abort.signal.aborted) return;
        const target = followSelection ? this.detailTarget?.offset : undefined;
        // A same-trace selection can move while the file read is in progress.
        if (target !== undefined && before !== undefined && target >= before) before = undefined;
        else if (target !== undefined && found.cursor !== undefined && found.cursor > target)
          before = found.cursor;
        else {
          this.related = { ...found, loading: false };
          break;
        }
      }
    } catch {
      if (!abort.signal.aborted)
        this.related = {
          ...page,
          loading: false,
          cancelled: false,
          error: hostText('logs.readError'),
        };
    } finally {
      if (this.relatedAbort === abort) {
        this.relatedAbort = undefined;
        this.changed();
      }
    }
  }
  dispose() {
    this.visible(false);
    this.disposed = true;
  }
}
