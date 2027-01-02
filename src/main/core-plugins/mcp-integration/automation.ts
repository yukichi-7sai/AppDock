import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { hostText } from '../../../shared/i18n';
import type { AuditSink } from '../../core/logging/audit-log';
import { httpFetch, logHttpJsonError } from '../../core/runtime/http-client';
import type {
  AutomationAction,
  AutomationReceiver,
  AutomationReply,
  AutomationState,
  ClientRegistrationReceiver,
  McpServerSettings,
  ReceiverSettings,
} from '../../../shared/automation';
import type { DeviceSettingsStore } from '../../core/settings/device-settings-store';
import type { McpToolModuleRegistry } from './mcp-tool-modules';
import { AutomationError } from '../../core/automation/appdock-api';
import { AutomationMcp } from './automation-mcp';
import {
  defaultMcpServerSettings,
  networkEndpointAddresses,
  networkHostnames,
} from './automation-network';
import {
  defaultAutomationConfig,
  parseAutomationConfig,
  type AutomationConfig,
} from './automation-config';
import {
  changeRegistration,
  codexConfigPath,
  codexServerName,
  registrationBlock,
  registrationStatus,
  previewRegistrationChange,
} from './codex-registration';
import {
  antigravityConfigPath,
  antigravityRegistrationStatus,
  antigravityServerEntry,
  antigravityServerName,
  canonicalEntryHash,
  changeAntigravityRegistration,
  previewAntigravityRegistrationChange,
} from './antigravity-registration';
import { atomicWrite } from '../../core/settings/settings';
import { logFailureDiagnostic } from '../../core/logging/failure-diagnostics';
import { localStateInstanceId } from '../../core/storage/local-state-migration';

type Credential = { token: string; principal: string };
type Listener = {
  lease: string;
  server?: AutomationMcp;
  starting: boolean;
  error?: string;
  lastClientAt?: string;
  lastLocalClientAt?: string;
  lastNetworkClientAt?: string;
};
const receivers = ['mcp', 'codex', 'antigravity'] as const;
const otherReceivers = (receiver: AutomationReceiver) =>
  receivers.filter((item) => item !== receiver);
const isRegistrationReceiver = (
  receiver: AutomationReceiver,
): receiver is ClientRegistrationReceiver => receiver === 'codex' || receiver === 'antigravity';
const endpoint = (port: number) => 'http://127.0.0.1:' + port + '/mcp';
const credential = (token: string): Credential => ({
  token,
  principal: createHash('sha256').update(token).digest('hex'),
});

class AutomationStorageError extends Error {
  constructor(cause?: unknown) {
    super(hostText('services.automation.saveFailed'), { cause });
  }
}

export class AutomationService {
  readonly id: string;
  private readonly file: string;
  private config = defaultAutomationConfig();
  private legacy?: McpServerSettings;
  private deviceConfig?: McpServerSettings;
  private readonly credentials: Partial<Record<AutomationReceiver, Credential>> = {};
  private readonly listeners: Record<AutomationReceiver, Listener>;
  private readonly requests = new Set<Server>();
  private work?: Promise<unknown>;
  private initialized = false;
  private refreshRequested = false;
  private closed = false;
  private loadError?: string;
  private deviceError?: string;
  private migrationError?: string;
  private registrationConfirmation?: {
    id: string;
    receiver: ClientRegistrationReceiver;
    kind: 'register' | 'unregister';
    file: string;
    expectedKey: string;
    ownedKey: string;
    revision: string;
  };

  constructor(
    private options: {
      localDirectory: string;
      baseDirectory: string;
      settings: Pick<DeviceSettingsStore, 'saveMcpToolModule'>;
      version: string;
      encrypt: import('../../platform/contracts').CredentialCipher['encrypt'];
      decrypt: import('../../platform/contracts').CredentialCipher['decrypt'];
      mcpServer: {
        read(): McpServerSettings | undefined;
        save(next: McpServerSettings, previous: McpServerSettings | undefined): void;
      };
      modules: McpToolModuleRegistry;
      changed(): void;
      authorizationChanged?(lease?: string): void;
      audit?: AuditSink;
      writeClipboard?(value: string): void;
      failed?(code: string, message: string): void;
      informed?(message: string, receiver?: AutomationReceiver): void;
    },
  ) {
    this.id = localStateInstanceId(options.localDirectory, options.baseDirectory);
    this.file = path.join(options.localDirectory, 'automation.json');
    const createListener = (): Listener => ({
      starting: false,
      lease: randomUUID(),
    });
    this.listeners = {
      mcp: createListener(),
      codex: createListener(),
      antigravity: createListener(),
    };
    this.readDevice();
    this.loaded = this.load();
  }

