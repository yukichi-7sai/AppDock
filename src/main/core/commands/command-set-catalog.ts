import { randomUUID } from 'node:crypto';
import { hostText } from '../../../shared/i18n';
import { parseCommandSet } from '../../../shared/command-sets';
import {
  loadedCommands,
  previewCommands,
  type CatalogConfirmation,
  type CatalogOperation,
  type CatalogPageAction,
  type CatalogPageModel,
  type CatalogPageRequest,
  type CatalogSetRow,
  type PublishedCatalog,
} from '../../../shared/command-set-catalog';
import type { HostPageAction } from '../../../shared/host-pages';
import type { CommandSetService } from './command-sets';
import {
  CommandSetInstallStore,
  optionalBytes,
  setHash,
  validDate,
  validDigest,
  validSetId,
} from './command-set-install-store';
import { httpFetch } from '../runtime/http-client';
import { atomicWrite } from '../settings/settings';

const repository = 'https://raw.githubusercontent.com/yukichi-7sai/AppDock.CommandSets.at365/';
type CatalogError = 'invalid' | 'stale' | 'occupied' | 'fetchFailed';
const fail = (key: CatalogError): never => {
  throw Error(hostText(`setCatalog.${key}`));
};
function parseCatalog(text: string): PublishedCatalog {
  const catalog = JSON.parse(text) as PublishedCatalog;
  const ids = new Set<string>();
  if (
    catalog?.schemaVersion !== 1 ||
    typeof catalog.revision !== 'string' ||
    !/^[0-9a-f]{40}$/.test(catalog.revision) ||
    !Array.isArray(catalog.sets)
  )
    fail('invalid');
  for (const set of catalog.sets) {
    if (
      !set ||
      !validSetId(set.id) ||
      ids.has(set.id) ||
      typeof set.title !== 'string' ||
      !set.title.trim() ||
      (set.description !== undefined && typeof set.description !== 'string') ||
      !validDate(set.updatedAt) ||
      !validDigest(set.sha256) ||
      typeof set.path !== 'string' ||
      !/^sets\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.json$/.test(set.path) ||
      !Array.isArray(set.commands) ||
      !set.commands.length ||
      set.commands.some(
        (c) =>
          !c ||
          typeof c.title !== 'string' ||
          typeof c.keys !== 'string' ||
          (c.category !== undefined && typeof c.category !== 'string'),
      )
    )
      fail('invalid');
    ids.add(set.id);
  }
  return catalog;
}
interface CatalogOptions {
  runtime: CommandSetService;
  directory: string;
  cache: string;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  assignments(): readonly string[];
  settingsRevision(): string | number;
  openCenter(id: string, commandId?: string): Promise<void> | void;
  openDirectory(directory: string): Promise<void>;
}

type Plan = CatalogConfirmation & {
  setId: string;
  token: string;
  expected: string | null;
  confirm: boolean;
};

export class CommandSetCatalog {
  private readonly store: CommandSetInstallStore;
  private published?: PublishedCatalog;
  private revision = 0;
  private refreshing?: Promise<void>;
  constructor(private readonly options: CatalogOptions) {
    this.store = new CommandSetInstallStore(options.directory);
  }
  private scan() {
    this.store.load();
    this.options.runtime.reload();
    this.revision++;
  }
  openDirectory() {
    return this.options.openDirectory(this.store.ensureDirectory());
  }
  open(request: CatalogPageRequest, management: () => CatalogPageModel['management']) {
    if (request.kind !== 'command-sets' || request.route !== 'system-management') fail('stale');
    this.scan();
    const cached = optionalBytes(this.options.cache);
    if (cached) {
      try {
        this.published = parseCatalog(cached.toString('utf8'));
      } catch {
        this.published = undefined;
      }
    }
    return new CommandSetCatalogPage(request.id, request.route, this, management);
  }
  get stateKey() {
    return [this.revision, this.options.runtime.stateKey, this.options.settingsRevision()].join(
      ':',
    );
  }
  get hasCatalog() {
    return !!this.published;
  }

