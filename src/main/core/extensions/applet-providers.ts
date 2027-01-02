import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { hostText, type HostTextKey } from '../../../shared/i18n';
import { jsonObject, validateJson } from '../../../shared/custom-commands';
import {
  ProviderError,
  validateProviderView,
  type ProviderRequest,
  type ProviderSavePlan,
} from '../../../shared/providers';
import { compileCustomType } from '../commands/custom-commands';
import type { ExtensionInstance, ExtensionManager } from './extensions';
import type { SettingsStore } from '../settings/settings';
import type { SettingsAsset } from '../settings/settings';
import type { Settings } from '../../../shared/contracts';
import { appletSecretAsset, appletSecretPath, secretBytes } from '../security/applet-secret-assets';
import { ServiceProviders, type ProviderActor, type ProviderEndpoint } from './service-providers';
import { ProviderJobs, type ProviderJobState } from './provider-jobs';
import { providerCommands } from './provider-commands';
import { ProviderHttp } from './provider-http';
import { auditCall, beginAudit } from '../logging/audit-log';
import { recordSpeechTextEnabled, speakAppletId } from '../logging/log-privacy';
import { OperationIssueError, type OperationIssue } from '../../../shared/operation-issue';

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const settingsContract = (id: string, provider: string) => `appdock.settings/${id}/${provider}`;
const failure = (code: string, key: HostTextKey): never => {
  throw new ProviderError(code, hostText(key));
};