  private readonly loaded: Promise<void>;
  private async load() {
    try {
      if (fs.existsSync(this.file)) {
        const { config, legacy } = parseAutomationConfig(
          JSON.parse(fs.readFileSync(this.file, 'utf8')),
        );
        const restored: Partial<Record<AutomationReceiver, Credential>> = {};
        for (const receiver of receivers) {
          const sealed =
            receiver === 'mcp' ? config.token : config[receiver].token;
          if (!sealed) continue;
          const token = await this.options.decrypt(sealed);
          if (!/^[a-f0-9]{64}$/.test(token)) throw Error();
          restored[receiver] = credential(token);
        }
        Object.assign(this.credentials, restored);
        this.config = config;
        this.legacy = legacy;
      }
    } catch (error) {
      logFailureDiagnostic('automation', 'mcp.load', error);
      this.loadError = hostText('services.automation.readFailed');
    }
  }

  private get mcpSettings() {
    return this.deviceConfig ?? this.legacy ?? defaultMcpServerSettings;
  }

  private settings(receiver: AutomationReceiver): ReceiverSettings {
    return receiver === 'mcp' ? this.mcpSettings : this.config[receiver];
  }

  private authentication(receiver: AutomationReceiver) {
    return receiver === 'mcp' ? (this.mcpSettings.authentication ?? 'bearer') : 'bearer';
  }

  private principal(receiver: AutomationReceiver) {
    return this.authentication(receiver) === 'none'
      ? createHash('sha256').update(`${this.id}:mcp:anonymous`).digest('hex')
      : this.credentials[receiver]?.principal;
  }

  private readDevice() {
    try {
      this.deviceConfig = this.options.mcpServer.read();
      this.deviceError = undefined;
    } catch {
      this.deviceError = hostText('services.automation.readServerSettingsFailed');
    }
  }

  private saveLocal(next: AutomationConfig) {
    try {
      atomicWrite(this.file, JSON.stringify(next, null, 2) + '\n');
      this.config = next;
    } catch (error) {
      throw new AutomationStorageError(error);
    }
  }

  private saveDevice(next: McpServerSettings) {
    try {
      this.options.mcpServer.save(next, this.deviceConfig);
      this.deviceConfig = next;
    } catch (error) {
      throw new AutomationStorageError(error);
    }
  }

  private async setCredential(receiver: AutomationReceiver) {
    const next = credential(randomBytes(32).toString('hex'));
    let sealed: string;
    try {
      sealed = await this.options.encrypt(next.token);
    } catch (error) {
      throw new AutomationStorageError(error);
    }
    this.saveLocal(
      receiver === 'mcp'
        ? { ...this.config, token: sealed }
        : receiver === 'codex'
          ? { ...this.config, codex: { ...this.config.codex, token: sealed } }
          : { ...this.config, antigravity: { ...this.config.antigravity, token: sealed } },
    );
    this.credentials[receiver] = next;
  }

  private async migrate() {
    if (!this.legacy || this.loadError || this.deviceError) return;
    try {
      // Keep the version 1 file as a retry source until the device write is committed.
      if (!this.deviceConfig) this.saveDevice(this.legacy);
      await this.setCredential('codex');
      this.legacy = undefined;
      this.migrationError = undefined;
    } catch {
      if (this.migrationError) return;
      this.migrationError = hostText('services.automation.migrationFailed');
      this.reportFailure('MCP_SAVE_FAILED', this.migrationError);
    }
  }

  private reportFailure(code: string, message: string) {
    try {
      this.options.failed?.(code, message);
    } catch {
      /* Reporting must not change the result. */
    }
  }