  private async download(suffix: string) {
    try {
      const response = await httpFetch('command-sets', this.options.fetch, repository + suffix, {
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
      });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
    } catch {
      /* httpFetch records transport failures in host diagnostics. */
    }
    return fail('fetchFailed');
  }
  refresh() {
    if (!this.refreshing)
      this.refreshing = this.loadPublished().finally(() => {
        this.refreshing = undefined;
      });
    return this.refreshing;
  }
  private async loadPublished() {
    this.scan();
    const bytes = await this.download('catalog/catalog.json');
    let catalog: PublishedCatalog;
    try {
      catalog = parseCatalog(bytes.toString('utf8'));
    } catch {
      return fail('invalid');
    }
    atomicWrite(this.options.cache, bytes);
    this.published = catalog;
    this.revision++;
  }

  rows(): CatalogSetRow[] {
    const sources = this.options.runtime.sources();
    const local = new Map<string, (typeof sources)[number][]>();
    for (const source of sources) {
      const id = source.definition.id;
      const group = local.get(id);
      if (group) group.push(source);
      else local.set(id, [source]);
    }
    const published = new Map(this.published?.sets.map((s) => [s.id, s]));
    const installed = new Map(this.store.installed.map((r) => [r.id, r]));
    const owners = new Map(this.store.installed.map((r) => [r.file.toLowerCase(), r.id]));
    const definitions = new Map(sources.map((s) => [s.file.toLowerCase(), s.definition.id]));
    const counts = new Map<string, number>();
    for (const command of this.options.assignments()) {
      const parts = command.split('.');
      if (parts[0] === 'commandset') counts.set(parts[1], (counts.get(parts[1]) ?? 0) + 1);
    }
    const ids = new Set([...published.keys(), ...installed.keys(), ...local.keys()]);
    return Array.from(ids, (id) => {
      const remote = published.get(id);
      const record = installed.get(id);
      const copies = local.get(id) ?? [];
      const source = copies.at(0);
      const file = record?.file ?? source?.file;
      const pathKey = (file ?? `catalog-${id}.json`).toLowerCase();
      let conflict =
        copies.length > 1 ||
        !!(record && source && source.file.toLowerCase() !== pathKey) ||
        (definitions.has(pathKey) && definitions.get(pathKey) !== id) ||
        (owners.has(pathKey) && owners.get(pathKey) !== id);
      let hash = source?.hash;
      if (record && !source) {
        try {
          hash = this.fileHash(record.file);
        } catch {
          conflict = true;
        }
      }
      const loaded = !!source && !conflict;
      const assignments = counts.get(id) ?? 0;
      const status: CatalogSetRow['status'] = conflict
        ? 'conflict'
        : record
          ? !loaded || (this.published && !remote)
            ? 'unavailable'
            : remote && remote.sha256 !== record.remoteHash
              ? 'update'
              : 'current'
          : loaded
            ? 'local'
            : 'available';
      return {
        id,
        file,
        status,
        loaded,
        managed: !!record,
        assignments,
        modified: !!(record && hash && hash !== record.localHash),
        title: remote?.title ?? source?.definition.title ?? record?.title ?? id,
        description: remote?.description ?? source?.definition.description,
        commands:
          loaded && source
            ? loadedCommands(source.definition)
            : (remote?.commands ?? (source ? previewCommands(source.definition) : [])),
        publishedDate: remote?.updatedAt,
        installedDate: record?.date,
        token: setHash(
          JSON.stringify([
            copies.map((s) => [s.file, s.hash]),
            hash,
            record,
            remote?.sha256,
            remote?.updatedAt,
            assignments,
            conflict,
          ]),
        ),
      };
    }).sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  }
  private fileHash(file: string) {
    const bytes = this.store.read(file);
    return bytes && setHash(bytes);
  }
  private match(id: string, token: string) {
    const row = this.rows().find((r) => r.id === id);
    if (!row || row.token !== token || row.status === 'conflict') return fail('stale');
    return row;
  }
  openCenter(id: string, commandId?: string) {
    const row = this.rows().find((entry) => entry.id === id && entry.loaded);
    if (!row) return fail('stale');
    if (
      commandId !== undefined &&
      (typeof commandId !== 'string' ||
        !row.commands.some((command) => command.commandId === commandId))
    )
      return fail('stale');
    return this.options.openCenter(id, commandId);
  }
  prepare(id: string, token: string, operation: CatalogOperation): Plan {
    this.scan();
    const row = this.match(id, token);
    const remote = this.published?.sets.find((s) => s.id === id);
    if (operation !== 'install' && operation !== 'remove') return fail('stale');
    if (operation === 'remove' ? !row.managed : !remote) return fail('stale');
    const file = row.file ?? 'catalog-' + id + '.json';
    const expected = this.fileHash(file) ?? null;
    if (!row.file && expected !== null) return fail('occupied');
    const source = this.options.runtime
      .sources()
      .find((s) => s.file.toLowerCase() === file.toLowerCase());
    const differs = row.managed
      ? row.modified
      : !!expected && source?.normalizedHash !== remote?.sha256 && expected !== remote?.sha256;
    return {
      nonce: randomUUID(),
      setId: id,
      token,
      file,
      expected,
      title: row.title,
      operation,
      assignments: row.assignments,
      modified: differs,
      confirm: operation === 'remove' || differs,
    };
  }
  async apply(plan: Plan) {
    this.scan();
    this.match(plan.setId, plan.token);
    const remote = this.published?.sets.find((s) => s.id === plan.setId);
    let bytes: Buffer | undefined;
    if (plan.operation === 'install') {
      if (!remote || !this.published) return fail('stale');
      bytes = await this.download(this.published.revision + '/' + remote.path);
      if (setHash(bytes) !== remote.sha256) return fail('invalid');
      try {
        if (parseCommandSet(JSON.parse(bytes.toString('utf8'))).id !== plan.setId)
          return fail('invalid');
      } catch {
        return fail('invalid');
      }
    }
    // Network I/O can overlap a refresh, another import, or an edit in the user's editor.
    this.scan();
    this.match(plan.setId, plan.token);
    const previous = this.store.read(plan.file);
    if ((previous ? setHash(previous) : null) !== plan.expected) return fail('stale');
    if (
      bytes &&
      previous &&
      !this.store.installed.some((r) => r.id === plan.setId) &&
      setHash(previous.toString('utf8').replace(/\r\n/g, '\n')) === remote!.sha256
    )
      bytes = previous;
    const receipt =
      bytes && remote
        ? {
            id: plan.setId,
            title: remote.title,
            file: plan.file,
            localHash: setHash(bytes),
            remoteHash: remote.sha256,
            date: remote.updatedAt,
          }
        : null;
    try {
      this.store.change(plan.setId, plan.file, previous, receipt, bytes);
    } finally {
      this.options.runtime.reload();
      this.revision++;
    }
  }
}

