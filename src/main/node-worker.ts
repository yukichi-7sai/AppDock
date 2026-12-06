import { hostText } from '../shared/i18n';
import { isAppletAudioKind, type AppletAudioKind } from '../shared/audio-formats';
import { OperationIssueError, throwOperationIssue } from '../shared/operation-issue';
import { configureHostLanguage } from './core/host-translation-source';
import { effectiveHostLanguage } from '../shared/host-language';
import { refreshTranslationMetadata } from '../shared/translation-metadata';
import {
  appletText,
  type AppletLocalizationSnapshot,
  type AppletLocalizationApi,
} from '../shared/applet-localization';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createAppDockClient, type AppDockClient } from '../shared/appdock-api';
import { JsonLinePeer } from './core/rpc';
import type { ProviderHostApi, ProviderRequest } from '../shared/providers';
import { ProviderError } from '../shared/providers';
import { webAccountReader, type AccountRead } from './core/web-account-read';
import type { Command, TrayItem, SettingOption } from '../shared/contracts';
refreshTranslationMetadata(effectiveHostLanguage());
export interface NodeCommandInvocation {
  signal: AbortSignal;
  session?: string;
  window?: string;
  source?: string;
}
type Handler = (invocation?: NodeCommandInvocation) => unknown | Promise<unknown>;
const execution = new AsyncLocalStorage<{ id?: string; invocation: NodeCommandInvocation }>();
const activeCommands = new Map<string, { session?: string; controller: AbortController }>();
const cancelledSessions = new Set<string>();
export interface NodeExtensionContext {
  inputPalette: {
    open(
      request: import('../shared/input-palette').InputPaletteRequest,
    ): Promise<{ accepted: true }>;
    openPopup(
      request: import('../shared/input-palette').InputPopupRequest,
    ): Promise<{ accepted: true }>;
    openClipboardSettings(): Promise<{ accepted: true }>;
  };
  providers: ProviderHostApi;
  localization: AppletLocalizationApi;
  registeredImages: {
    copyToCache(
      image: import('../shared/registered-images').RegisteredImageRef,
      variant?: 'original' | 'thumbnail',
    ): Promise<string>;
  };
  customCommands: {
    register(
      typeId: string,
      handler: (
        config: Record<string, unknown>,
        invocation: NodeCommandInvocation,
      ) => Promise<Record<string, unknown> | void>,
    ): Promise<void>;
  };
  ribbon: {
    setBadge(
      target: import('../shared/ribbon').RibbonBadgeTarget,
      badge: import('../shared/ribbon').RibbonBadge,
    ): Promise<unknown>;
  };