  private clearConnections(listener: Listener) {
    listener.lastClientAt = listener.lastLocalClientAt = listener.lastNetworkClientAt = undefined;
  }

  private async stop(receiver: AutomationReceiver) {
    const listener = this.listeners[receiver];
    const server = listener.server;
    listener.server = undefined;
    this.clearConnections(listener);
    await server?.close();
  }

  private error(receiver: AutomationReceiver) {
    return (
      this.loadError ||
      this.migrationError ||
      (receiver === 'mcp' || this.legacy ? this.deviceError : undefined) ||
      this.listeners[receiver].error
    );
  }

  private receiverEnabled(receiver: AutomationReceiver) {
    return (
      !this.closed &&
      !this.loadError &&
      !this.legacy &&
      (receiver !== 'mcp' || !this.deviceError) &&
      this.settings(receiver).enabled
    );
  }

  authorized(lease?: string) {
    return receivers.some(
      (receiver) =>
        this.receiverEnabled(receiver) &&
        (lease === undefined || this.listeners[receiver].lease === lease),
    );
  }
  /** Accepted speech survives module/storage availability changes; credential revocation still ends it. */
  acceptedSpeechAuthorized(lease: string) {
    return (
      !this.closed &&
      !this.loadError &&
      receivers.some(
        (receiver) => this.settings(receiver).enabled && this.listeners[receiver].lease === lease,
      )
    );
  }
  activeLeases() {
    return receivers
      .filter((receiver) => this.receiverEnabled(receiver))
      .map((receiver) => this.listeners[receiver].lease);
  }

  private assertRegistrationSelectionEditable(receiver: ClientRegistrationReceiver) {
    if (receiver === 'codex') {
      const { codex } = this.config;
      const owned = codex.owned[codex.configFile];
      if (
        owned &&
        registrationStatus(codex.configFile, this.id, this.block(), owned).registration !== 'absent'
      )
        throw Error(hostText('services.automation.registrationChangeRequiresRemoval'));
      return;
    }
    const { antigravity } = this.config;
    const owned = antigravity.owned[antigravity.configFile];
    if (
      owned &&
      antigravityRegistrationStatus(
        antigravity.configFile,
        antigravity.serverName,
        this.antigravityEntry(),
        owned,
      ).registration !== 'absent'
    )
      throw Error(hostText('services.automation.registrationChangeRequiresRemoval'));
  }

  private block() {
    return registrationBlock(
      this.id,
      endpoint(this.config.codex.port),
      this.credentials.codex?.token ?? '',
      this.config.codex.serverName,
    );
  }

  private antigravityEntry() {
    return antigravityServerEntry(
      endpoint(this.config.antigravity.port),
      this.credentials.antigravity?.token ?? '',
    );
  }

  private receiverState(receiver: AutomationReceiver) {
    const { enabled, port } = this.settings(receiver);
    const listener = this.listeners[receiver];
    const error = this.error(receiver);
    return {
      enabled,
      port,
      error,
      starting:
        enabled &&
        !listener.server &&
        !this.closed &&
        !error &&
        (!this.initialized || listener.starting),
      running: !!listener.server,
      endpoint: port ? endpoint(port) : '',
      hasToken: !this.loadError && !!this.credentials[receiver],
      lastClientAt: listener.lastClientAt,
    };
  }

  get listening() {
    return receivers.some((receiver) => !!this.listeners[receiver].server);
  }

