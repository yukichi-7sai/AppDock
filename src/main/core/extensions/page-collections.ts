import { hostText } from '../../../shared/i18n';
import type { ExtensionSnapshot, Settings } from '../../../shared/contracts';
import {
  collectionActions,
  collectionPages,
  maxCollectionPageIdLength,
  type CollectionPage,
} from '../../../shared/page-collections';
import { closeAppletPages } from './applet-pages';
import { collectionKeybindingDefaults } from '../../../shared/keybindings';

function canOpen(page: CollectionPage) {
  return page.item.enabled && page.parent.enabled && page.parent.state === 'running';
}

export class PageCollectionManager {
  private previous = new Set<string>();
  private invalid = new Set<string>();
  private lastGood = new Map<string, { pages: CollectionPage[]; keys: string[] }>();
  constructor(
    private options: {
      settings(): Settings;
      parents(): ExtensionSnapshot[];
      parentManifest(id: string): Pick<ExtensionSnapshot, 'pageCollections'> | undefined;
      failed(error: Error): void;
      openLocal(
        page: CollectionPage,
        presentation?: import('./applet-pages').PageOpenOptions,
      ): Promise<unknown>;
    },
  ) {}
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
  private commandSource(page: CollectionPage) {
    const enabled = page.parent.enabled && page.item.enabled;
    const state: ExtensionSnapshot['state'] = page.parent.state === 'unsupported' || page.parent.state === 'blocked'
      ? page.parent.state
      : !enabled
        ? 'stopped'
        : page.parent.state;
    const available = canOpen(page);
    return {
      id: page.id,
      enabled,
      state,
      error: page.parent.error,
      commands: collectionActions.map((action) => ({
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
  reconcile() {
    const byId = this.pagesById();
    const current = new Set<string>();
    for (const page of byId.values()) if (canOpen(page)) current.add(page.id);
    for (const id of this.previous) if (!current.has(id)) closeAppletPages(id);
    this.previous = current;
  }
  async open(page: CollectionPage, presentation?: import('./applet-pages').PageOpenOptions) {
    if (!canOpen(page)) throw Error(hostText('services.pageCollections.stopped'));
    return this.options.openLocal(page, presentation);
  }
  async restart(page: CollectionPage) {
    if (!canOpen(page)) throw Error(hostText('services.pageCollections.stopped'));
    closeAppletPages(page.id);
    return this.open(page);
  }
}
