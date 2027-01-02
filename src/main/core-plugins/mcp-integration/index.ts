import { AppletMcpTools } from './applet-mcp-tools';
import { AutomationService } from './automation';
import type { DeviceSettingsStore } from '../../core/settings/device-settings-store';
import type { ExtensionManager } from '../../core/extensions/extensions';
import { McpToolModuleRegistry } from './mcp-tool-modules';

/** All external receivers and Applet dispatch share this plugin's process lifetime. */
export class McpIntegration {
  readonly modules: McpToolModuleRegistry;
  readonly applets: AppletMcpTools;
  readonly automation: AutomationService;

  constructor(
    private manager: ExtensionManager,
    private settings: DeviceSettingsStore,
    options: Omit<ConstructorParameters<typeof AutomationService>[0], 'modules' | 'settings'>,
    invalidDeclaration: (id: string) => void,
    deliveryFailed: (id: string, eventId: string, error: unknown) => void,
    speechNotice: () => import('../../../shared/i18n').HostTextKey | undefined,
  ) {
    this.modules = new McpToolModuleRegistry((id) => settings.mcpToolModules()[id]?.enabled === true);
    this.applets = new AppletMcpTools(manager, this.modules, invalidDeclaration, deliveryFailed, speechNotice);
    this.automation = new AutomationService({ ...options, settings, modules: this.modules });
  }

  private reconcile = () => this.applets.reconcile();
  private refresh = () => this.automation.refreshMcpServer();

  async initialize() {
    this.manager.on('changed', this.reconcile);
    this.settings.device.on('changed', this.refresh);
    this.settings.device.on('statusChanged', this.refresh);
    try {
      this.reconcile();
      await this.automation.initialize();
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  async close() {
    this.manager.off('changed', this.reconcile);
    this.settings.device.off('changed', this.refresh);
    this.settings.device.off('statusChanged', this.refresh);
    await this.automation.close();
  }
}