  state(): AutomationState {
    const { codex, antigravity } = this.config;
    const defaults = defaultAutomationConfig();
    const listener = this.listeners.mcp;
    const { connectionScope, networkHostnames } = this.mcpSettings;
    return {
      ...this.receiverState('mcp'),
      authentication: this.authentication('mcp'),
      defaults: {
        port: defaultMcpServerSettings.port,
        codex: {
          port: defaults.codex.port,
          configFile: defaults.codex.configFile,
          serverId: defaults.codex.serverName,
        },
        antigravity: {
          port: defaults.antigravity.port,
          configFile: defaults.antigravity.configFile,
          serverId: defaults.antigravity.serverName,
        },
      },
      connectionScope,
      activeConnectionScope: listener.server ? connectionScope : null,
      networkHostnames: [...networkHostnames],
      networkEndpoints:
        listener.server && connectionScope === 'network'
          ? networkEndpointAddresses().map(
              (address) => 'http://' + address + ':' + this.mcpSettings.port + '/mcp',
            )
          : [],
      canCopyToken: !this.loadError && !!this.credentials.mcp,
      lastLocalClientAt: listener.lastLocalClientAt,
      lastNetworkClientAt: listener.lastNetworkClientAt,
      modules: this.options.modules.states(this.listening),
      codex: {
        ...this.receiverState('codex'),
        serverId: codex.serverName,
        configFile: codex.configFile,
        ...(!this.loadError && this.credentials.codex
          ? registrationStatus(
              codex.configFile,
              this.id,
              this.block(),
              codex.owned[codex.configFile],
            )
          : { registration: 'absent' as const }),
      },
      antigravity: {
        ...this.receiverState('antigravity'),
        serverId: antigravity.serverName,
        configFile: antigravity.configFile,
        ...(!this.loadError && this.credentials.antigravity
          ? antigravityRegistrationStatus(
              antigravity.configFile,
              antigravity.serverName,
              this.antigravityEntry(),
              antigravity.owned[antigravity.configFile],
            )
          : { registration: 'absent' as const }),
      },
    };
  }

  private saveReceiver(receiver: AutomationReceiver, { enabled, port }: ReceiverSettings) {
    if (receiver === 'mcp') this.saveDevice({ ...this.mcpSettings, enabled, port });
    else if (receiver === 'codex')
      this.saveLocal({ ...this.config, codex: { ...this.config.codex, enabled, port } });
    else
      this.saveLocal({
        ...this.config,
        antigravity: { ...this.config.antigravity, enabled, port },
      });
  }

  private async start(receiver: AutomationReceiver) {
    const listener = this.listeners[receiver];
    if (!this.receiverEnabled(receiver) || listener.server || listener.starting) return;
    listener.starting = true;
    listener.error = undefined;
    this.options.changed();
    let server: AutomationMcp | undefined;
    let stage = 'mcp.prepare';
    try {
      const settings = this.settings(receiver);
      const others = otherReceivers(receiver);
      if (settings.port && others.some((other) => this.listeners[other].server?.port === settings.port))
        throw Error();
      if (!this.credentials[receiver]) await this.setCredential(receiver);
      if (this.closed) return;
      server = new AutomationMcp(
        this.options.modules,
        () => this.credentials[receiver]?.token ?? '',
        (local) => {
          if (listener.server !== server || this.closed) return;
          listener.lastClientAt = new Date().toISOString();
          if (local) listener.lastLocalClientAt = listener.lastClientAt;
          else listener.lastNetworkClientAt = listener.lastClientAt;
          this.options.changed();
        },
        this.options.version,
        this.options.audit,
        undefined,
        () => ({
          kind: 'mcp',
          principal: this.principal(receiver),
          lease: listener.lease,
        }),
        this.requests,
        receiver,
      );
      stage = 'mcp.listen';
      await server.start(
        settings.port,
        receiver === 'mcp' ? this.mcpSettings.connectionScope : 'local',
        () => (receiver === 'mcp' ? this.mcpSettings.networkHostnames : []),
        true,
        () => this.authentication(receiver),
      );
      stage = 'mcp.loopback';
      await server.verifyLoopback();
      if (this.closed) {
        await server.close();
        return;
      }
      stage = 'mcp.persist';
      if (
        receiver === 'mcp' &&
        !isDeepStrictEqual(this.options.mcpServer.read(), this.deviceConfig)
      ) {
        this.refreshRequested = true;
        throw new AutomationStorageError();
      }
      if (settings.port !== server.port) {
        const boundPort = server.port;
        if (others.some((other) => this.settings(other).port === boundPort)) throw Error();
        this.saveReceiver(receiver, { enabled: settings.enabled, port: boundPort });
      }
      listener.server = server;
      server.activate();
    } catch (error) {
      logFailureDiagnostic('automation', stage, error, {
        receiver,
        port: this.settings(receiver).port,
        cancelled: this.closed,
      });
      await server?.close();
      if (this.closed) return;
      listener.error =
        error instanceof AutomationStorageError
          ? error.message
          : hostText('services.automation.startFailed');
      this.reportFailure(
        error instanceof AutomationStorageError ? 'MCP_SAVE_FAILED' : 'MCP_START_FAILED',
        listener.error,
      );
    } finally {
      listener.starting = false;
      this.options.changed();
    }
  }