  appdock: AppDockClient;
  pages: {
    open(id: string): Promise<unknown>;
    openItem(id: string): Promise<unknown>;
    hide(id: string): Promise<unknown>;
    dispose(id: string): Promise<unknown>;
    notifyChanged(id: string): Promise<{ accepted: true; delivered: boolean }>;
    registerImages(
      id: string,
      files: import('./core/page-images').PageImageFile[],
    ): Promise<{ images: import('./core/page-images').PageImageReference[] }>;
    releaseImages(id: string, imageIds: string[]): Promise<unknown>;
    list(): Promise<{
      revision: number;
      pages: import('../shared/dynamic-pages').DynamicPageDefinition[];
    }>;
    replace(
      pages: Omit<import('../shared/dynamic-pages').DynamicPageDefinition, 'openCommand'>[],
      expectedRevision: number,
    ): Promise<{ revision: number }>;
  };
  images: { normalize(bytes: number[]): Promise<string> };
  webAccounts: {
    start(): Promise<unknown>;
    open(): Promise<unknown>;
    cycle(direction: 1 | -1): Promise<unknown>;
    navigate(action: 'back' | 'forward' | 'reload' | 'inbox'): Promise<unknown>;
    read(): Promise<AccountRead>;
    report(id: string, status: string, attention: boolean, data?: unknown): Promise<unknown>;
  };
  commands: {
    register(
      id: string,
      title: string,
      handler: Handler,
      metadata?: Pick<Command, 'description' | 'category' | 'defaults'>,
    ): void;
  };
  tray: { add(title: string, command: string): void; attention(active: boolean): Promise<unknown> };
  audio: { play(file?: string, options?: { kind?: AppletAudioKind }): Promise<unknown> };
  settings: {
    get<T>(key: string, fallback: T): T;
    set(key: string, value: unknown): Promise<unknown>;
    replaceList(
      key: string,
      value: Record<string, unknown>[],
      before: Record<string, unknown>[],
    ): Promise<unknown>;
    onChanged(handler: Handler): () => void;
    setOptions(key: string, options: SettingOption[]): Promise<unknown>;
  };
  notifications: {
    publish(
      input: import('../shared/notification-types').TypedNotificationInput,
    ): Promise<import('../shared/notification-types').NotificationPublishResult>;
    getPolicy(typeId: string): Promise<import('../shared/notification-types').NotificationPolicy>;
    end(notificationId: string, status?: 'resolved' | 'withdrawn'): Promise<unknown>;
    onChanged(handler: Handler): () => void;
  };
  ui: {
    openDetails(): Promise<unknown>;
    openSettings(): Promise<unknown>;
    getImageDirectory(): Promise<string>;
    pickFile(kind: 'json' | 'wav' | 'csv'): Promise<string | null>;
    pickSaveFile(kind: 'csv'): Promise<string | null>;
  };
  browser: { open(url: string): Promise<unknown> };
  log: {
    debug(message: string): Promise<unknown>;
    info(message: string): Promise<unknown>;
    error(message: string): Promise<unknown>;
  };
  scheduler: { every(milliseconds: number, callback: Handler): () => void };
  cache: import('../shared/applet-cache').AppletCacheApi;
  storage: {
    files: import('../shared/storage-files').StorageFilesApi;
    get(key: string, scope?: 'device' | 'shared' | 'memory'): Promise<unknown>;
    set(key: string, value: unknown, scope?: 'device' | 'shared' | 'memory'): Promise<unknown>;
  };
  uiState: {
    get<T = unknown>(
      key: string,
    ): Promise<import('../shared/applet-ui-state').AppletUiStateSnapshot<T>>;
    set(key: string, value: unknown, expectedRevision: string): Promise<{ revision: string }>;
  };
  secrets: {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<unknown>;
    delete(key: string): Promise<unknown>;
  };
}
export interface NodeExtension {
  activate(context: NodeExtensionContext): Promise<void>;
  deactivate?(): Promise<void>;
  onPageAction?(actionId: string, input: Record<string, unknown>, pageId: string): Promise<unknown>;
  onPageFileRemoved?(pageId: string, file: string): Promise<void>;
  onProviderRequest?(request: ProviderRequest, signal: AbortSignal): Promise<unknown>;
  onProviderRevoked?(authorization: string): void;
  onMcpTool?(
    request: import('../shared/mcp-tool-modules').AppletMcpToolRequest,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>>;
}
const errorCode = (error: unknown, fallback: string) =>
  error &&
  typeof error === 'object' &&
  'code' in error &&
  typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : fallback;
const activeProviders = new Map<string, AbortController>();
async function providerHost<T = unknown>(
  method: string,
  params: Record<string, unknown>,
): Promise<T> {
  const reply = await peer.requestCancellable<{
    ok?: boolean;
    value?: T;
    error?: { code?: string; message?: string };
  }>('host.providers.' + method, params, new AbortController().signal);
  if (!reply?.ok)
    throw new ProviderError(
      reply?.error?.code ?? 'INVALID_RESPONSE',
      reply?.error?.message ?? hostText('services.providers.invalidResponse'),
    );
  return reply.value as T;
}
const commands: (Command & { handler: Handler })[] = [];
const customHandlers = new Map<
  string,
  (
    config: Record<string, unknown>,
    invocation: NodeCommandInvocation,
  ) => Promise<Record<string, unknown> | void>
>();
const tray: TrayItem[] = [];
const disposables: (() => void)[] = [];
let configuration: Record<string, unknown> = {};
let extension: NodeExtension;
const settingsHandlers = new Set<Handler>();
const pendingSettingsHandlers = new Set<Handler>();
let receivedSettings = JSON.stringify(configuration);
let settingsDispatch = Promise.resolve();
const storageScopeHandlers = new Set<(scope: 'shared' | 'device') => unknown | Promise<unknown>>();
const notificationHandlers = new Set<Handler>();
const localizationHandlers = new Set<() => unknown | Promise<unknown>>();
let localization: AppletLocalizationSnapshot = {
  language: effectiveHostLanguage(),
  defaultLanguage: 'ja',
  messages: {},
};
const peer = new JsonLinePeer(process.stdin, process.stdout, async (method, rawParams) => {
  const p = (
    rawParams && typeof rawParams === 'object' && !Array.isArray(rawParams) ? rawParams : {}
  ) as Record<string, unknown>;
  switch (method) {
    case 'mcpTool.execute': {
      if (!extension.onMcpTool) throw Error(hostText('services.providers.methodMissing'));
      const req = p as unknown as import('../shared/mcp-tool-modules').AppletMcpToolRequest;
      const controller = new AbortController();
      activeCommands.set(req.executionId, { session: req.executionId, controller });
      try {
        if (cancelledSessions.has(req.executionId)) controller.abort();
        const value = await execution.run(
          { id: req.executionId, invocation: { signal: controller.signal } },
          () => extension.onMcpTool!(req, controller.signal),
        );
        return { ok: true, value };
      } catch (error) {
        return {
          ok: false,
          error: {
            code: errorCode(error, 'INTERNAL_ERROR'),
          },
        };
      } finally {
        activeCommands.delete(req.executionId);
      }
    }
    case 'provider.request': {
      const req = p as unknown as ProviderRequest;
      const controller = new AbortController();
      activeProviders.set(req.authorization, controller);
      try {
        if (!extension.onProviderRequest)
          throw new ProviderError('NOT_FOUND', hostText('services.providers.methodMissing'));
        return {
          ok: true,
          value: (await extension.onProviderRequest(req, controller.signal)) ?? null,
        };
      } catch (error) {
        if (error instanceof OperationIssueError)
          return { ok: true, value: { issue: error.issue } };
        return {
          ok: false,
          error: {
            code: error instanceof ProviderError ? error.code : errorCode(error, 'PROVIDER_FAILED'),
            message:
              error instanceof Error
                ? error.message
                : hostText('services.providers.invalidResponse'),
          },
        };
      } finally {
        activeProviders.delete(req.authorization);
      }
    }
    case 'provider.revoke': {
      const authorization = String(p.authorization);
      activeProviders.get(authorization)?.abort();
      extension.onProviderRevoked?.(authorization);
      return null;
    }
    case 'localization.changed': {
      localization = p as unknown as AppletLocalizationSnapshot;
      for (const handler of localizationHandlers) await handler();
      return null;
    }
    case 'host.language.changed': {
      const language = effectiveHostLanguage(
        typeof p.language === 'string' ? p.language : undefined,
      );
      configureHostLanguage(() => language);
      refreshTranslationMetadata(language);
      return null;
    }
    case 'activate': {
      configuration = (p.settings ?? {}) as Record<string, unknown>;
      receivedSettings = JSON.stringify(configuration);
      if (p.localization) localization = p.localization as AppletLocalizationSnapshot;
      extension = require(process.argv[2]) as NodeExtension;
      const context: NodeExtensionContext = {
        providers: {
          http: {
            open: (id, url, init, authorization) =>
              providerHost('http.open', { id, url, init, authorization }),
            read: (id) => providerHost('http.read', { id }),
            cancel: (id) => providerHost('http.cancel', { id }),
          },
          settings: (providerId) => providerHost('settings', { providerId }),
          commit: (providerId, expectedRevision, plan, authorization, dryRun) =>
            providerHost('commit', { providerId, expectedRevision, plan, authorization, dryRun }),
          authorize: (authorization, retain) =>
            providerHost('authorize', { authorization, retain }),
          release: (authorization) => providerHost('release', { authorization }),
          changed: () => providerHost('changed', {}),
          report: (event) => providerHost('report', { event }),
          commands: (collection, revision, commands) =>
            providerHost('commands', { collection, revision, commands }),
          jobs: {
            create: (authorization, input) => providerHost('jobs.create', { authorization, input }),
            sent: (jobId, authorization) => providerHost('jobs.sent', { jobId, authorization }),
            retain: (jobId, result, authorization) =>
              providerHost('jobs.retain', { jobId, result, authorization }),
            finish: (jobId, state, error, authorization) =>
              providerHost('jobs.finish', { jobId, state, error, authorization }),
            get: (jobId, authorization) => providerHost('jobs.get', { jobId, authorization }),
          },
        },
        localization: {
          get language() {
            return localization.language;
          },
          snapshot: () => structuredClone(localization),
          t: (key, values) => appletText(localization, key, values),
          onChanged: (callback) => {
            localizationHandlers.add(callback);
            return () => {
              localizationHandlers.delete(callback);
            };
          },
        },
        customCommands: {
          register: async (typeId, handler) => {
            if (customHandlers.has(typeId) || typeof handler !== 'function')
              throw Error('Invalid custom handler');
            customHandlers.set(typeId, handler);
            try {
              await peer.request('host.customCommands.register', { typeId });
            } catch (error) {
              customHandlers.delete(typeId);
              throw error;
            }
          },
        },

        appdock: createAppDockClient((method, params) =>
          peer.requestCancellable(
            method,
            {
              ...(params as object),
              ...(execution.getStore()?.id ? { executionId: execution.getStore()!.id } : {}),
            },
            execution.getStore()?.invocation.signal ?? new AbortController().signal,
          ),
        ),
        registeredImages: {
          copyToCache: (image, variant = 'original') =>
            peer.request('host.registeredImages.copyToCache', {
              image,
              variant,
            }) as Promise<string>,
        },
        pages: {
          // Image bytes remain outside page state and ordinary settings messages.
          open: (id) => peer.request('host.pages.open', { id }),
          openItem: (id) => peer.request('host.pages.openItem', { id }),
          hide: (id) => peer.request('host.pages.hide', { id }),
          dispose: (id) => peer.request('host.pages.dispose', { id }),
          notifyChanged: (id) =>
            peer.request('host.pages.changed', { id }) as Promise<{
              accepted: true;
              delivered: boolean;
            }>,
          registerImages: (id, files) =>
            peer.request('host.pages.images.register', { id, files }) as Promise<{
              images: import('./core/page-images').PageImageReference[];
            }>,
          releaseImages: (id, imageIds) =>
            peer.request('host.pages.images.release', { id, imageIds }),
          list: () =>
            peer.request('host.pages.list', {}) as ReturnType<
              NodeExtensionContext['pages']['list']
            >,
          replace: (pages, expectedRevision) =>
            peer.request('host.pages.replace', { pages, expectedRevision }) as Promise<{
              revision: number;
            }>,
        },
        images: {
          normalize: (bytes) => peer.request('host.images.normalize', { bytes }) as Promise<string>,
        },
        ribbon: {
          setBadge: (target, badge) => peer.request('host.ribbon.setBadge', { target, badge }),
        },
        webAccounts: {
          start: () => peer.request('host.webAccounts.start', {}),
          open: () => peer.request('host.webAccounts.open', {}),
          cycle: (direction) => peer.request('host.webAccounts.cycle', { direction }),
          navigate: (action) => peer.request('host.webAccounts.navigate', { action }),
          read: webAccountReader(
            (query) =>
              peer.request('host.webAccounts.readPart', query) as ReturnType<
                Parameters<typeof webAccountReader>[0]
              >,
          ),
          report: (id, status, attention, data) =>
            peer.request('host.webAccounts.report', { id, status, attention, data }),
        },
        commands: {
          register: (id, title, handler, metadata) => {
            if (commands.some((c) => c.id === id)) throw new Error('Duplicate command');
            commands.push({
              id,
              title,
              handler,
              ...(metadata?.description !== undefined ? { description: metadata.description } : {}),
              ...(metadata?.category !== undefined ? { category: metadata.category } : {}),
              ...(metadata?.defaults !== undefined
                ? { defaults: structuredClone(metadata.defaults) }
                : {}),
            });
          },
        },
        tray: {
          add: (title, command) => tray.push({ title, command }),
          attention: (active) => peer.request('host.tray.attention', { active }),
        },
        audio: {
          async play(file = '', options) {
            if (
              options !== undefined &&
              (!options ||
                typeof options !== 'object' ||
                Array.isArray(options) ||
                (options.kind !== undefined && !isAppletAudioKind(options.kind)))
            )
              throw Error(hostText('services.hostApi.audioKind'));
            return peer.request('host.audio.play', { file, kind: options?.kind });
          },
        },
        inputPalette: {
          open: (request) =>
            peer.requestCancellable<{ accepted: true }>(
              'host.inputPalette.open',
              { request, executionId: execution.getStore()?.id },
              execution.getStore()?.invocation.signal ?? new AbortController().signal,
            ),
          openPopup: (request) => {
            const current = execution.getStore();
            return peer.requestCancellable<{ accepted: true }>(
              'host.inputPalette.openPopup',
              { request, executionId: current?.id },
              current?.invocation.signal ?? new AbortController().signal,
            );
          },
          openClipboardSettings: () =>
            peer.request<{ accepted: true }>('host.inputPalette.openClipboardSettings', {}),
        },
        settings: {
          get: (key, fallback) => (configuration[key] ?? fallback) as typeof fallback,
          set: async (key, value) => {
            await peer.request('host.settings.set', { key, value });
            configuration = { ...configuration, [key]: value };
          },
          replaceList: async (key, value, before) => {
            throwOperationIssue(
              await peer.request<void | import('../shared/operation-issue').OperationIssueResponse>(
                'host.settings.replaceList',
                { key, value, before },
              ),
            );
            configuration = { ...configuration, [key]: value };
          },
          onChanged: (handler) => {
            settingsHandlers.add(handler);
            const dispose = () => {
              settingsHandlers.delete(handler);
              pendingSettingsHandlers.delete(handler);
            };
            disposables.push(dispose);
            return dispose;
          },
          setOptions: (key, options) => peer.request('host.settings.options', { key, options }),
        },
        ui: {
          openDetails: () => peer.request('host.ui.openDetails', {}),
          openSettings: () => peer.request('host.ui.openSettings', {}),
          pickFile: (kind) =>
            kind === 'csv'
              ? peer.requestCancellable<string | null>(
                  'host.ui.pickFile',
                  { kind },
                  new AbortController().signal,
                )
              : peer.request<string | null>('host.ui.pickFile', { kind }, 300000),
          pickSaveFile: (kind) =>
            peer.requestCancellable<string | null>(
              'host.ui.pickSaveFile',
              { kind },
              new AbortController().signal,
            ),
          getImageDirectory: () => peer.request<string>('host.ui.imageDirectory', {}),
        },
        notifications: {
          publish: (input) =>
            peer.request<import('../shared/notification-types').NotificationPublishResult>(
              'host.notifications.publish',
              input,
            ),
          getPolicy: (typeId) =>
            peer.request<import('../shared/notification-types').NotificationPolicy>(
              'host.notifications.policy',
              { typeId },
            ),
          end: (notificationId, status = 'resolved') =>
            peer.request('host.notifications.end', { notificationId, status }),
          onChanged: (handler) => {
            notificationHandlers.add(handler);
            const stop = () => {
              notificationHandlers.delete(handler);
            };
            disposables.push(stop);
            return stop;
          },
        },
        browser: { open: (url) => peer.request('host.browser.open', { url }) },
        log: {
          debug: (message) => peer.request('host.log', { level: 'debug', message }),
          info: (message) => peer.request('host.log', { level: 'info', message }),
          error: (message) => peer.request('host.log', { level: 'error', message }),
        },
        cache: {
          getMany: (params, signal) =>
            signal
              ? peer.requestCancellable('host.cache.getMany', params, signal)
              : peer.request('host.cache.getMany', params),
          setMany: (params, signal) =>
            signal
              ? peer.requestCancellable('host.cache.setMany', params, signal)
              : peer.request('host.cache.setMany', params),
        },
        storage: {
          files: {
            readText: (name, scope) =>
              peer.requestCancellable<
                Awaited<ReturnType<import('../shared/storage-files').StorageFilesApi['readText']>>
              >('host.storage.files.readText', { name, scope }, new AbortController().signal),
            writeText: (name, text, expectedRevision, scope) =>
              peer.requestCancellable<
                Awaited<ReturnType<import('../shared/storage-files').StorageFilesApi['writeText']>>
              >(
                'host.storage.files.writeText',
                { name, text, expectedRevision, scope },
                new AbortController().signal,
              ),
            delete: (name, expectedRevision, scope) =>
              peer.requestCancellable<
                Awaited<ReturnType<import('../shared/storage-files').StorageFilesApi['delete']>>
              >(
                'host.storage.files.delete',
                { name, expectedRevision, scope },
                new AbortController().signal,
              ),
            onScopeChanged: (handler) => {
              storageScopeHandlers.add(handler);
              const stop = () => {
                storageScopeHandlers.delete(handler);
              };
              disposables.push(stop);
              return stop;
            },
          },
          get: (key, scope) => peer.request('host.storage.get', { key, scope }),
          set: (key, value, scope) => peer.request('host.storage.set', { key, value, scope }),
        },
        uiState: {
          get: <T = unknown>(key: string) =>
            peer.request<import('../shared/applet-ui-state').AppletUiStateSnapshot<T>>(
              'host.uiState.get',
              { key },
            ),
          set: (key, value, expectedRevision) =>
            peer.request<{ revision: string }>('host.uiState.set', {
              key,
              value,
              expectedRevision,
            }),
        },
        secrets: {
          get: (key) => peer.request<string | null>('host.secrets.get', { key }),
          set: (key, value) => peer.request('host.secrets.set', { key, value }),
          delete: (key) => peer.request('host.secrets.delete', { key }),
        },
        scheduler: {
          every: (ms, callback) => {
            if (!Number.isFinite(ms) || ms < 1000)
              throw new Error('Scheduler interval must be >= 1000 ms');
            let busy = false;
            const timer = setInterval(async () => {
              if (busy) return;
              busy = true;
              try {
                await callback();
              } catch (e) {
                console.error(e);
              } finally {
                busy = false;
              }
            }, ms);
            const dispose = () => clearInterval(timer);
            disposables.push(dispose);
            return dispose;
          },
        },
      };
      await extension.activate(context);
      return { commands: commands.map(({ handler: _handler, ...command }) => command), tray };
    }
    case 'customCommand.execute':
    case 'command.execute': {
      const req = p as {
        id?: string;
        typeId?: string;
        executionId?: string;
        config?: Record<string, unknown>;
        invocation?: Omit<NodeCommandInvocation, 'signal'>;
      };
      const custom =
        method === 'customCommand.execute' && typeof req.typeId === 'string'
          ? customHandlers.get(req.typeId)
          : undefined;
      const cmd = commands.find((c) => c.id === req.id);
      if (!cmd && !custom) throw new Error('Unknown command');
      const controller = new AbortController();
      const session = req.invocation?.session;
      const key = req.executionId ?? session ?? String(Math.random());
      activeCommands.set(key, { session, controller });
      if (session && cancelledSessions.has(session)) controller.abort();
      const invocation: NodeCommandInvocation = { ...req.invocation, signal: controller.signal };
      try {
        return await execution.run({ id: req.executionId, invocation }, () =>
          custom ? custom(req.config ?? {}, invocation) : cmd!.handler(invocation),
        );
      } finally {
        activeCommands.delete(key);
      }
    }
    case 'customCommand.cancel':
      if (typeof p.executionId === 'string') activeCommands.get(p.executionId)?.controller.abort();
      return null;
    case 'command.cancel': {
      if (typeof p.session === 'string') {
        cancelledSessions.add(p.session);
        if (cancelledSessions.size > 256)
          cancelledSessions.delete(cancelledSessions.values().next().value!);
        // The host independently cancels pending native input using its trusted context.
        for (const entry of activeCommands.values())
          if (entry.session === p.session) entry.controller.abort();
      }
      return null;
    }
    case 'page.action':
      if (!extension?.onPageAction)
        throw Error(hostText('services.nodeWorker.pageActionUnsupported'));
      return extension.onPageAction(
        String(p.id),
        (p.input ?? {}) as Record<string, unknown>,
        String(p.pageId),
      );
    case 'page.fileRemoved':
      await extension?.onPageFileRemoved?.(String(p.pageId), String(p.file));
      return null;
    case 'notifications.changed':
      for (const handler of notificationHandlers) await handler();
      return null;
    case 'storage.scopeChanged':
      for (const handler of storageScopeHandlers) await handler(p.scope as 'shared' | 'device');
      return null;
    case 'settings.changed': {
      // A retry can overlap a slow handler after the host stopped waiting.
      // Deliver snapshots in order, and retry only handlers that did not finish.
      const delivery = settingsDispatch.then(async () => {
        const json = JSON.stringify(p);
        configuration = p;
        if (json !== receivedSettings) {
          receivedSettings = json;
          pendingSettingsHandlers.clear();
          for (const handler of settingsHandlers) pendingSettingsHandlers.add(handler);
        }
        const failures: unknown[] = [];
        for (const handler of [...pendingSettingsHandlers]) {
          if (!pendingSettingsHandlers.has(handler)) continue;
          try {
            await handler();
            pendingSettingsHandlers.delete(handler);
          } catch (error) {
            failures.push(error);
          }
        }
        if (failures.length) throw failures[0];
      });
      settingsDispatch = delivery.catch(() => {});
      await delivery;
      return null;
    }
    case 'deactivate':
      localizationHandlers.clear();
      for (const entry of activeCommands.values()) entry.controller.abort();
      disposables.forEach((d) => d());
      await extension?.deactivate?.();
      setImmediate(() => process.exit(0));
      return null;
    default:
      throw new Error(`Unknown method: ${method}`);
  }
});
peer.requestIdentity = () => execution.getStore()?.id;
// stdout is reserved for the wire protocol.
console.log = console.error;
peer.on('closed', () => {
  disposables.forEach((d) => d());
  process.exit(0);
});
peer.on('protocolError', (e) => console.error(e));