/** Host-owned identity, persistence and lifetime for declarative Applet providers. */
export class AppletProviders {
  readonly services = new ServiceProviders();
  readonly jobs: ProviderJobs;
  readonly http: ProviderHttp;
  private endpoints = new Map<string, ProviderEndpoint>();
  private audits = new Map<string, ReturnType<typeof beginAudit>>();
  constructor(
    private options: {
      manager(): ExtensionManager | undefined;
      generationAiAvailable?(): boolean;
      settings: SettingsStore;
      root: string;
      encryption: import('../../platform/contracts').CredentialCipher;
      fetcher?: typeof fetch;
      changed(): void;
      failed?(id: string, error: unknown): void;
      report?(id: string, event: Record<string, unknown>): void;
    },
  ) {
    this.http = new ProviderHttp(options.fetcher ?? fetch);
    this.jobs = new ProviderJobs(path.join(options.root, 'applet-jobs'), options.encryption);
  }
  private current(e: ExtensionInstance, generation = e.runtimeSession) {
    return (
      !!generation &&
      e.runtimeSession === generation &&
      e.state === 'running' &&
      this.options.manager()?.items.get(e.manifest.id) === e
    );
  }
  reconcile() {
    const instances = this.options.manager()?.items ?? new Map<string, ExtensionInstance>();
    for (const [id, endpoint] of this.endpoints) {
      const e = instances.get(id);
      if (e && this.current(e, endpoint.generation)) continue;
      this.services.remove(id, endpoint.generation);
      this.endpoints.delete(id);
      this.http.stop(id, endpoint.generation);
      for (const [key, audit] of this.audits)
        if (key.startsWith(id + '/' + endpoint.generation + '/')) {
          audit.finish(undefined, { status: 'unknown', stage: 'provider-stopped' });
          this.audits.delete(key);
        }
      void this.jobs
        .stop(id, endpoint.generation)
        .catch((error) => this.options.failed?.(id, error));
    }
    for (const e of instances.values()) {
      if (
        !this.current(e) ||
        this.endpoints.has(e.manifest.id) ||
        !e.manifest.capabilities?.includes('providers')
      )
        continue;
      const generation = e.runtimeSession!;
      const endpoint: ProviderEndpoint = {
        id: e.manifest.id,
        generation,
        available: () => this.current(e, generation),
        services: [
          ...(e.manifest.serviceProviders ?? []),
          ...(e.manifest.settingsProviders ?? []).map((p) => ({
            contract: settingsContract(e.manifest.id, p.id),
            methods: ['snapshot', 'prepare', ...p.actions.map((a) => a.id)],
          })),
        ],
        request: async (request, signal) => {
          const reply = await e.peer!.requestCancellable('provider.request', request, signal);
          if (!jsonObject(reply) || typeof reply.ok !== 'boolean')
            return failure('INVALID_RESPONSE', 'services.providers.invalidResponse');
          if (!reply.ok) {
            const error = reply.error;
            if (
              !jsonObject(error) ||
              typeof error.code !== 'string' ||
              typeof error.message !== 'string'
            )
              return failure('INVALID_RESPONSE', 'services.providers.invalidResponse');
            throw new ProviderError(error.code, error.message);
          }
          validateJson(reply.value);
          return reply.value;
        },
        revoke: (authorization) => {
          if (!e.peer?.closed)
            e.peer?.send({ jsonrpc: '2.0', method: 'provider.revoke', params: { authorization } });
        },
      };
      this.endpoints.set(e.manifest.id, endpoint);
      this.services.register(endpoint);
      void this.jobs
        .recover(e.manifest.id)
        .catch((error) => this.options.failed?.(e.manifest.id, error));
    }
    this.services.reconcile();
  }
  private declaration(e: ExtensionInstance, providerId: unknown) {
    const declaration = e.manifest.settingsProviders?.find((p) => p.id === providerId);
    if (!declaration) return failure('NOT_FOUND', 'services.providers.methodMissing');
    return declaration;
  }
  snapshot(e: ExtensionInstance, providerId: unknown) {
    const p = this.declaration(e, providerId),
      secrets: Record<string, string> = {};
    const directory = path.dirname(appletSecretPath(this.options.root, e.manifest.id, 'probe'));
    if (fs.existsSync(directory))
      for (const name of fs.readdirSync(directory)) {
        if (!name.endsWith('.dat')) continue;
        const key = name.slice(0, -4),
          bytes = secretBytes(appletSecretPath(this.options.root, e.manifest.id, key));
        secrets[key] = digest(bytes);
      }
    const value = this.options.settings.value.extensions[e.manifest.id]?.settings[p.key] ?? null;
    return {
      revision: digest([this.options.settings.revision, value, secrets]),
      value: structuredClone(value),
      secrets,
    };
  }
  async settingsAction(
    id: string,
    providerId: string,
    action: string,
    params: Record<string, unknown>,
    valid: () => boolean,
    signal?: AbortSignal,
  ) {
    this.reconcile();
    const e = this.options.manager()?.items.get(id);
    if (!e) return failure('PROVIDER_UNAVAILABLE', 'services.providers.unavailable');
    const p = this.declaration(e, providerId);
    const declaration = p.actions.find((a) => a.id === action);
    if (!['snapshot', 'prepare'].includes(action) && !declaration)
      return failure('NOT_FOUND', 'services.providers.methodMissing');
    const validate = (schema: Record<string, unknown>, data: unknown) =>
      compileCustomType({
        id: 'provider.action',
        title: 'Provider',
        configVersion: 1,
        configSchema: schema,
        automation: false,
      })(data).valid;
    if (declaration && !validate(declaration.inputSchema, params))
      return failure('INVALID_ARGUMENT', 'services.providers.invalidResponse');
    const generation = e.runtimeSession;
    const invoke = () =>
      this.services.call(
        settingsContract(id, providerId),
        action,
        {
          ...params,
          providerId,
          ...(action === 'snapshot'
            ? { generationAiAvailable: this.options.generationAiAvailable?.() ?? true }
            : {}),
        },
        { owner: 'host', kind: 'host', external: false },
        valid,
        signal,
        declaration?.permission ?? (action === 'prepare' ? 'write' : 'read'),
        () => this.current(e, generation),
      );
    let reply: unknown;
    if (id === speakAppletId && providerId === 'helpers' && action === 'audition.speak') {
      const text = jsonObject(params.values) ? params.values.text : undefined;
      await auditCall(
        {
          source: id,
          name: 'tts.audition',
          speech: {
            text: recordSpeechTextEnabled() && typeof text === 'string' ? text : undefined,
          },
        },
        async () => {
          // The returned dialog contains the original form values.
          reply = await invoke();
        },
      );
    } else reply = await invoke();
    if (declaration && !validate(declaration.outputSchema, reply))
      return failure('INVALID_RESPONSE', 'services.providers.invalidResponse');
    if (action !== 'prepare') validateProviderView(reply, p, action === 'snapshot');
    return reply;
  }
  async prepareSettings(value: Settings, revision: number, valid: () => boolean) {
    this.reconcile();
    this.options.settings.assertRevision(revision);
    const next = structuredClone(value),
      assets: SettingsAsset[] = [];
    for (const e of this.options.manager()?.items.values() ?? [])
      for (const provider of e.manifest.settingsProviders ?? []) {
        const before =
          this.options.settings.value.extensions[e.manifest.id]?.settings[provider.key];
        const after = next.extensions[e.manifest.id]?.settings[provider.key];
        if (JSON.stringify(before) === JSON.stringify(after)) continue;
        const snapshot = this.snapshot(e, provider.id),
          generation = e.runtimeSession;
        const reply = await this.settingsAction(
          e.manifest.id,
          provider.id,
          'prepare',
          { value: after ?? null, expectedRevision: snapshot.revision },
          valid,
        );
        if (
          jsonObject(reply) &&
          jsonObject(reply.issue) &&
          ['validation', 'conflict'].includes(String(reply.issue.kind)) &&
          typeof reply.issue.message === 'string'
        )
          throw new OperationIssueError(reply.issue as unknown as OperationIssue);
        if (
          !valid() ||
          !this.current(e, generation) ||
          this.snapshot(e, provider.id).revision !== snapshot.revision
        )
          return failure('CONFLICT', 'services.settings.changedBeforeSave');
        if (!jsonObject(reply) || !jsonObject(reply.plan) || !Object.hasOwn(reply.plan, 'value'))
          return failure('INVALID_RESPONSE', 'services.providers.invalidResponse');
        validateJson(reply.plan.value);
        const plan = reply.plan as unknown as ProviderSavePlan;
        if (
          plan.secrets !== undefined &&
          (!Array.isArray(plan.secrets) ||
            plan.secrets.some(
              (c) =>
                !jsonObject(c) ||
                typeof c.key !== 'string' ||
                (c.value !== null && typeof c.value !== 'string') ||
                Object.keys(c).some((k) => !['key', 'value'].includes(k)),
            ))
        )
          return failure('INVALID_RESPONSE', 'services.providers.invalidResponse');
        const entry = (next.extensions[e.manifest.id] ??= {
          enabled: this.options.settings.value.extensions[e.manifest.id]?.enabled ?? false,
          settings: {},
        });
        entry.settings[provider.key] = plan.value;
        if (plan.secrets?.length)
          assets.push(
            await appletSecretAsset(
              this.options.root,
              e.manifest.id,
              plan.secrets,
              this.options.encryption.encrypt,
            ),
          );
        if (
          !valid() ||
          !this.current(e, generation) ||
          this.snapshot(e, provider.id).revision !== snapshot.revision
        )
          return failure('CONFLICT', 'services.settings.changedBeforeSave');
      }
    this.options.settings.assertRevision(revision);
    const committed: SettingsAsset[] = [];
    const asset: SettingsAsset | undefined = assets.length
      ? {
          recoveries: assets.flatMap((asset) => asset.recoveries ?? []),
          commit: () => {
            for (const asset of assets) {
              committed.push(asset);
              asset.commit();
            }
          },
          rollback: () => {
            for (const asset of committed.slice().reverse()) asset.rollback();
          },
        }
      : undefined;
    return { value: next, asset };
  }
  private async commit(e: ExtensionInstance, p: Record<string, unknown>) {
    const declaration = this.declaration(e, p.providerId),
      generation = e.runtimeSession!;
    const actor = this.services.permit(
      e.manifest.id,
      generation,
      p.authorization as string,
      'write',
    );
    if (p.expectedRevision !== this.snapshot(e, p.providerId).revision)
      return failure('CONFLICT', 'services.settings.changedBeforeSave');
    if (
      !jsonObject(p.plan) ||
      !Object.hasOwn(p.plan, 'value') ||
      Object.keys(p.plan).some((k) => !['value', 'secrets'].includes(k))
    )
      return failure('INVALID_ARGUMENT', 'services.providers.invalidResponse');
    const plan = p.plan as unknown as ProviderSavePlan;
    validateJson(plan.value);
    if (
      plan.secrets !== undefined &&
      (!Array.isArray(plan.secrets) ||
        plan.secrets.some(
          (c) =>
            !jsonObject(c) ||
            typeof c.key !== 'string' ||
            (c.value !== null && typeof c.value !== 'string') ||
            Object.keys(c).some((k) => !['key', 'value'].includes(k)),
        ))
    )
      return failure('INVALID_ARGUMENT', 'services.providers.invalidResponse');
    if (plan.secrets?.length && actor.external)
      return failure('PRIVATE_SETTING', 'services.providers.privateSetting');
    const revision = this.options.settings.revision;
    const next = structuredClone(this.options.settings.value);
    const entry = (next.extensions[e.manifest.id] ??= { enabled: true, settings: {} });
    entry.settings[declaration.key] = structuredClone(plan.value);
    if (p.dryRun === true) return this.snapshot(e, p.providerId);
    const asset = plan.secrets?.length
      ? await appletSecretAsset(
          this.options.root,
          e.manifest.id,
          plan.secrets,
          this.options.encryption.encrypt,
        )
      : undefined;
    if (asset) {
      this.services.permit(e.manifest.id, generation, p.authorization as string, 'write');
      if (
        !this.current(e, generation) ||
        p.expectedRevision !== this.snapshot(e, p.providerId).revision
      )
        return failure('CONFLICT', 'services.settings.changedBeforeSave');
    }
    this.options.settings.save(next, revision, asset);
    this.options.changed();
    return this.snapshot(e, p.providerId);
  }
  async ownSetting(e: ExtensionInstance, key: string, value: unknown) {
    if (!e.manifest.settingsProviders?.some((p) => p.key === key)) return false;
    const revision = this.options.settings.revision,
      generation = e.runtimeSession;
    const next = structuredClone(this.options.settings.value);
    (next.extensions[e.manifest.id] ??= { enabled: true, settings: {} }).settings[key] = value;
    const prepared = await this.prepareSettings(next, revision, () => this.current(e, generation));
    this.options.settings.save(prepared.value, revision, prepared.asset);
    this.options.changed();
    return true;
  }
  async invoke(e: ExtensionInstance, method: string, params: unknown): Promise<unknown> {
    if (!e.manifest.capabilities?.includes('providers') || !e.runtimeSession || !jsonObject(params))
      return failure('API_DISABLED', 'services.providers.revoked');
    const p = params,
      id = e.manifest.id,
      generation = e.runtimeSession;
    if (method.startsWith('host.providers.http.')) {
      const operation = method.slice('host.providers.http.'.length);
      const authorization =
        operation === 'open' && this.current(e, generation)
          ? this.services.authorizationLifetime(id, generation, String(p.authorization))
          : undefined;
      return this.http.invoke(id, generation, operation, p, authorization);
    }
    if (method === 'host.providers.settings') return this.snapshot(e, p.providerId);
    if (method === 'host.providers.changed') {
      this.options.changed();
      return null;
    }
    if (method === 'host.providers.report') {
      if (!jsonObject(p.event))
        return failure('INVALID_ARGUMENT', 'services.providers.invalidResponse');
      const event = p.event;
      if (event.kind === 'audit') {
        if (
          typeof event.id !== 'string' ||
          typeof event.name !== 'string' ||
          typeof event.authorization !== 'string'
        )
          return failure('INVALID_ARGUMENT', 'services.providers.invalidResponse');
        const key = id + '/' + generation + '/' + event.id;
        if (event.phase === 'start') {
          const actor = this.services.check(id, generation, event.authorization),
            parent = this.services.auditLink(id, generation, event.authorization);
          if (this.audits.has(key)) return null;
          const audit = beginAudit({
            source: id,
            name: event.name,
            parent,
            metadataOnly: true,
            actor: { kind: actor.kind, id: actor.owner, identitySource: 'host-observed' },
            ...(typeof event.jobId === 'string' ? { jobId: event.jobId } : {}),
            ...(typeof event.clientRequestId === 'string'
              ? { clientRequestId: event.clientRequestId }
              : {}),
            ...(jsonObject(event.destination) && typeof event.destination.id === 'string'
              ? {
                  destination: {
                    kind: 'mcp-server',
                    id: event.destination.id,
                    identitySource: 'self-reported' as const,
                  },
                }
              : {}),
          });
          audit.start();
          this.audits.set(key, audit);
        } else if (event.phase === 'finish') {
          const audit = this.audits.get(key);
          this.audits.delete(key);
          audit?.finish(undefined, {
            status:
              typeof event.status === 'string' &&
              ['succeeded', 'failed', 'cancelled', 'unknown'].includes(event.status)
                ? (event.status as 'succeeded' | 'failed' | 'cancelled' | 'unknown')
                : 'unknown',
            ...(typeof event.stage === 'string' ? { stage: event.stage } : {}),
            evidence: { effectVerified: false },
          });
        } else return failure('INVALID_ARGUMENT', 'services.providers.invalidResponse');
        return null;
      }
      this.options.report?.(id, p.event);
      return null;
    }
    if (method === 'host.providers.commands') {
      const declaration = e.manifest.commandCollections?.find((c) => c.id === p.collection);
      if (
        !declaration ||
        p.revision !== this.snapshot(e, declaration.settingsProvider).revision ||
        !Array.isArray(p.commands)
      )
        return failure('CONFLICT', 'services.settings.changedBeforeSave');
      const allowed = new Set(
        providerCommands(e.manifest, this.options.settings.value, false)
          .filter((c) => c.collection?.id === declaration.id)
          .map((c) => c.id),
      );
      const commandEntries = p.commands;
      if (
        commandEntries.length !== allowed.size ||
        commandEntries.some(
          (c) =>
            !jsonObject(c) ||
            typeof c.id !== 'string' ||
            !allowed.has(c.id) ||
            typeof c.available !== 'boolean' ||
            (c.disabledReason !== undefined && typeof c.disabledReason !== 'string') ||
            Object.keys(c).some((k) => !['id', 'available', 'disabledReason'].includes(k)),
        )
      )
        return failure('INVALID_ARGUMENT', 'services.providers.invalidResponse');
      const typedCommands = commandEntries as {
        id: string;
        available: boolean;
        disabledReason?: string;
      }[];
      if (new Set(typedCommands.map((c) => c.id)).size !== allowed.size)
        return failure('INVALID_ARGUMENT', 'services.providers.invalidResponse');
      (e.providerCommands ??= new Map()).set(declaration.id, {
        revision: String(p.revision),
        configuration: JSON.stringify(
          this.options.settings.value.extensions[id]?.settings[declaration.settingKey],
        ),
        commands: new Map(
          typedCommands.map((c) => [
            c.id,
            { available: c.available, disabledReason: c.disabledReason },
          ]),
        ),
      });
      this.options.changed();
      return null;
    }
    if (method === 'host.providers.commit') return this.commit(e, p);
    if (method === 'host.providers.authorize')
      return this.services.check(id, generation, String(p.authorization), p.retain === true);
    if (method === 'host.providers.release') {
      this.services.release(id, generation, String(p.authorization));
      return null;
    }
    if (['host.providers.jobs.retain', 'host.providers.jobs.finish'].includes(method)) {
      this.jobs.assertAuthorization(id, generation, String(p.jobId), String(p.authorization));
      if (method === 'host.providers.jobs.retain') {
        await this.jobs.retain(id, String(p.jobId), p.result);
        return null;
      }
      return this.jobs.finish(
        id,
        String(p.jobId),
        p.state as ProviderJobState,
        p.error === null ? undefined : (p.error as Parameters<ProviderJobs['finish']>[3]),
      );
    }
    const token = String(p.authorization),
      actor = this.services.check(id, generation, token);
    if (method === 'host.providers.jobs.create') {
      this.services.permit(id, generation, token, 'execute');
      if (!jsonObject(p.input)) return failure('INVALID_ARGUMENT', 'services.providers.invalidJob');
      const metadata = await this.jobs.create(
        id,
        generation,
        token,
        actor.owner,
        p.input as Parameters<ProviderJobs['create']>[4],
        () => this.services.permit(id, generation, token, 'execute'),
      );
      this.services.check(id, generation, token, true);
      return metadata;
    }
    const jobId = String(p.jobId);
    if (method === 'host.providers.jobs.get') {
      if (actor.kind !== 'host') this.jobs.assertOwner(id, generation, jobId, actor.owner);
      const result = await this.jobs.result(id, jobId);
      this.services.check(id, generation, token);
      if (actor.kind !== 'host') this.jobs.assertOwner(id, generation, jobId, actor.owner);
      return {
        ...this.jobs.list(id).find((job) => job.jobId === jobId),
        result: result ?? null,
      };
    }
    const original = this.jobs.assertOwner(id, generation, jobId, actor.owner);
    // Worker mutations must retain the authorization under which that job was accepted.
    if (original.authorization !== token)
      return failure('API_DISABLED', 'services.providers.revoked');
    switch (method) {
      case 'host.providers.jobs.sent':
        this.jobs.sent(id, jobId);
        break;
      default:
        return failure('NOT_FOUND', 'services.providers.methodMissing');
    }
    return null;
  }
  close() {
    this.services.close();
    this.http.close();
  }
  command(id: string) {
    const manager = this.options.manager();
    if (!manager) return undefined;
    for (const e of manager.items.values()) {
      if (!e.manifest.commandCollections?.length || !id.startsWith(e.manifest.id + '.')) continue;
      const command = manager.commandCatalog(e).find((c) => c.id === id && c.collection);
      if (command) return { e, command };
    }
    return undefined;
  }
  async executeCommand(
    id: string,
    actor: ProviderActor,
    valid: () => boolean,
    signal?: AbortSignal,
  ) {
    this.reconcile();
    const found = this.command(id);
    if (
      !found?.command.collection ||
      !found.command.available ||
      (actor.kind !== 'host' && !found.command.automation)
    )
      return failure('COMMAND_UNAVAILABLE', 'services.providers.unavailable');
    const { e, command } = found,
      generation = e.runtimeSession!,
      collection = command.collection!;
    const result = await this.services.call(
      collection.serviceContract,
      'commands.execute',
      { id },
      actor,
      () => valid() && this.current(e, generation) && this.command(id)?.command.available === true,
      signal,
      'execute',
    );
    if (command.completion === 'accepted') {
      if (
        !jsonObject(result) ||
        result.completion !== 'accepted' ||
        typeof result.jobId !== 'string'
      )
        return failure('INVALID_RESPONSE', 'services.providers.invalidResponse');
      this.jobs.assertOwner(e.manifest.id, generation, result.jobId, actor.owner);
    }
    return jsonObject(result) ? result : { value: result };
  }
}
