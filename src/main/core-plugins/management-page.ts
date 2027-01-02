import type {
  CorePluginManagementModel,
  CorePluginManagementRequest,
  CorePluginManagementResult,
} from '../../shared/core-plugin-management';
import {
  corePluginCatalog,
  pluginSettingsPages,
  type CorePluginSettings,
  type CorePluginDefinition,
  type CorePluginId,
} from '../../shared/core-plugins/catalog';
import type { HostPageAction } from '../../shared/host-pages';
import { hostText } from '../../shared/i18n';
import type { DeviceSettingsStore } from '../core/settings/device-settings-store';
import type { HostPageController } from '../core/workspace/host-page-controller';
import { SettingsConflictError } from '../core/settings/settings';
import type { CorePlugins } from './core-plugins';

const catalog: readonly (CorePluginDefinition & { id: CorePluginId })[] = corePluginCatalog;

export class CorePluginManagementPage implements HostPageController {
  readonly id: string;
  readonly route = 'system-management';
  readonly kind = 'core-plugins';
  private revision = 0;
  private signature = '';
  private restarting = false;

  constructor(
    request: CorePluginManagementRequest,
    private options: {
      plugins: CorePlugins;
      settings: DeviceSettingsStore;
      openSettings(pageId: string, itemKey?: string): void | Promise<void>;
      openSpaceExtensions(): void | Promise<void>;
      management(): CorePluginManagementModel['management'];
      inputHostPrivilege(): CorePluginManagementModel['inputHostPrivilege'];
      openAdministratorSetting(): void | Promise<void>;
      restart(): Promise<boolean>;
      diagnostic(error: unknown): void;
    },
  ) {
    this.id = request.id;
  }

  private settingsPage(pluginId: string, saved: CorePluginSettings) {
    const page = Object.entries(pluginSettingsPages).find(([, id]) => id === pluginId)?.[0];
    return page && this.options.plugins.settingsPageAvailable(page, saved) ? page : undefined;
  }

  snapshot(): CorePluginManagementModel {
    const { settings, plugins } = this.options;
    const saved = settings.readCorePlugins();
    const rows = plugins.snapshot(saved.value).map((state) => {
      const { titleKey, descriptionKey, platforms, disableMessageKey, extensions } = catalog.find(
        ({ id }) => id === state.id,
      )!;
      return {
        ...state,
        titleKey,
        descriptionKey,
        platforms,
        disableMessageKey,
        settingsPage: this.settingsPage(state.id, saved.value),
        searchExtensions: extensions?.map(({ id, nameKey }) => ({ id, nameKey })),
      };
    });
    const settingsError =
      saved.unavailable
        ? hostText('services.deviceSettingsStore.targetRecoveryRequired')
        : undefined;
    const content = {
      rows,
      settingsRevision: saved.revision,
      settingsError,
      inputHostPrivilege: this.options.inputHostPrivilege(),
      management: this.options.management(),
    };
    const signature = JSON.stringify(content);
    if (signature !== this.signature) {
      this.signature = signature;
      this.revision++;
    }
    return { id: this.id, kind: this.kind, revision: this.revision, ...content };
  }

  async act(action: HostPageAction): Promise<CorePluginManagementResult> {
    const denied = () => Error(hostText('settings.pageError.operationDenied'));
    if (action.id !== this.id || action.type !== this.kind || this.restarting) throw denied();
    if (action.command === 'open-administrator-setting') {
      await this.options.openAdministratorSetting();
      return { ok: true };
    }
    const { settings, plugins } = this.options;
    if (action.command === 'open-space-extensions') {
      if (!plugins.pageAvailable('space')) throw denied();
      await this.options.openSpaceExtensions();
      return { ok: true };
    }
    if (action.command === 'open-settings') {
      const page = this.settingsPage(action.pluginId, settings.readCorePlugins().value);
      if (!page) throw denied();
      if (action.target !== undefined && (page !== 'touchpad-gestures' || action.target !== 'connections'))
        throw denied();
      await this.options.openSettings(page, action.target === 'connections' ? 'inputs' : undefined);
      return { ok: true };
    }
    if (action.command === 'restart') {
      if (!plugins.snapshot(settings.readCorePlugins().value).some((row) => row.restartPending))
        throw denied();
      this.restarting = true;
      try {
        // Cancelling the normal quit flow keeps the saved settings pending.
        await this.options.restart();
        return { ok: true };
      } catch (error) {
        this.options.diagnostic(error);
        return { ok: false, error: hostText('corePlugins.restartFailed') };
      } finally {
        this.restarting = false;
      }
    }
    const definition = catalog.find(({ id }) => id === action.pluginId);
    if (
      action.command !== 'set-plugin' || !definition || definition.activation === 'platform' ||
      !plugins.supports(definition.id) || typeof action.enabled !== 'boolean' ||
      !Number.isSafeInteger(action.expectedRevision)
    ) throw denied();
    try {
      settings.saveCorePluginEnabled(definition.id, action.enabled, action.expectedRevision);
      return { ok: true };
    } catch (error) {
      if (error instanceof SettingsConflictError) return { ok: false, error: error.message };
      this.options.diagnostic(error);
      return { ok: false, error: hostText('common.saveFailed') };
    }
  }
}