  private run<T>(operation: () => Promise<T>): Promise<T> {
    const task = this.loaded.then(operation);
    this.work = task;
    const done = () => {
      this.work = undefined;
      if (this.refreshRequested) this.refreshMcpServer();
    };
    void task.then(done, done);
    return task;
  }

  async initialize() {
    if (this.closed || this.work || this.initialized) return;
    await this.run(async () => {
      await this.migrate();
      for (const receiver of receivers) await this.start(receiver);
      this.initialized = true;
    });
  }

  refreshMcpServer() {
    if (this.closed) return;
    this.refreshRequested = true;
    if (this.work || !this.initialized) return;
    this.refreshRequested = false;
    void this.run(async () => {
      const before = this.mcpSettings;
      const errorBefore = this.deviceError;
      const legacy = this.legacy;
      this.readDevice();
      await this.migrate();
      if (this.deviceError || this.legacy) {
        await this.stop('mcp');
      } else if (errorBefore || legacy || !isDeepStrictEqual(before, this.mcpSettings)) {
        await this.applyReceiverSettings('mcp', before, before.connectionScope);
      }
      if (legacy && !this.legacy) await this.start('codex');
      if (
        errorBefore !== this.deviceError ||
        legacy !== this.legacy ||
        !isDeepStrictEqual(before, this.mcpSettings)
      )
        this.options.changed();
    }).catch(() =>
      this.reportFailure('MCP_SAVE_FAILED', hostText('services.automation.saveFailed')),
    );
  }

  private revoke(receiver: AutomationReceiver) {
    const listener = this.listeners[receiver];
    const lease = listener.lease;
    listener.lease = randomUUID();
    this.clearConnections(listener);
    this.options.authorizationChanged?.(lease);
  }

  private async applyReceiverSettings(
    receiver: AutomationReceiver,
    previous: ReceiverSettings & Partial<Pick<McpServerSettings, 'authentication'>>,
    previousScope = this.mcpSettings.connectionScope,
  ) {
    const next = this.settings(receiver);
    const authenticationChanged =
      receiver === 'mcp' && (previous.authentication ?? 'bearer') !== this.authentication(receiver);
    if ((!next.enabled && previous.enabled) || authenticationChanged) this.revoke(receiver);
    if (
      !next.enabled ||
      next.port !== previous.port ||
      authenticationChanged ||
      (receiver === 'mcp' && previousScope !== this.mcpSettings.connectionScope)
    )
      await this.stop(receiver);
    this.listeners[receiver].error = undefined;
    await this.start(receiver);
  }

