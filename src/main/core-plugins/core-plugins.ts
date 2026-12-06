import {
  corePluginCatalog,
  corePluginDefinition,
  corePluginForSettingsPage,
  type CorePluginId,
  type CorePluginSettings,
  type CorePluginState,
  type CorePluginStatus,
} from '../../shared/core-plugins/catalog';

export class CorePlugins {
  private readonly startup: ReadonlyMap<CorePluginId, { enabled: boolean; supported: boolean }>;
  private readonly commands = new Map<string, { plugin: CorePluginId; page?: string }>();
  private readonly states = new Map<CorePluginId, CorePluginStatus>();

  constructor(
    saved: CorePluginSettings,
    private readonly defaults: CorePluginSettings,
    platform: NodeJS.Platform,
  ) {
    this.startup = new Map(
      corePluginCatalog.map((entry) => [
        entry.id,
        {
          enabled:
            corePluginDefinition(entry.id).activation === 'platform'
              ? entry.platforms.some((p) => p === platform)
              : this.enabled(saved, entry.id),
          supported: entry.platforms.some((p) => p === platform),
        },
      ]),
    );
    for (const { id } of corePluginCatalog) {
      for (const command of corePluginDefinition(id).commands) {
        const previous = this.commands.get(command.id);
        if (previous && !this.supports(id)) continue;
        if (previous && this.supports(previous.plugin))
          throw Error('Ambiguous core plugin for ' + command.id);
        this.commands.set(command.id, { plugin: id, page: command.page });
      }
    }
  }

  private enabled(saved: CorePluginSettings, id: CorePluginId) {
    return saved[id]?.enabled ?? this.defaults[id]?.enabled ?? false;
  }

  settingsPageAvailable(pageId: string, saved: CorePluginSettings) {
    const id = corePluginForSettingsPage(pageId);
    return (
      !id ||
      (this.supports(id) &&
        (corePluginDefinition(id).activation === 'platform' || this.enabled(saved, id)))
    );
  }

  startupEnabled(id: CorePluginId) {
    const startup = this.startup.get(id)!;
    return startup.enabled && startup.supported;
  }

  startupPageAvailable(route: string) {
    const plugin = corePluginCatalog.find((entry) => entry.pages.some((page) => page === route));
    if (!plugin) return true;
    return this.startupEnabled(plugin.id);
  }

  pageAvailable = (route: string) =>
    !corePluginCatalog.some(
      (entry) => entry.pages.some((page) => page === route) && !this.active(entry.id),
    );

  commandPlugin(command: string) {
    return this.commands.get(command);
  }

  commandAvailable = (command: string) => {
    const target = this.commandPlugin(command);
    return !target || this.active(target.plugin);
  };

  active(id: CorePluginId) {
    return this.states.get(id) === 'active';
  }

  customTypeProvider(typeId: string) {
    const candidates = corePluginCatalog.filter(({ id }) =>
      corePluginDefinition(id).customCommandTypes?.includes(typeId),
    );
    const supported = candidates.filter(({ id }) => this.supports(id));
    if (supported.length > 1) throw Error('Ambiguous core plugin for ' + typeId);
    return (supported[0] ?? candidates[0])?.id;
  }

  supports(id: CorePluginId) {
    return this.startup.get(id)?.supported === true;
  }

  async start<T>(
    id: CorePluginId,
    initialize: () => T | Promise<T>,
    failed: (error: unknown) => void,
  ): Promise<T | undefined> {
    const startup = this.startup.get(id)!;
    if (!startup.supported || !startup.enabled) return;
    try {
      const runtime = await initialize();
      this.states.set(id, 'active');
      return runtime;
    } catch (error) {
      this.states.set(id, 'failed');
      failed(error);
    }
  }

  state(id: CorePluginId, saved: CorePluginSettings): CorePluginState {
    const startup = this.startup.get(id)!;
    const savedEnabled =
      corePluginDefinition(id).activation === 'platform'
        ? startup.supported
        : this.enabled(saved, id);
    return {
      id,
      savedEnabled,
      startupEnabled: startup.enabled,
      status: this.states.get(id) ?? (startup.supported ? 'disabled' : 'unsupported'),
      restartPending: startup.supported && savedEnabled !== startup.enabled,
    };
  }

  snapshot(saved: CorePluginSettings): CorePluginState[] {
    return corePluginCatalog.map(({ id }) => this.state(id, saved));
  }
}
