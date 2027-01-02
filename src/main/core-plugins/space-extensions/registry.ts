import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SpaceEntry } from '../../../shared/space';
import type {
  DropItemKind,
  ExtensionCall,
  ExtensionDropTarget,
  ExtensionSnapshot,
} from '../../../shared/space-extensions';
import type { SpaceFiles } from '../space/space-files';
import type { SpaceMedia } from '../space/space-media';
import type { SpaceGenerationPanel } from '../generation-ai/generation-jobs';
import type { SpaceViewStateStore } from '../space/space-view-state';
import { associationEnabled, type CorePluginExtension, type SpaceAssociationKind } from '../../../shared/core-plugins/space-extensions';
import { spaceFileSuffix } from '../../../shared/space-extensions';
import { mountThumbnailReader, type ThumbnailRequest } from './thumbnails';

export interface ExtensionContext {
  pageId: string;
  diagnostic(error: unknown): void;
  showImages?: import('../space/space-image-window').ShowSpaceImages;
  files: SpaceFiles;
  media?: SpaceMedia;
  kvCache?: import('../../core/storage/kv-cache').KvCache;
  generation?: SpaceGenerationPanel;
  view: SpaceViewStateStore;
  selected(): SpaceEntry[];
  visible(): SpaceEntry[];
  select(entry: SpaceEntry): void;
  retainReplacedSelection(entry: SpaceEntry, generation: string): void;
  read(entry: NonNullable<ExtensionCall['entry']>, followView: boolean): Promise<SpaceEntry>;
  busy(): boolean;
  dialogOpen(): boolean;
  stopPlayback(except?: string): void;
  changed(): void;
}
export interface DroppedItem {
  path: string;
  kind: DropItemKind;
}
export interface SpaceExtension {
  thumbnail?(request: ThumbnailRequest): Promise<string | null>;
  snapshot?(): unknown;
  targets?(): ExtensionDropTarget[];
  drop?(id: string, items: DroppedItem[], active: () => boolean): Promise<void>;
  act?(call: ExtensionCall): Promise<object | void>;
  passiveAction?(call: ExtensionCall): boolean;
  dialogAction?(call: ExtensionCall): boolean;
  dialogOpen?(): boolean;
  stopPlayback?(): void;
  leaveFolder?(): void;
  filesChanged?(): void;
  dispose?(reason: 'disabled' | 'page'): void;
}
export interface ExtensionDefinition extends CorePluginExtension {
  create(context: ExtensionContext, active: () => boolean): SpaceExtension;
}
export class SpacePageExtensions {
  private active = new Map<string, { module: SpaceExtension; lease: string; thumbnails?: ReturnType<typeof mountThumbnailReader> }>();
  private closed = false;
  constructor(
    private defs: readonly ExtensionDefinition[],
    private ctx: ExtensionContext,
  ) {
    if (new Set(defs.map((d) => d.id)).size !== defs.length) throw Error('DUPLICATE_MODULE');
  }
  sync() {
    if (this.closed) return;
    for (const def of this.defs) {
      const enabled = !def.unavailableReason && this.ctx.view.extensionEnabled(def);
      const current = this.active.get(def.id);
      if (enabled && !current) {
        const lease = randomUUID();
        const module = def.create(this.ctx, () => this.active.get(def.id)?.lease === lease);
        const thumbnails = def.kinds.includes('thumbnail') && def.thumbnail && module.thumbnail
          ? mountThumbnailReader(def.id, def.thumbnail.version, module.thumbnail.bind(module), this.ctx)
          : undefined;
        this.active.set(def.id, { module, lease, thumbnails });
      } else if (!enabled && current) {
        this.active.delete(def.id);
        current.thumbnails?.dispose();
        current.module.dispose?.('disabled');
      }
    }
  }
  private targets(current: { module: SpaceExtension; lease: string }) {
    return (current.module.targets?.() ?? []).map((target) => ({
      ...target,
      token: JSON.stringify([current.lease, target.id, target.token]),
    }));
  }
  snapshot(): ExtensionSnapshot[] {
    this.sync();
    const ranked = new Map(this.managementRows().map((row, previewRank) => [row.id, { ...row, previewRank }]));
    return this.defs.map(({ id }) => {
      const row = ranked.get(id)!;
      const current = this.active.get(id);
      return {
        ...row,
        enabled: !!current,
        lease: current?.lease,
        data: current?.module.snapshot?.(),
        targets: current ? this.targets(current) : [],
      };
    });
  }
  managementRows() {
    return this.ctx.view.extensionRows(this.defs);
  }
  order(order: string[], expected: string[]) {
    this.ctx.view.orderExtensions(this.defs, order, expected);
    this.ctx.changed();
  }
  toggleSuffix(id: string, suffix: string, enabled: boolean, expected: boolean, kind: SpaceAssociationKind = 'file') {
    const def = this.defs.find((item) => item.id === id);
    if (this.closed || !def) throw Error('INVALID_MODULE');
    this.ctx.view.setExtensionSuffix(def, suffix, enabled, expected, kind);
    this.ctx.changed();
  }
  setSetting(id: string, key: string, enabled: boolean, expected: boolean) {
    const def = this.defs.find((item) => item.id === id);
    if (this.closed || !def) throw Error('INVALID_MODULE');
    this.ctx.view.setExtensionSetting(def, key, enabled, expected);
    this.ctx.changed();
  }
  toggle(id: string, enabled: boolean, expectedEnabled: boolean) {
    const def = this.defs.find((item) => item.id === id);
    if (this.closed || !def || typeof enabled !== 'boolean' || typeof expectedEnabled !== 'boolean')
      throw Error('INVALID_MODULE');
    this.ctx.view.setExtensionEnabled(def, enabled, expectedEnabled);
    this.sync();
    this.ctx.changed();
  }
  async act(id: string, lease: string, call: ExtensionCall) {
    this.sync();
    const current = this.active.get(id);
    if (!current?.module.act || current.lease !== lease || typeof call?.operation !== 'string')
      return { ok: false };
    const result = await current.module.act(call);
    if (this.active.get(id) !== current) return { ok: false };
    this.ctx.changed();
    return { ok: true, ...result };
  }
  async cardImage(entry: SpaceEntry, edge: number, fileIcon: () => Promise<string>, current: () => boolean) {
    if (entry.directory) return null;
    this.sync();
    const suffix = spaceFileSuffix(entry.name);
    const rows = this.managementRows();
    const providers = (ordered: typeof rows) => ordered.filter((row) => associationEnabled(row, 'thumbnail', suffix))
      .map((row) => ({ reader: this.active.get(row.id)?.thumbnails, settings: JSON.stringify(row.settingValues ?? {}) }));
    const candidates = providers(rows);
    const active = () => {
      if (this.closed || !current()) return false;
      const latest = this.managementRows();
      if (latest === rows) return true;
      const now = providers(latest);
      return now.length === candidates.length && now.every(({ reader, settings }, i) =>
        reader === candidates[i].reader && settings === candidates[i].settings);
    };
    for (const { reader, settings } of candidates) {
      if (!reader) continue;
      const source = await reader.read(entry, edge, settings, active);
      if (!active()) return null;
      if (source) return source;
    }
    if (entry.media || this.managementRows().some((row) => associationEnabled(row, 'file', suffix))) return null;
    const source = await fileIcon();
    return active() ? source : null;
  }
  dialogAction(id: string, lease: string, call: ExtensionCall) {
    const current = this.active.get(id);
    return !!current && current.lease === lease && !!current.module.dialogAction?.(call);
  }
  passiveAction(id: string, lease: string, call: ExtensionCall) {
    const current = this.active.get(id);
    return !!current && current.lease === lease && !!current.module.passiveAction?.(call);
  }
  dialogOpen() {
    return [...this.active.values()].some((x) => x.module.dialogOpen?.());
  }
  stopPlayback(except?: string) {
    for (const [id, { module }] of this.active) {
      if (id !== except) module.stopPlayback?.();
    }
  }
  leaveFolder() {
    for (const { module } of this.active.values()) module.leaveFolder?.();
  }
  filesChanged() {
    for (const { module } of this.active.values()) module.filesChanged?.();
  }
  target(token: string) {
    this.sync();
    for (const current of this.active.values()) {
      const target = this.targets(current).find((item) => item.token === token);
      if (target && current.module.drop) return { target, module: current.module };
    }
  }
  async drop(token: string, paths: string[]) {
    const dest = this.target(token);
    if (!dest || !paths.length) return;
    const items: DroppedItem[] = [];
    for (const file of paths) {
      if (!path.isAbsolute(file)) return;
      const location = this.ctx.files.locate(file);
      if (location) await this.ctx.files.resolve(location);
      const stat = await fs.stat(file);
      if (!stat.isDirectory() && !stat.isFile()) return;
      const kind = stat.isDirectory() ? 'folder' : 'file';
      if (!dest.target.kinds.includes(kind)) return;
      items.push({ path: file, kind });
    }
    const active = () => this.target(token)?.module === dest.module;
    if (active()) await dest.module.drop!(dest.target.id, items, active);
  }
  dispose() {
    this.closed = true;
    const modules = [...this.active.values()];
    this.active.clear();
    for (const { module, thumbnails } of modules) {
      thumbnails?.dispose();
      module.dispose?.('page');
    }
  }
}