  async action(action: AutomationAction): Promise<AutomationReply> {
    if (!action || typeof action !== 'object' || typeof action.kind !== 'string')
      throw Error(hostText('services.automation.invalidOperation'));
    if (action.kind === 'status') {
      await this.loaded;
      return { state: this.state() };
    }
    if (this.work || this.closed) throw Error(hostText('services.automation.busy'));
    const registrationKind =
      action.kind === 'register' ||
      action.kind === 'unregister' ||
      action.kind === 'selectConfig' ||
      action.kind === 'selectName';
    const receiver =
      ('receiver' in action ? action.receiver : undefined) ?? (registrationKind ? 'codex' : 'mcp');
    if (!receivers.includes(receiver) || (registrationKind && !isRegistrationReceiver(receiver)))
      throw Error(hostText('services.automation.invalidOperation'));
    return this.run(async () => {
      if (this.loadError) throw Error(this.loadError);
      if (this.legacy) {
        this.readDevice();
        await this.migrate();
        if (this.legacy) throw Error(this.migrationError || this.deviceError);
        for (const side of receivers) await this.start(side);
      }
      if (
        action.kind === 'selectConfig' ||
        action.kind === 'selectName' ||
        (isRegistrationReceiver(receiver) &&
          (action.kind === 'configure' || action.kind === 'rotateToken'))
      )
        this.registrationConfirmation = undefined;
      let message: string | undefined;
      try {
        if (action.kind === 'register' || action.kind === 'unregister') {
          const registration = this.changeRegistration(action, receiver as ClientRegistrationReceiver);
          if (typeof registration !== 'string')
            return { state: this.state(), registrationConfirmation: registration };
          message = registration;
        } else {
          message = await this.applyAction(action, receiver);
        }
      } catch (error) {
        if (action.kind === 'test') {
          logFailureDiagnostic('automation', 'mcp.connection-test', error, {
            receiver,
            port: this.settings(receiver).port,
            cancelled: this.closed,
          });
          const message = hostText('services.automation.testUnconfirmed');
          this.reportFailure('MCP_CONNECTION_TEST_FAILED', message);
          throw Error(message);
        }
        if (error instanceof AutomationStorageError)
          this.reportFailure('MCP_SAVE_FAILED', error.message);
        // Never echo credentials or raw TOML/JSON in an IPC error.
        if (error instanceof Error && !/Bearer |authorization|token =|"url":/i.test(error.message))
          throw error;
        throw Error(hostText('services.automation.operationFailed'));
      }
      this.options.changed();
      if (message && message !== this.listeners[receiver].error) {
        try {
          this.options.informed?.(message, receiver);
        } catch {
          /* Reporting preserves the result. */
        }
      }
      return { state: this.state(), message };
    });
  }

