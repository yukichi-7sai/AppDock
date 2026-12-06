import { hostText } from '../../shared/i18n';
import type { ExtensionSnapshot, Settings } from '../../shared/contracts';
import {
  collectionActions,
  collectionPages,
  maxCollectionPageIdLength,
  type CollectionPage,
} from '../../shared/page-collections';
import { RemotePageService, type RemotePage } from './remote-pages';
import { WebSiteAccounts } from './web-site-accounts';
import { closeAppletPages } from './applet-pages';
import { collectionKeybindingDefaults } from '../../shared/keybindings';

function canOpen(page: CollectionPage) {
  return page.item.enabled && page.parent.enabled && page.parent.state === 'running';
}

function remotePage(page: CollectionPage): RemotePage {
  return { ...page.item, id: page.id, binding: page.binding, enabled: canOpen(page) } as RemotePage;
}

function ownedRemotePage(owner: string, page: CollectionPage | undefined) {
  if (page?.binding.owner === owner && page.definition.source === 'remote') return remotePage(page);
}

export class PageCollectionManager {
  private services = new Map<string, RemotePageService>();
  private previous = new Set<string>();
  private invalid = new Set<string>();
  private lastGood = new Map<string, { pages: CollectionPage[]; keys: string[] }>();
  private sites: WebSiteAccounts;
  constructor(
    private options: {
      settings(): Settings;
      parents(): ExtensionSnapshot[];
      parentManifest(id: string): Pick<ExtensionSnapshot, 'pageCollections'> | undefined;
      localRoot: string;
      sources: import('./device-settings-store').DeviceSettingsStore['confirmedAppletSources'];
      windowState?(id: string): import('./state-storage').StateStorage;
      changed(): void;
      failed(error: Error): void;
      openLocal(
        page: CollectionPage,
        presentation?: import('./applet-pages').PageOpenOptions,
      ): Promise<unknown>;
    },
  ) {
    this.sites = new WebSiteAccounts(options.localRoot, options.sources, options.failed);
  }
  private pagesById(settings = this.options.settings()) {
    const parents = this.options.parents();
    const parentIds = new Set(parents.map((parent) => parent.id));
    const result = new Map<string, CollectionPage>();
    const idInUse = (page: CollectionPage) => parentIds.has(page.id) || result.has(page.id);
    for (const parent of parents) {
      let pages: CollectionPage[];
      try {
        pages = collectionPages(settings, [parent]);
        if (pages.some(idInUse)) throw Error(hostText('services.pageCollections.duplicateId'));
        this.lastGood.set(parent.id, {
          pages,
          keys: (parent.pageCollections ?? []).map(({ key }) => key),
        });
        this.invalid.delete(parent.id);
      } catch {
        pages = (this.lastGood.get(parent.id)?.pages ?? [])
          .filter((page) => !idInUse(page))
          .map((page) => ({ ...page, parent }));
        if (!this.invalid.has(parent.id)) {
          this.invalid.add(parent.id);
          queueMicrotask(() =>
            this.options.failed(Error(hostText('services.pageCollections.invalidCollection'))),
          );
        }
      }
      for (const page of pages) result.set(page.id, page);
    }
    return result;
  }
  entries(settings?: Settings): CollectionPage[] {
    return [...this.pagesById(settings).values()];
  }
  find(id: string) {
    return this.pagesById().get(id);
  }
  findCommandPage(id: string) {
    if (id.length > maxCollectionPageIdLength || this.options.parentManifest(id)) return;
    // Owner, collection key and item ID may each contain dots.
    for (let dot = id.indexOf('.'); dot !== -1; dot = id.indexOf('.', dot + 1)) {
      const owner = id.slice(0, dot);
      const definitions = this.options.parentManifest(owner)?.pageCollections;
      if (!definitions?.length) continue;
      const matchesKey = (key: string) => id.startsWith(key + '.', dot + 1);
      if (
        definitions.some(({ key }) => matchesKey(key)) ||
        this.lastGood.get(owner)?.keys.some(matchesKey)
      )
        return this.find(id);
    }
  }
  private requireValidRemoteOwner(owner: string) {
    if (this.invalid.has(owner)) throw Error(hostText('services.pageCollections.invalidCollection'));
  }
  private remote(owner: string) {
    let service = this.services.get(owner);
    if (!service) {
      service = new RemotePageService(
        (id) => {
          const page = this.find(id);
          this.requireValidRemoteOwner(owner);
          return ownedRemotePage(owner, page);
        },
        this.sites,
        this.options.changed,
        this.options.windowState,
      );
      this.services.set(owner, service);
    }
    return service;
  }
  private commandSource(page: CollectionPage) {
    const enabled = page.parent.enabled && page.item.enabled;
    const remoteError = this.services.get(page.binding.owner)?.state(page.id)?.error;
    const state: ExtensionSnapshot['state'] = page.parent.state === 'unsupported' || page.parent.state === 'blocked'
      ? page.parent.state
      : !enabled
      ? 'stopped'
      : remoteError
        ? 'error'
        : page.parent.state;
    const available = canOpen(page);
    return {
      id: page.id,
      enabled,
      state,
      error: remoteError || page.parent.error,
      commands: collectionActions(page.definition.source).map((action) => ({
        id: `${page.id}.${action}`,
        action,
        available,
      })),
    };
  }
  commandSources() {
    return this.entries().map((page) => this.commandSource(page));
  }
  snapshot(): ExtensionSnapshot[] {
    const settings = this.options.settings();
    return this.entries(settings).map((page) => {
      const { commands, ...status } = this.commandSource(page);
      return {
        ...status,
        apiVersion: 1,
        name: page.item.name,
        displayName: page.item.name,
        version: page.parent.version,
        platforms: page.parent.platforms,
        requiredCorePlugins: page.parent.requiredCorePlugins,
        requiredCorePluginStates: page.parent.requiredCorePluginStates,
        runtime: page.parent.runtime,
        entry: '',
        folder: '',
        collection: page.binding,
        capabilities: [],
        description: hostText('services.pageCollections.pageTitle', {
          name: page.parent.displayName,
        }),
        settings: page.definition.fields.map((field) => {
          const inherited = page.parent.settings
            ?.find((setting) => setting.key === page.binding.key)
            ?.fields?.find((item) => item.key === field.key)?.default;
          return field.default === undefined && inherited !== undefined
            ? { ...field, default: inherited }
            : field;
        }),
        defaultKeybindings: collectionKeybindingDefaults(settings, page),
        commands: commands.map(({ action, id, available }) => ({
          id,
          title: hostText(`services.pageCollections.${action}`),
          available,
          automation: page.definition.automation?.includes(action) ?? false,
        })),
        pages: [
          {
            id: 'main',
            title: page.item.name,
            source: 'local',
            ui: '',
            icon: 'extensions',
            image: page.item.image,
            openCommand: `${page.id}.open`,
            defaultDisplay: page.item.display,
          },
        ],
        tray: [],
        settingOptions: {},
        panel: {
          title: page.item.name,
          description: hostText('services.pageCollections.description', {
            name: page.parent.displayName,
          }),
          actions: [
            { title: hostText('services.pageCollections.openPage'), command: `${page.id}.open` },
          ],
        },
      };
    });
  }
  validate(settings: Settings) {
    collectionPages(settings, this.options.parents());
  }
  cleanupSiteAccounts() {
    this.sites.cleanup(this.invalid);
  }
  states() {
    return Object.assign({}, ...[...this.services.values()].map((service) => service.states()));
  }
  reconcile() {
    const byId = this.pagesById();
    const current = new Set<string>();
    for (const page of byId.values()) if (canOpen(page)) current.add(page.id);
    for (const id of this.previous) if (!current.has(id)) closeAppletPages(id);
    this.previous = current;
    for (const [owner, service] of this.services) {
      if (!this.invalid.has(owner)) service.reconcile((id) => ownedRemotePage(owner, byId.get(id)));
    }
  }
  async open(page: CollectionPage, presentation?: import('./applet-pages').PageOpenOptions) {
    if (!canOpen(page)) throw Error(hostText('services.pageCollections.stopped'));
    if (page.definition.source === 'remote') {
      this.requireValidRemoteOwner(page.binding.owner);
      return this.remote(page.binding.owner).open(remotePage(page), presentation);
    }
    return this.options.openLocal(page, presentation);
  }
  async navigate(page: CollectionPage | undefined, action: unknown) {
    if (
      !page ||
      page.definition.source !== 'remote' ||
      !page.parent.enabled ||
      page.parent.state !== 'running'
    )
      throw Error(hostText('services.pageCollections.unavailable'));
    return this.remote(page.binding.owner).navigate(remotePage(page), action);
  }
  async restart(page: CollectionPage) {
    if (!canOpen(page)) throw Error(hostText('services.pageCollections.stopped'));
    if (page.definition.source === 'remote') this.remote(page.binding.owner).closePage(page.id);
    else closeAppletPages(page.id);
    return this.open(page);
  }
  async close() {
    for (const service of this.services.values()) service.close();
    await this.sites.flush();
  }
}
