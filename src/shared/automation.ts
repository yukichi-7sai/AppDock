import type { McpToolModuleState } from './mcp-tool-modules';
export type ConnectionScope = 'local' | 'network';
export type McpAuthentication = 'bearer' | 'none';
export type AutomationReceiver = 'mcp' | 'codex' | 'antigravity';
export type ClientRegistrationReceiver = 'codex' | 'antigravity';

export interface ReceiverSettings {
  enabled: boolean;
  port: number;
}

export interface McpServerSettings extends ReceiverSettings {
  authentication: McpAuthentication;
  connectionScope: ConnectionScope;
  networkHostnames: string[];
}

interface ReceiverState extends ReceiverSettings {
  starting: boolean;
  running: boolean;
  endpoint: string;
  error?: string;
  lastClientAt?: string;
  hasToken: boolean;
}

export interface ClientIntegrationState extends ReceiverState {
  serverId: string;
  configFile: string;
  registration: 'absent' | 'registered' | 'conflict';
  registrationError?: string;
}

export type CodexIntegrationState = ClientIntegrationState;
export type AntigravityIntegrationState = ClientIntegrationState;

export interface ClientRegistrationDefaults {
  port: number;
  configFile: string;
  serverId: string;
}

export interface AutomationState extends ReceiverState {
  authentication: McpAuthentication;
  /** Host-resolved defaults for the local settings UI. */
  defaults: {
    port: number;
    codex: ClientRegistrationDefaults;
    antigravity: ClientRegistrationDefaults;
  };
  connectionScope: ConnectionScope;
  activeConnectionScope: ConnectionScope | null;
  networkHostnames: string[];
  networkEndpoints: string[];
  canCopyToken: boolean;
  lastLocalClientAt?: string;
  lastNetworkClientAt?: string;
  modules: McpToolModuleState[];
  codex: CodexIntegrationState;
  antigravity: AntigravityIntegrationState;
}

export type AutomationAction =
  | { kind: 'setAuthentication'; authentication: McpAuthentication }
  | { kind: 'setConnectionScope'; scope: ConnectionScope }
  | { kind: 'setNetworkHostnames'; hostnames: string[] }
  | { kind: 'copyToken' }
  | { kind: 'retryStart' | 'test' | 'rotateToken'; receiver?: AutomationReceiver }
  | { kind: 'copyEndpoint'; endpoint: string }
  | { kind: 'status' }
  | { kind: 'configure'; receiver?: AutomationReceiver; enabled: boolean; port: number }
  | {
      kind: 'register' | 'unregister';
      receiver?: ClientRegistrationReceiver;
      confirmationId?: string;
    }
  | { kind: 'selectConfig'; receiver?: ClientRegistrationReceiver; file: string }
  | { kind: 'selectName'; receiver?: ClientRegistrationReceiver; name: string }
  | { kind: 'setModule'; moduleId: string; enabled: boolean };

export interface AutomationReply {
  state: AutomationState;
  message?: string;
  registrationConfirmation?: {
    id: string;
    kind: 'register' | 'unregister';
    name: string;
    configFile: string;
  };
}