  private async applyAction(
    action: AutomationAction,
    receiver: AutomationReceiver,
  ): Promise<string | undefined> {
    const settings = this.settings(receiver);
    switch (action.kind) {
      case 'setAuthentication': {
        if (action.authentication !== 'bearer' && action.authentication !== 'none')
          throw Error(hostText('services.automation.invalidAuthentication'));
        const previous = this.mcpSettings;
        if (action.authentication === this.authentication('mcp')) return;
        this.saveDevice({ ...previous, authentication: action.authentication });
        await this.applyReceiverSettings('mcp', previous);
        return this.listeners.mcp.error || hostText('services.automation.authenticationSaved');
      }
      case 'setConnectionScope': {
        if (action.scope !== 'local' && action.scope !== 'network')
          throw Error(hostText('services.automation.invalidScope'));
        const previous = this.mcpSettings;
        if (action.scope === previous.connectionScope) return;
        this.saveDevice({ ...previous, connectionScope: action.scope });
        await this.applyReceiverSettings('mcp', previous, previous.connectionScope);
        return this.listeners.mcp.error || hostText('services.automation.scopeSaved');
      }
      case 'setNetworkHostnames': {
        const names = networkHostnames(action.hostnames);
        if (isDeepStrictEqual(names, this.mcpSettings.networkHostnames)) return;
        this.saveDevice({ ...this.mcpSettings, networkHostnames: names });
        return hostText('services.automation.hostnamesSaved');
      }
      case 'copyToken':
        if (!this.credentials.mcp || !this.options.writeClipboard)
          throw Error(hostText('services.automation.tokenCopyNotReady'));
        try {
          this.options.writeClipboard(this.credentials.mcp.token);
        } catch {
          throw Error(hostText('services.automation.tokenCopyFailed'));
        }
        return hostText('services.automation.tokenCopied');
      case 'copyEndpoint': {
        const state = this.state();
        if (
          !state.running ||
          ![state.endpoint, ...state.networkEndpoints].includes(action.endpoint) ||
          !this.options.writeClipboard
        )
          throw Error(hostText('services.automation.endpointCopyNotReady'));
        try {
          this.options.writeClipboard(action.endpoint);
        } catch {
          throw Error(hostText('services.automation.endpointCopyFailed'));
        }
        return hostText('services.automation.endpointCopied');
      }
      case 'retryStart':
        if (!settings.enabled) throw Error(hostText('services.automation.enableFirst'));
        if (receiver === 'mcp' && this.deviceError) throw Error(this.deviceError);
        await this.start(receiver);
        return this.listeners[receiver].error || hostText('services.automation.running');
      case 'configure': {
        const { enabled, port } = action;
        if (
          typeof enabled !== 'boolean' ||
          !Number.isInteger(port) ||
          port < 0 ||
          port > 65535 ||
          (port > 0 && port < 1024)
        )
          throw Error(hostText('services.automation.invalidPort'));
        if (enabled === settings.enabled && port === settings.port) return;
        if (port && otherReceivers(receiver).some((other) => this.settings(other).port === port))
          throw Error(hostText('services.automation.duplicatePort'));
        this.saveReceiver(receiver, { enabled, port });
        await this.applyReceiverSettings(receiver, settings);
        return this.listeners[receiver].error || hostText('services.automation.configured');
      }
      case 'selectConfig': {
        if (receiver === 'antigravity') {
          const configFile = antigravityConfigPath(action.file);
          if (configFile === this.config.antigravity.configFile) return;
          this.assertRegistrationSelectionEditable('antigravity');
          this.saveLocal({
            ...this.config,
            antigravity: { ...this.config.antigravity, configFile },
          });
          return;
        }
        const configFile = codexConfigPath(action.file);
        if (configFile === this.config.codex.configFile) return;
        this.assertRegistrationSelectionEditable('codex');
        this.saveLocal({
          ...this.config,
          codex: { ...this.config.codex, configFile },
        });
        return;
      }
      case 'selectName': {
        if (receiver === 'antigravity') {
          const serverName = antigravityServerName(action.name);
          if (serverName === this.config.antigravity.serverName) return;
          this.assertRegistrationSelectionEditable('antigravity');
          this.saveLocal({
            ...this.config,
            antigravity: { ...this.config.antigravity, serverName },
          });
          return hostText('services.automation.registrationNameSaved');
        }
        const serverName = codexServerName(action.name);
        if (serverName === this.config.codex.serverName) return;
        this.assertRegistrationSelectionEditable('codex');
        this.saveLocal({
          ...this.config,
          codex: { ...this.config.codex, serverName },
        });
        return hostText('services.automation.registrationNameSaved');
      }
      case 'setModule':
        if (typeof action.enabled !== 'boolean' || !this.options.modules.hasModule(action.moduleId))
          throw Error(hostText('services.automation.unsupportedOperation'));
        if (!this.options.modules.canSetEnabled(action.moduleId, action.enabled))
          throw new AutomationError('API_DISABLED', hostText('settings.mcpToolModules.dependenciesRequired'));
        this.options.settings.saveMcpToolModule(action.moduleId, action.enabled);
        this.options.modules.changed();
        return;
      case 'rotateToken': {
        const previous = this.credentials[receiver];
        if (!previous) throw Error(hostText('services.automation.enableFirst'));
        await this.setCredential(receiver);
        this.revoke(receiver);
        return hostText('services.automation.credentialsRenewed');
      }
      case 'test': {
        if (!this.listeners[receiver].server)
          throw Error(hostText('services.automation.notRunning'));
        const response = await httpFetch('automation', fetch, endpoint(settings.port), {
          method: 'POST',
          signal: AbortSignal.timeout(5000),
          headers: {
            ...(this.authentication(receiver) === 'bearer'
              ? { Authorization: 'Bearer ' + this.credentials[receiver]?.token }
              : {}),
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            'x-appdock-self-test': '1',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: {
              protocolVersion: '2025-06-18',
              capabilities: {},
              clientInfo: { name: 'AppDock connection test', version: '1' },
            },
          }),
        });
        const value: unknown = await response.json();
        if (response.ok) logHttpJsonError('automation', response.status, value);
        const result =
          value && typeof value === 'object' && 'result' in value
            ? (value as { result?: { serverInfo?: unknown } }).result
            : undefined;
        if (!response.ok || !result?.serverInfo)
          throw Error(hostText('services.automation.testFailed'));
        return hostText('services.automation.testSucceeded');
      }
      default:
        throw Error(hostText('services.automation.unsupportedOperation'));
    }
  }

  private changeRegistration(
    action: Extract<AutomationAction, { kind: 'register' | 'unregister' }>,
    receiver: ClientRegistrationReceiver,
  ) {
    const remove = action.kind === 'unregister';
    if (!remove && !this.listeners[receiver].server)
      throw Error(hostText('services.automation.startFirst'));
    if (!this.credentials[receiver])
      throw Error(hostText('services.automation.registrationMissing'));
    if (receiver === 'antigravity') return this.changeAntigravityRegistration(action, remove);
    const { codex } = this.config;
    const file = codex.configFile;
    const block = this.block();
    const ownedHash = codex.owned[file];
    const ownedKey = ownedHash ?? '';
    const pending = this.registrationConfirmation;
    this.registrationConfirmation = undefined;
    let revision: string;
    if (action.confirmationId !== undefined) {
      if (
        !pending ||
        pending.receiver !== 'codex' ||
        pending.id !== action.confirmationId ||
        pending.kind !== action.kind ||
        pending.file !== file ||
        pending.expectedKey !== block ||
        pending.ownedKey !== ownedKey
      )
        throw Error(hostText('services.codexRegistration.settingsChanged'));
      revision = pending.revision;
    } else {
      const preview = previewRegistrationChange(file, this.id, block, ownedHash, remove);
      if (preview.requiresConfirmation) {
        this.registrationConfirmation = {
          id: randomBytes(32).toString('hex'),
          receiver: 'codex',
          kind: action.kind,
          file,
          expectedKey: block,
          ownedKey,
          revision: preview.revision,
        };
        return {
          id: this.registrationConfirmation.id,
          kind: action.kind,
          name: preview.name,
          configFile: file,
        };
      }
      revision = preview.revision;
    }
    const hash = changeRegistration(file, this.id, block, ownedHash, remove, revision);
    const owned = { ...codex.owned };
    if (remove) delete owned[file];
    else owned[file] = hash!;
    this.saveLocal({ ...this.config, codex: { ...codex, owned } });
    return hostText(remove ? 'services.automation.unregistered' : 'services.automation.registered');
  }

  private changeAntigravityRegistration(
    action: Extract<AutomationAction, { kind: 'register' | 'unregister' }>,
    remove: boolean,
  ) {
    const { antigravity } = this.config;
    const file = antigravity.configFile;
    const name = antigravity.serverName;
    const expected = this.antigravityEntry();
    const expectedKey = `${name}:${canonicalEntryHash(expected)}`;
    const ownedEntry = antigravity.owned[file];
    const ownedKey = ownedEntry ? `${ownedEntry.serverName}:${ownedEntry.hash}` : '';
    const pending = this.registrationConfirmation;
    this.registrationConfirmation = undefined;
    let revision: string;
    if (action.confirmationId !== undefined) {
      if (
        !pending ||
        pending.receiver !== 'antigravity' ||
        pending.id !== action.confirmationId ||
        pending.kind !== action.kind ||
        pending.file !== file ||
        pending.expectedKey !== expectedKey ||
        pending.ownedKey !== ownedKey
      )
        throw Error(hostText('services.antigravityRegistration.settingsChanged'));
      revision = pending.revision;
    } else {
      const preview = previewAntigravityRegistrationChange(file, name, expected, ownedEntry, remove);
      if (preview.requiresConfirmation) {
        this.registrationConfirmation = {
          id: randomBytes(32).toString('hex'),
          receiver: 'antigravity',
          kind: action.kind,
          file,
          expectedKey,
          ownedKey,
          revision: preview.revision,
        };
        return {
          id: this.registrationConfirmation.id,
          kind: action.kind,
          name: preview.name,
          configFile: file,
        };
      }
      revision = preview.revision;
    }
    const nextOwned = changeAntigravityRegistration(file, name, expected, ownedEntry, remove, revision);
    const owned = { ...antigravity.owned };
    if (remove) delete owned[file];
    else owned[file] = nextOwned!;
    this.saveLocal({ ...this.config, antigravity: { ...antigravity, owned } });
    return hostText(
      remove
        ? 'services.automation.antigravityUnregistered'
        : 'services.automation.antigravityRegistered',
    );
  }

  async close() {
    this.closed = true;
    await this.loaded;
    await this.work?.catch(() => {});
    await Promise.all(receivers.map((receiver) => this.stop(receiver)));
  }
}
