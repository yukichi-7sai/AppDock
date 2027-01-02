import { hostText } from '../../../shared/i18n';
import { createHash } from 'node:crypto';
import type { HostPageAction } from '../../../shared/host-pages';
import type {
  NotificationCenterFilters,
  NotificationCenterItem,
  NotificationCenterRequest,
  NotificationCenterModel,
} from '../../../shared/notification-center';
import { notificationCatalog, notificationTypeKey } from '../../../shared/notification-types';
import type { ExtensionSnapshot } from '../../../shared/contracts';
import type { HostPageController } from '../workspace/host-page-controller';
import type { NotificationService } from './notification-service';
import type { NotificationCenterState } from './notification-center-state';
const exact = (v: unknown, keys: string[]): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every((k) => keys.includes(k));
const defaults = (): NotificationCenterFilters => ({
  tab: 'active',
  level: 'all',
  source: '',
  status: 'all',
  text: '',
});
// Host modules share one user-facing source; keep the original source on each notification.
const sourceFilterId = (item: NotificationCenterItem) =>
  item.ownerKind === 'host' || (!item.ownerKind && item.source.startsWith('host.'))
    ? 'host'
    : item.source;
export type NotificationCenterPosition = { filters?: NotificationCenterFilters; offset?: number };

export class NotificationCenterController implements HostPageController {
  readonly kind = 'notifications';
  readonly route: NotificationCenterRequest['route'];
  readonly id: string;
  private filters = defaults();
  private offset = 0;
  private targetId?: string;
  private revision = 0;
  private signature = '';
  private rowsKey = '';
  private cachedRows: NotificationCenterItem[] = [];
  private cachedQuery?: {
    key: string;
    rows: NotificationCenterItem[];
    eligible: NotificationCenterItem[];
    token: string;
  };
  private unsubscribe: () => void;
  constructor(
    request: NotificationCenterRequest,
    private options: {
      service: NotificationService;
      state: NotificationCenterState;
      management(): import('../../../shared/system-management').ManagementCenterPresentation;
      session?: NotificationCenterPosition;
      targetId?: string;
      applets(): ExtensionSnapshot[];
      dark(): boolean;
      changed(): void;
    },
  ) {
    if (
      !exact(request, ['id', 'kind', 'route']) ||
      request.kind !== this.kind ||
      request.route !== 'system-management' ||
      typeof request.id !== 'string' ||
      !request.id ||
      request.id.length > 100
    )
      throw Error('Invalid notification center request');
    this.id = request.id;
    this.route = request.route;
    this.filters = { ...(options.session?.filters ?? defaults()) };
    this.offset = options.session?.offset ?? 0;
    if (options.targetId && !options.session?.filters) {
      const item = this.rows().find((row) => row.id === options.targetId);
      if (item) {
        this.targetId = item.id;
        this.filters = { ...defaults(), tab: item.status === 'active' ? 'active' : 'history' };
        const size = item.status === 'active' ? 200 : 50;
        this.offset =
          Math.floor(this.query().eligible.findIndex((row) => row.id === item.id) / size) * size;
      }
    }
    this.unsubscribe = options.service.subscribe(options.changed);
  }
  dispose() {
    this.unsubscribe();
  }
  private rows(): NotificationCenterItem[] {
    const applets = this.options.applets();
    const types = notificationCatalog(applets);
    const unknown = hostText('services.notificationCenter.unknownType');
    const key = JSON.stringify([
      this.options.service.centerRevision,
      applets.map((a) => [a.id, a.displayName]),
      types.map((t) => [t.ownerKind, t.ownerId, t.typeId, t.ownerTitle, t.title]),
      unknown,
    ]);
    if (key === this.rowsKey) return this.cachedRows;
    const owners = new Map(applets.map((a) => [a.id, a.displayName]));
    const byType = new Map(types.map((t) => [notificationTypeKey(t), t]));
    this.rowsKey = key;
    this.cachedRows = this.options.service
      .centerEntries()
      .map((item) => {
        const type =
          item.ownerKind && item.ownerId && item.typeId
            ? byType.get(
                notificationTypeKey({
                  ownerKind: item.ownerKind,
                  ownerId: item.ownerId,
                  typeId: item.typeId,
                }),
              )
            : undefined;
        return {
          ...item,
          ownerTitle:
            type?.ownerTitle ??
            owners.get(item.ownerId ?? '') ??
            (item.source.startsWith('host.') ? 'AppDock' : (item.ownerId ?? item.source)),
          typeTitle: type?.title ?? item.typeId ?? unknown,
        };
      })
      .sort(
        (a, b) =>
          (b.endedAt ?? b.createdAt) - (a.endedAt ?? a.createdAt) ||
          b.createdAt - a.createdAt ||
          a.id.localeCompare(b.id),
      );
    return this.cachedRows;
  }
  private query(rows = this.rows()) {
    const f = this.filters;
    const key = JSON.stringify(f);
    if (this.cachedQuery?.rows === rows && this.cachedQuery.key === key) return this.cachedQuery;
    const text = f.text.toLowerCase();
    const eligible = rows.filter(
      (i) =>
        (f.tab === 'active' ? i.status === 'active' : i.status !== 'active') &&
        (f.level === 'all' || i.level === f.level) &&
        (!f.source || sourceFilterId(i) === f.source || i.source === f.source) &&
        (f.tab === 'active' || f.status === 'all' || i.status === f.status) &&
        (i.title + ' ' + i.body + ' ' + i.ownerTitle + ' ' + i.typeTitle)
          .toLowerCase()
          .includes(text),
    );
    const token = createHash('sha256')
      .update(JSON.stringify([f, eligible.map((i) => [i.id, i.revision, i.status])]))
      .digest('hex');
    return (this.cachedQuery = { key, rows, eligible, token });
  }
  snapshot(): NotificationCenterModel {
    const { rows, eligible, token } = this.query();
    const pageSize = this.filters.tab === 'active' ? 200 : 50;
    this.offset = Math.min(
      this.offset,
      Math.max(0, Math.floor((eligible.length - 1) / pageSize) * pageSize),
    );
    if (this.options.session) {
      this.options.session.filters = this.filters;
      this.options.session.offset = this.offset;
    }
    const content = {
      ...this.options.state.snapshot(),
      management: this.options.management(),
      ...(this.targetId && { targetId: this.targetId }),
      filters: { ...this.filters },
      items: eligible.slice(this.offset, this.offset + pageSize),
      sources: [
        ...new Map(
          rows.map((i) => {
            const id = sourceFilterId(i);
            return [id, { id, title: id === 'host' ? 'AppDock' : i.ownerTitle }];
          }),
        ).values(),
      ],
      total: eligible.length,
      activeCount: rows.filter((i) => i.status === 'active').length,
      historyCount: rows.filter((i) => i.status !== 'active').length,
      offset: this.offset,
      pageSize,
      nextCursor:
        this.offset + pageSize < eligible.length ? token + ':' + (this.offset + pageSize) : null,
    };
    const dark = this.options.dark(),
      signature = JSON.stringify([dark, content]);
    if (signature !== this.signature) {
      this.signature = signature;
      this.revision++;
    }
    return {
      schemaVersion: 1,
      id: this.id,
      contextId: 'primary',
      kind: this.kind,
      revision: this.revision,
      dark,
      content,
    };
  }
  async act(request: HostPageAction) {
    const rawRequest: unknown = request;
    if (
      !exact(rawRequest, ['id', 'type', 'action']) ||
      rawRequest.id !== this.id ||
      rawRequest.type !== 'notifications'
    )
      throw Error('Stale notification center action');
    const a = rawRequest.action;
    if (!a || typeof a !== 'object' || Array.isArray(a))
      throw Error('Invalid notification operation');
    const action = a as Record<string, unknown>;
    if (action.type === 'layout') {
      if (!exact(action, ['type', 'layout'])) throw Error('Invalid notification layout operation');
      this.options.state.save(action.layout);
      this.options.changed();
      return;
    }
    if (action.type === 'filters') {
      const f = action.filters;
      if (
        !exact(action, ['type', 'filters']) ||
        !exact(f, ['tab', 'level', 'source', 'status', 'text']) ||
        (f.tab !== 'active' && f.tab !== 'history') ||
        (f.level !== 'all' && f.level !== 'info' && f.level !== 'warning' && f.level !== 'error') ||
        typeof f.source !== 'string' ||
        f.source.length > 200 ||
        typeof f.text !== 'string' ||
        f.text.length > 1000 ||
        (f.status !== 'all' &&
          f.status !== 'resolved' &&
          f.status !== 'dismissed' &&
          f.status !== 'acknowledged' &&
          f.status !== 'expired' &&
          f.status !== 'withdrawn')
      )
        throw Error(hostText('services.notificationCenter.invalidFilter'));
      this.filters = {
        tab: f.tab,
        level: f.level,
        source: f.source,
        status: f.status,
        text: f.text,
      };
      this.offset = 0;
      this.options.changed();
      return;
    }
    if (action.type === 'refresh') {
      if (!exact(action, ['type'])) throw Error('Invalid refresh');
      this.offset = 0;
      this.options.changed();
      return;
    }
    const query = this.query();
    if (action.type === 'page') {
      if (!exact(action, ['type', 'cursor']) || typeof action.cursor !== 'string')
        throw Error('Invalid cursor');
      const parts = action.cursor.split(':'),
        offset = Number(parts[1]);
      if (
        parts.length !== 2 ||
        parts[0] !== query.token ||
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        offset >= query.eligible.length ||
        offset % 50 !== 0 ||
        this.filters.tab !== 'history'
      )
        throw Error(hostText('services.notificationCenter.changed'));
      this.offset = offset;
      this.options.changed();
      return;
    }
    if (action.type === 'act') {
      const req =
        action.request && typeof action.request === 'object' && !Array.isArray(action.request)
          ? (action.request as Record<string, unknown>)
          : undefined;
      if (
        !exact(action, ['type', 'request']) ||
        this.filters.tab !== 'active' ||
        !query.eligible.some((i) => i.id === req?.notificationId)
      )
        throw Error(hostText('services.notificationCenter.activeOnly'));
      return this.options.service.invoke(
        action.request as Parameters<NotificationService['invoke']>[0],
      );
    }
    throw Error('Unknown center action');
  }
}