class CommandSetCatalogPage {
  readonly kind = 'command-sets';
  private model?: CatalogPageModel;
  private key = '';
  private plan?: Plan;
  constructor(
    readonly id: string,
    readonly route: CatalogPageRequest['route'],
    private catalog: CommandSetCatalog,
    private management: () => CatalogPageModel['management'],
  ) {}
  snapshot(): CatalogPageModel {
    const management = this.management();
    const key = JSON.stringify([this.catalog.stateKey, management]);
    if (!this.model || key !== this.key) {
      this.key = key;
      this.model = {
        id: this.id,
        kind: this.kind,
        revision: (this.model?.revision ?? 0) + 1,
        rows: this.catalog.rows(),
        hasCatalog: this.catalog.hasCatalog,
        management,
      };
    }
    return this.model;
  }
  dialogAction(action: HostPageAction) {
    return (
      action.type === this.kind &&
      action.action === 'apply' &&
      !!this.plan?.confirm &&
      action.nonce === this.plan.nonce
    );
  }
  async act(input: HostPageAction) {
    if (input.type !== this.kind || input.id !== this.id) return fail('stale');
    const action: CatalogPageAction = input;
    switch (action.action) {
      case 'refresh':
        return this.catalog.refresh();
      case 'open-directory':
        return this.catalog.openDirectory();
      case 'open-center':
        return this.catalog.openCenter(action.setId, action.commandId);
      case 'prepare': {
        this.plan = undefined;
        const plan = this.catalog.prepare(action.setId, action.token, action.operation);
        if (!plan.confirm) {
          await this.catalog.apply(plan);
          return null;
        }
        this.plan = plan;
        const { nonce, title, file, assignments, modified, operation } = plan;
        return {
          nonce,
          title,
          file,
          assignments,
          modified,
          operation,
        } satisfies CatalogConfirmation;
      }
      case 'apply': {
        const plan = this.plan;
        if (!plan || plan.nonce !== action.nonce) return fail('stale');
        this.plan = undefined;
        await this.catalog.apply(plan);
        return null;
      }
      default:
        return fail('stale');
    }
  }
}
