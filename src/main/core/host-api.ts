import { settingSoundReference } from '../../shared/setting-assets';
import { isAppletAudioKind, validLocalAudioPath } from '../../shared/audio-formats';
import { hostText } from '../../shared/i18n';
import { captureOperationIssue } from '../../shared/operation-issue';
import os from 'node:os';
import {
  safeAppletSecretFile,
  safeAppletStorageFile,
  validStorageKey,
} from './applet-storage';
import { MemoryStorage } from './memory-storage';
import { AppletUiState } from './applet-ui-state';
import { StorageFiles } from './storage-files';
import { appletCacheBatch } from './applet-kv-cache';
import type { TypedNotifications } from './typed-notifications';
import { SettingsCommands } from './settings-commands';
import fs from 'node:fs';
import path from 'node:path';
import { imageDirectory } from './applet-image-cache';
import { safeStorage, shell, dialog, nativeTheme, nativeImage } from 'electron';
import { queueSound } from './sounds';
import type { ExtensionInstance } from './extensions';
import type { SettingsStore } from './settings';
import { atomicWrite, isObject } from './settings';
import { parseSettingOptions, validateSettingValue } from '../../shared/setting-definitions';
import { parseExtensionCommands } from '../../shared/extension-commands';
import {
  generatedSettingCommands,
  validateSettingCommandIds,
} from '../../shared/settings-commands';
import { getWebAccounts } from './web-accounts';
import { safePageShortcut } from '../../shared/keybindings';
import { pathToFileURL } from 'node:url';
import { contained } from './extensions';
import { pageKey } from '../../shared/applet-pages';
import { openLocalPage, pageHostShortcut } from './applet-pages';
import { disposeAppletPage, hideAppletPage, updateAppletPage } from './applet-pages';
import {
  localPageImages,
  localPageSources,
  localPageVisible,
  notifyAppletPage,
  notifyAppletPages,
} from './applet-pages';
import { parseDynamicPages } from '../../shared/dynamic-pages';
import { appletTranslations } from './applet-localization';
import { auditCall, auditEntity } from './audit-log';
import {
  parseInputPaletteRequest,
  parseInputPopupRequest,
  type InputPaletteRequest,
  type InputPopupRequest,
} from '../../shared/input-palette';
function browserHttpsUrl(value: unknown): string {
  const url = typeof value === 'string' && URL.canParse(value) ? new URL(value) : undefined;
  if (!url || url.protocol !== 'https:' || url.username || url.password)
    throw new Error(hostText('services.hostApi.browserUrl'));
  return url.href;
}

export function createHostApi(
  settings: SettingsStore,
  dataRoot: string,
  log: (level: string, source: string, message: string) => void,
  changed: () => void,
  commandsChanged: () => void = changed,
  executeCommand: (id: string) => Promise<unknown> = async () => {},
  assetRoot = path.join(dataRoot, 'registered-assets'),
  appdockCall?: (e: ExtensionInstance, request: unknown) => Promise<unknown>,
  settingsCommands = new SettingsCommands({
    settings,
    applets: () => [],
    save: (value, revision) => settings.save(value, revision),
  }),
  typedNotifications?: () => TypedNotifications | undefined,
  collectionHost?: () => import('./page-collections').PageCollectionManager,
  ribbonBadges?: import('./ribbon-badges').RibbonBadges,
  sharedDataRoot = path.join(dataRoot, 'shared'),
  customCommands?: import('./custom-commands').CustomCommandService,
  pageUi?: {
    openDetails(id: string): Promise<unknown>;
    openSettings?(id: string): Promise<unknown>;
    failed?(id: string): void;
  },
  imageAssets?: import('./setting-image-assets').SettingImageAssets,
  storageMachine = os.hostname(),
  assistance?: import('./file-watch-assistance').FileWatchAssistance,
  soundAssets?: import('./setting-sound-assets').SettingSoundAccess,
  providers?: import('./applet-providers').AppletProviders,
  inputPalettes?: {
    open(
      e: ExtensionInstance,
      request: InputPaletteRequest | InputPopupRequest,
      executionId: string,
    ): Promise<unknown>;
    openClipboardSettings(): Promise<void>;
  },
  kvCache?: import('./kv-cache').KvCache,
) {
  const uiState = new AppletUiState(settings);
  const storageFiles = new StorageFiles(sharedDataRoot, storageMachine);
  const invoke = async (
    e: ExtensionInstance,
    method: string,
    params: unknown,
    localPage = false,
    presentation?: import('./applet-pages').PageOpenOptions,
  ): Promise<unknown> => {
    if (!isObject(params)) throw new Error(hostText('services.hostApi.argumentObject'));
    const p = params;
    const id = e.manifest.id;
    if (method.startsWith('host.providers.')) {
      try {
        const delivery = ['host.providers.jobs.retain', 'host.providers.jobs.finish'].includes(
          method,
        );
        if (!providers || (['stopped', 'stopping', 'error'].includes(e.state) && !delivery))
          throw Error(hostText('services.hostApi.stopped'));
        return { ok: true, value: (await providers.invoke(e, method, p)) ?? null };
      } catch (error) {
        return {
          ok: false,
          error: {
            code:
              error &&
              typeof error === 'object' &&
              'code' in error &&
              typeof (error as { code?: unknown }).code === 'string'
                ? (error as { code: string }).code
                : 'PROVIDER_FAILED',
            message:
              error instanceof Error
                ? error.message
                : hostText('services.providers.invalidResponse'),
          },
        };
      }
    }
    const stoppingLog = e.state === 'stopping' && method === 'host.log';
    if (['stopped', 'stopping', 'error'].includes(e.state) && !stoppingLog)
      throw new Error(hostText('services.hostApi.stopped'));
    const requireCapability = (cap: string) => {
      if (!e.manifest.capabilities?.includes(cap))
        throw new Error(
          hostText('services.hostApi.capabilityRequired', { capability: String(cap) }),
        );
    };
    const key = () => {
      if (!validStorageKey(p.key)) throw new Error(hostText('services.hostApi.invalidKey'));
      return p.key;
    };
    switch (method) {
      case 'host.inputPalette.open':
      case 'host.inputPalette.openPopup': {
        requireCapability('input-palette');
        if (
          e.state !== 'running' ||
          typeof p.executionId !== 'string' ||
          Object.keys(p).some((key) => !['request', 'executionId'].includes(key))
        )
          throw Error(hostText('services.commandContexts.invocationRequired'));
        if (!inputPalettes) throw Error(hostText('corePlugins.unavailable'));
        if (method === 'host.inputPalette.open')
          return inputPalettes.open(e, parseInputPaletteRequest(p.request), p.executionId);
        const request = parseInputPopupRequest(p.request);
        if (path.isAbsolute(request.ui) || path.extname(request.ui).toLowerCase() !== '.html')
          throw Error('Input popup UI must be an Applet-relative HTML file');
        const file = contained(e.manifest.folder, request.ui);
        if (!fs.statSync(file).isFile()) throw Error('Input popup UI must be a file');
        for (const view of request.views) {
          if (view.source !== 'items') continue;
          for (const entry of view.entries) {
            if ('command' in entry && !e.commands.some((command) => command.id === entry.command))
              throw Error('Input popup item must use a command registered by its Applet');
          }
        }
        return inputPalettes.open(e, { ...request, ui: pathToFileURL(file).href }, p.executionId);
      }
      case 'host.inputPalette.openClipboardSettings':
        requireCapability('input-palette');
        if (Object.keys(p).length) throw Error('Invalid clipboard settings request');
        if (!inputPalettes) throw Error(hostText('corePlugins.unavailable'));
        await inputPalettes.openClipboardSettings();
        return { accepted: true };
      case 'host.localization.get': {
        const translations = appletTranslations(e.manifest);
        if (!translations || Object.keys(p).length)
          throw Error(hostText('services.appletLocalization.unavailable'));
        return translations.snapshot();
      }
      case 'host.customCommands.register':
        requireCapability('custom-commands');
        if (!customCommands || !e.runtimeSession || Object.keys(p).some((k) => k !== 'typeId'))
          throw Error(hostText('services.hostApi.typeRegistrationUnavailable'));
        customCommands.registerApplet(id, e.runtimeSession, p.typeId);
        return null;
      case 'host.ribbon.setBadge': {
        requireCapability('ribbon-badges');
        if (
          !ribbonBadges ||
          !e.runtimeSession ||
          Object.keys(p).some((key) => !['target', 'badge'].includes(key)) ||
          !isObject(p.target)
        )
          throw Error(hostText('services.hostApi.badgePage'));
        const target = p.target;
        let item: string | undefined;
        if (Object.keys(target).length === 1 && typeof target.pageId === 'string') {
          const page = [...(e.manifest.pages ?? []), ...(e.dynamicPages ?? [])].find(
            (page) => page.id === target.pageId,
          );
          if (page) item = pageKey(id, page.id);
        } else if (
          Object.keys(target).length === 2 &&
          typeof target.collectionKey === 'string' &&
          typeof target.itemId === 'string'
        ) {
          const page = collectionHost?.()
            .entries()
            .find(
              (page) =>
                page.binding.owner === id &&
                page.binding.key === target.collectionKey &&
                page.binding.itemId === target.itemId &&
                page.item.enabled,
            );
          if (page) item = pageKey(page.id, 'main');
        }
        if (!item) throw Error(hostText('services.hostApi.ownBadgePage'));
        return ribbonBadges.set(id, e.runtimeSession, item, p.badge);
      }
      case 'host.registeredImages.pick':
      case 'host.registeredImages.preview':
      case 'host.registeredImages.copyToCache': {
        requireCapability('registered-images');
        if (!imageAssets) throw Error(hostText('assets.unavailable'));
        if (
          ['host.registeredImages.preview', 'host.registeredImages.pick'].includes(method) &&
          !localPage
        )
          throw Error(hostText('services.hostApi.localImageSelectionOnly'));
        if (method === 'host.registeredImages.preview') {
          return (await imageAssets.preview(p.image)) ?? null;
        }
        if (method === 'host.registeredImages.pick') {
          const generation = e.runtimeSession;
          const result = await imageAssets.pick(
            p.current ?? null,
            () => e.state === 'running' && generation === e.runtimeSession,
          );
          if (e.state !== 'running' || generation !== e.runtimeSession)
            throw Error(hostText('services.hostApi.imageSelectionProviderStopped'));
          return result;
        }
        const generation = e.runtimeSession;
        const file = await imageAssets.copyToCache(
          e.manifest,
          settings.value.extensions[id]?.settings ?? {},
          p.image,
          dataRoot,
          p.variant,
          generation,
        );
        if (!['starting', 'running'].includes(e.state) || generation !== e.runtimeSession) {
          await imageAssets.release(`${id}:${generation ?? ''}`);
          throw Error(hostText('services.hostApi.imageProviderStopped'));
        }
        return file;
      }
      case 'host.images.normalize': {
        requireCapability('images');
        if (
          !Array.isArray(p.bytes) ||
          !p.bytes.every((v: unknown) => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 255)
        )
          throw Error(hostText('services.hostApi.imageSizeLimit'));
        const bytes = Buffer.from(p.bytes);
        const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
        const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
        const webp =
          bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
        if (!png && !jpeg && !webp) throw Error(hostText('services.hostApi.imageFormat'));
        const source = nativeImage.createFromBuffer(bytes);
        if (source.isEmpty()) throw Error(hostText('services.hostApi.invalidImage'));
        const result = source.resize({ width: 32, height: 32 }).toDataURL();
        return result;
      }
      case 'host.settings.update': {
        requireCapability('settings');
        if (!Number.isSafeInteger(p.expectedRevision))
          throw Error(hostText('services.hostApi.settingsRevision'));
        settings.assertRevision(p.expectedRevision as number);
        const settingKey = key();
        if (!(await providers?.ownSetting(e, settingKey, p.value)))
          settingsCommands.setOwnSetting(e.manifest, settingKey, p.value);
        return { revision: settings.revision };
      }
      case 'host.pages.openItem': {
        requireCapability('pages');
        if (!collectionHost || typeof p.id !== 'string')
          throw Error(hostText('services.hostApi.pageId'));
        const collections = collectionHost();
        const page = collections.find(p.id);
        if (!page || page.binding.owner !== id)
          throw Error(hostText('services.hostApi.ownPageOnly'));
        return collections.open(page);
      }
      case 'host.pages.list':
        requireCapability('pages');
        return {
          revision: e.pageRevision ?? 0,
          pages: structuredClone([...(e.manifest.pages ?? []), ...(e.dynamicPages ?? [])]),
        };
      case 'host.pages.changed':
      case 'host.pages.images.register':
      case 'host.pages.images.release': {
        requireCapability('pages');
        const page = [...(e.manifest.pages ?? []), ...(e.dynamicPages ?? [])].find(
          (page) => page.id === p.id,
        );
        if (!page || page.source !== 'local')
          throw Error(hostText('services.hostApi.localPageMissing'));
        const allowedKeys =
          method === 'host.pages.changed'
            ? ['id']
            : method.endsWith('.register')
              ? ['id', 'files']
              : ['id', 'imageIds'];
        if (Object.keys(p).some((key) => !allowedKeys.includes(key)))
          throw Error(hostText('services.hostApi.pageArguments'));
        const target = pageKey(id, page.id);
        if (method === 'host.pages.changed')
          return { accepted: true, delivered: notifyAppletPage(target) };
        requireCapability('local-images');
        const images = localPageImages(target);
        if (!images) throw Error(hostText('services.hostApi.openPageFirst'));
        if (method.endsWith('.register')) {
          return images.register(p.files);
        }
        images.release(p.imageIds);
        return null;
      }
      case 'host.pages.replace': {
        const next = parseDynamicPages(e.manifest, p.pages);
        if (
          !Number.isSafeInteger(p.expectedRevision) ||
          p.expectedRevision !== (e.pageRevision ?? 0)
        )
          throw Error(hostText('services.hostApi.pagesChanged'));
        for (const page of next) contained(e.manifest.folder, page.ui!);
        if (next.some((page) => e.commands.some((command) => command.id === page.openCommand)))
          throw Error(hostText('services.hostApi.pageCommandBusy'));
        for (const page of e.dynamicPages ?? []) {
          const replacement = next.find((candidate) => candidate.id === page.id);
          if (!replacement || replacement.ui !== page.ui || replacement.source !== page.source)
            disposeAppletPage(pageKey(id, page.id));
        }
        e.dynamicPages = next;
        e.pageRevision = (e.pageRevision ?? 0) + 1;
        for (const page of next)
          updateAppletPage(pageKey(id, page.id), page.title, page.defaultDisplay);
        commandsChanged();
        return { revision: e.pageRevision };
      }
      case 'host.pages.hide':
      case 'host.pages.dispose': {
        requireCapability('pages');
        const page = [...(e.manifest.pages ?? []), ...(e.dynamicPages ?? [])].find(
          (page) => page.id === p.id,
        );
        if (!page || page.source !== 'local')
          throw Error(hostText('services.hostApi.localPageMissing'));
        if (method === 'host.pages.hide') hideAppletPage(pageKey(id, page.id));
        else disposeAppletPage(pageKey(id, page.id));
        return null;
      }
      case 'host.appdock.call':
        if (!appdockCall) throw Error(hostText('services.hostApi.appdockApiNotReady'));
        return appdockCall(e, p);
      case 'host.pages.open': {
        requireCapability('pages');
        const page = [...(e.manifest.pages ?? []), ...(e.dynamicPages ?? [])].find(
          (page) => page.id === p.id,
        );
        if (!page || page.source !== 'local')
          throw Error(hostText('services.hostApi.localPageMissing'));
        const pageGeneration = e.runtimeSession;
        const memory = (e.memoryStorage ??= new MemoryStorage());
        return openLocalPage(
          {
            appletId: id,
            key: pageKey(id, page.id),
            title: page.title,
            url: pathToFileURL(contained(e.manifest.folder, page.ui!)).href,
            preload: path.resolve(__dirname, '../applet-page-preload.js'),
            stateFile: settings.uiStateStorage('windows', pageKey(id, page.id)),
            defaultDisplay: page.defaultDisplay,
            partition: `applet-page:${pageKey(id, page.id)}`,
            ...(e.manifest.capabilities?.includes('source-images')
              ? {
                  sourceImages: {
                    storage: memory,
                    active: () => e.state === 'running' && e.runtimeSession === pageGeneration,
                    open: async (file: string) => {
                      const error = await shell.openPath(file);
                      if (error) throw Error(hostText('services.pageSources.openFailed'));
                    },
                    trash: (file: string) => shell.trashItem(path.resolve(file)),
                    delete: (file: string) => fs.promises.unlink(file),
                    removed: async (file: string) => {
                      try {
                        if (
                          e.state === 'running' &&
                          e.runtimeSession === pageGeneration &&
                          e.peer &&
                          !e.peer.closed
                        )
                          await e.peer.request('page.fileRemoved', { pageId: page.id, file });
                      } catch {
                        log('warn', id, hostText('services.pageSources.updateFailed'));
                      }
                      notifyAppletPage(pageKey(id, page.id));
                    },
                  },
                }
              : {}),
            ...(e.manifest.capabilities?.includes('local-images')
              ? {
                  pageImages: {
                    dataRoot,
                    active: () => e.state === 'running' && e.runtimeSession === pageGeneration,
                  },
                }
              : {}),
            onLayout: () => {},
            onCreated: (contents) =>
              contents.on('before-input-event', (event, input) => {
                if (safePageShortcut(input) && pageHostShortcut(input, id)) event.preventDefault();
              }),
          },
          {
            snapshot: () => ({
              visible: localPageVisible(pageKey(id, page.id)),
              revision: settings.revision,
              collectionPages:
                collectionHost?.()
                  .entries()
                  .filter((page) => page.binding.owner === id)
                  .map((page) => ({ id: page.id, key: page.binding.key, itemId: page.item.id })) ??
                [],
              page: {
                id: page.id,
                context: structuredClone(
                  e.dynamicPages?.find((current) => current.id === page.id)?.context ?? {},
                ),
              },
              dark: nativeTheme.shouldUseDarkColors,
              settings: e.manifest.capabilities?.includes('settings')
                ? Object.fromEntries(
                    (e.manifest.settings ?? []).map((definition) => [
                      definition.key,
                      settings.value.extensions[id]?.settings[definition.key] ?? definition.default,
                    ]),
                  )
                : {},
            }),
            execute: (command) => {
              if (
                e.state !== 'running' ||
                typeof command !== 'string' ||
                ![
                  ...e.commands,
                  ...generatedSettingCommands(id, e.manifest.settings ?? [], true),
                ].some((item) => item.id === command)
              )
                throw Error(hostText('services.hostApi.ownCommandOnly'));
              return executeCommand(command);
            },
            call: async (operation, input) => {
              if (
                [
                  'sourceImages.register',
                  'sourceImages.open',
                  'sourceImages.trash',
                  'sourceImages.delete',
                  'sourceImages.release',
                ].includes(String(operation))
              ) {
                requireCapability('source-images');
                if (
                  e.state !== 'running' ||
                  e.runtimeSession !== pageGeneration ||
                  !isObject(input)
                )
                  throw Error(hostText('services.pageSources.unavailable'));
                const sources = localPageSources(pageKey(id, page.id));
                if (!sources) throw Error(hostText('services.pageSources.unavailable'));
                if (operation === 'sourceImages.register') return sources.register(input);
                if (operation === 'sourceImages.release') {
                  if (Object.keys(input).some((key) => key !== 'ids'))
                    throw Error(hostText('services.pageSources.unavailable'));
                  sources.release(input.ids);
                  return null;
                }
                if (Object.keys(input).some((key) => key !== 'id'))
                  throw Error(hostText('services.pageSources.unavailable'));
                try {
                  return await sources.operate(
                    input.id,
                    operation === 'sourceImages.open'
                      ? 'open'
                      : operation === 'sourceImages.delete'
                        ? 'delete'
                        : 'trash',
                  );
                } catch (error) {
                  log('error', id, error instanceof Error ? error.message : String(error));
                  pageUi?.failed?.(id);
                  if (operation === 'sourceImages.delete')
                    throw Error(hostText('services.pageSources.deleteFailed'), { cause: error });
                  throw error;
                }
              }
              if (operation === 'actions.invoke') {
                if (
                  e.state !== 'running' ||
                  !isObject(input) ||
                  typeof input.id !== 'string' ||
                  !isObject(input.input)
                )
                  throw Error(hostText('services.hostApi.pageArguments'));
                const declaration = e.manifest.pageActions?.find(
                  (action) => action.id === input.id,
                );
                const fields = declaration?.parameters ?? {};
                if (
                  !declaration ||
                  Object.keys(input.input).some((key) => !Object.hasOwn(fields, key)) ||
                  Object.entries(fields).some(
                    ([key, type]) => typeof (input.input as Record<string, unknown>)[key] !== type,
                  )
                )
                  throw Error(hostText('services.hostApi.declaredPageActionOnly'));
                const generation = e.runtimeSession;
                let result: unknown;
                try {
                  if (!e.peer || e.peer.closed)
                    throw Error(hostText('services.hostApi.pageProviderStopped'));
                  result = await e.peer.request('page.action', {
                    id: declaration.id,
                    input: input.input,
                    pageId: page.id,
                  });
                } catch (error) {
                  if (e.state === 'running' && e.runtimeSession === generation)
                    pageUi?.failed?.(id);
                  throw error;
                }
                if (e.state !== 'running' || e.runtimeSession !== generation)
                  throw Error(hostText('services.hostApi.pageProviderStopped'));
                return result;
              }
              const allowed = [
                'uiState.get',
                'uiState.set',
                'storage.get',
                'storage.set',
                'settings.update',
                'images.normalize',
                'registeredImages.pick',
                'registeredImages.preview',
                'pages.openItem',
              ];
              if (
                e.state !== 'running' ||
                typeof operation !== 'string' ||
                !allowed.includes(operation)
              )
                throw Error(hostText('services.hostApi.pageOperationUnavailable'));
              return api(e, `host.${operation}`, input, true);
            },
            changed: (callback) => {
              const unsubscribeImages = imageAssets?.images.onChanged(callback);
              settings.on('changed', callback);
              nativeTheme.on('updated', callback);
              return () => {
                unsubscribeImages?.();
                settings.removeListener('changed', callback);
                nativeTheme.removeListener('updated', callback);
              };
            },
          },
          presentation,
        );
      }
      case 'host.webAccounts.start':
      case 'host.webAccounts.open':
      case 'host.webAccounts.cycle':
      case 'host.webAccounts.navigate':
      case 'host.webAccounts.read':
      case 'host.webAccounts.readPart':
      case 'host.webAccounts.report': {
        requireCapability('web-accounts');
        const web = getWebAccounts(
          id,
          e.manifest.displayName ?? e.manifest.name,
          e.manifest.folder,
          dataRoot,
          e.manifest.webAccounts,
          {
            sharedRoot: sharedDataRoot,
            assistance,
            windowState: settings.uiStateStorage('windows', `web-accounts:${id}`),
            capabilities: e.manifest.capabilities ?? [],
            soundAssets,
            page: e.manifest.pages?.find((page) => page.source === 'web-accounts'),
            settings: () =>
              Object.fromEntries(
                (e.manifest.capabilities?.includes('settings') ? (e.manifest.settings ?? []) : [])
                  .filter(
                    (definition) =>
                      definition.type === 'boolean' ||
                      (definition.type === 'select' && !definition.dynamic),
                  )
                  .map((definition) => {
                    const value =
                      settings.value.extensions[id]?.settings[definition.key] ?? definition.default;
                    return [
                      definition.key,
                      definition.type === 'boolean'
                        ? value === true
                        : typeof value === 'string'
                          ? value
                          : '',
                    ];
                  }),
              ),
            setSetting: (key, value) => {
              requireCapability('settings');
              const definition = e.manifest.settings?.find(
                (definition) =>
                  definition.key === key &&
                  (definition.type === 'boolean' ||
                    (definition.type === 'select' && !definition.dynamic)),
              );
              if (!definition) throw Error(hostText('services.hostApi.staticSettingRequired'));
              validateSettingValue(definition, value);
              const current = settings.value.extensions[id]?.settings ?? {};
              settings.updateExtension(id, { settings: { ...current, [definition.key]: value } });
            },
            onSettingsChanged: (callback) => {
              settings.on('changed', callback);
              return () => settings.removeListener('changed', callback);
            },
            failed: (message) => log('error', id, message),
            shortcut: (input) => pageHostShortcut(input, id),
          },
        );
        if (method.endsWith('.start')) {
          await web.start();
          return null;
        }
        if (method.endsWith('.open')) {
          await web.open(presentation);
          return null;
        }
        if (method.endsWith('.cycle')) {
          await web.cycle(p.direction);
          return null;
        }
        if (method.endsWith('.navigate')) {
          await web.navigate(p.action);
          return null;
        }
        if (method.endsWith('.report')) {
          web.report(p.id as string, p.status as string, p.attention as boolean, p.data);
          return null;
        }
        return method.endsWith('.readPart') ? web.readPart(p) : web.read();
      }
      case 'host.ui.pickFile': {
        requireCapability('file-dialog');
        if (p.kind !== 'json' && p.kind !== 'wav' && p.kind !== 'csv')
          throw new Error(hostText('services.hostApi.fileType'));
        if (p.kind === 'wav') {
          if (!soundAssets) throw Error(hostText('assets.unavailable'));
          const child = e.child,
            session = e.runtimeSession;
          return soundAssets.pickFile(
            () =>
              e.child === child &&
              e.runtimeSession === session &&
              ['starting', 'running'].includes(e.state),
          );
        }
        const result = await dialog.showOpenDialog({
          title:
            p.kind === 'csv'
              ? hostText('services.hostApi.csvImportTitle')
              : p.kind === 'json'
                ? hostText('services.hostApi.oauthJsonTitle')
                : hostText('services.hostApi.notificationSoundTitle'),
          properties: ['openFile'],
          filters: [{ name: p.kind.toUpperCase(), extensions: [p.kind] }],
        });
        return result.canceled ? null : (result.filePaths[0] ?? null);
      }
      case 'host.ui.pickSaveFile': {
        requireCapability('file-dialog');
        if (p.kind !== 'csv') throw new Error(hostText('services.hostApi.fileType'));
        const child = e.child,
          session = e.runtimeSession;
        const result = await dialog.showSaveDialog({
          title: hostText('services.hostApi.csvExportTitle'),
          defaultPath: 'dictionary.csv',
          filters: [{ name: 'CSV', extensions: ['csv'] }],
        });
        if (
          e.child !== child ||
          e.runtimeSession !== session ||
          !['starting', 'running'].includes(e.state)
        )
          throw new Error(hostText('services.providers.unavailable'));
        return result.canceled ? null : (result.filePath ?? null);
      }
      case 'host.audio.play': {
        requireCapability('audio');
        if (typeof p.file !== 'string') throw new Error(hostText('services.hostApi.audioFile'));
        const kind = p.kind === undefined ? 'notification' : p.kind;
        if (!isAppletAudioKind(kind)) throw Error(hostText('services.hostApi.audioKind'));
        let target = p.file;
        if (settingSoundReference(p.file)) {
          if (!soundAssets) throw Error(hostText('assets.unavailable'));
          target = await soundAssets.resolve(p.file);
        } else if (p.file && !validLocalAudioPath(p.file, process.platform === 'win32')) {
          throw new Error(hostText('services.sounds.absoluteWavPath'));
        }
        const child = e.child;
        queueSound(
          target,
          () => e.child === child && ['starting', 'running'].includes(e.state),
          () => log('error', id, hostText('services.hostApi.soundPlaybackFailed')),
          e.soundLifetime?.signal,
          kind,
        );
        return null;
      }
      case 'host.tray.attention': {
        requireCapability('tray-attention');
        if (typeof p.active !== 'boolean')
          throw new Error(hostText('services.hostApi.invalidActive'));
        const attentionChanged = !!e.attention !== p.active;
        e.attention = p.active;
        if (attentionChanged) commandsChanged();
        return null;
      }
      case 'host.commands.replace': {
        requireCapability('dynamic-commands');
        const commands = parseExtensionCommands(id, p.commands);
        validateSettingCommandIds(id, e.manifest.settings ?? [], commands);
        e.commands = commands;
        e.tray = e.tray.filter((item) =>
          [...commands, ...generatedSettingCommands(id, e.manifest.settings ?? [], true)].some(
            (command) => command.id === item.command,
          ),
        );
        commandsChanged();
        return null;
      }
      case 'host.log':
        log(
          typeof p.level === 'string' && ['debug', 'info', 'warn', 'error'].includes(p.level)
            ? p.level
            : 'info',
          id,
          String(p.message ?? ''),
        );
        return null;
      case 'host.settings.get':
        return structuredClone(settings.value.extensions[id]?.settings ?? {});
      case 'host.settings.set': {
        requireCapability('settings');
        const k = key();
        if (!(await providers?.ownSetting(e, k, p.value)))
          settingsCommands.setOwnSetting(e.manifest, k, p.value);
        // The worker updates its local settings after this reply, even during activate.
        e.settingsDelivery = undefined;
        return null;
      }
      case 'host.settings.replaceList': {
        requireCapability('settings');
        return captureOperationIssue(async () => {
          settingsCommands.replaceOwnList(e.manifest, key(), p.value, p.before, true);
          e.settingsDelivery = undefined;
        });
      }
      case 'host.settings.options': {
        requireCapability('settings');
        const k = key();
        if (!e.manifest.settings?.some((s) => s.key === k && s.type === 'select' && s.dynamic))
          throw new Error(hostText('services.hostApi.dynamicOptionsRequired'));
        const options = parseSettingOptions(p.options);
        if (JSON.stringify(e.settingOptions[k]) !== JSON.stringify(options)) {
          e.settingOptions[k] = options;
          changed();
        }
        return null;
      }
      case 'host.notifications.publish':
      case 'host.notifications.policy':
      case 'host.notifications.end': {
        requireCapability('notifications');
        const service = typedNotifications?.();
        if (!service) throw Error(hostText('services.hostApi.notificationsNotReady'));
        const owner = { ownerKind: 'applet' as const, ownerId: id };
        const generation = e.runtimeSession;
        if (!generation) throw Error(hostText('services.hostApi.notificationGeneration'));
        if (method === 'host.notifications.end') {
          if (
            Object.keys(p).some((k) => !['notificationId', 'status'].includes(k)) ||
            typeof p.notificationId !== 'string' ||
            (p.status !== undefined &&
              (typeof p.status !== 'string' || !['resolved', 'withdrawn'].includes(p.status)))
          )
            throw Error(hostText('services.hostApi.endNotificationArguments'));
          service.end(
            owner,
            p.notificationId,
            generation,
            p.status === 'withdrawn' ? 'withdrawn' : 'resolved',
          );
          return null;
        }
        if (typeof p.typeId !== 'string') throw Error(hostText('services.hostApi.typeIdRequired'));
        const type = e.manifest.notificationTypes?.find((t) => t.typeId === p.typeId);
        if (!type) throw Error(hostText('services.hostApi.ownNotificationType'));
        if (method === 'host.notifications.policy') {
          if (Object.keys(p).some((k) => k !== 'typeId'))
            throw Error(hostText('services.hostApi.policyArguments'));
          return service.policy(owner, p.typeId);
        }
        if (
          Object.keys(p).some(
            (k) =>
              ![
                'typeId',
                'title',
                'body',
                'level',
                'dedupeKey',
                'historyText',
                'actions',
                'restartTimer',
                'silent',
                'bodyAction',
                'acknowledgeOnBodyAction',
              ].includes(k),
          ) ||
          (p.acknowledgeOnBodyAction !== undefined && typeof p.acknowledgeOnBodyAction !== 'boolean') ||
          (p.acknowledgeOnBodyAction === true && (typeof p.bodyAction !== 'string' || type.lifetimePolicy === 'condition')) ||
          (p.restartTimer !== undefined && typeof p.restartTimer !== 'boolean') ||
          (p.silent !== undefined && typeof p.silent !== 'boolean') ||
          (p.dedupeKey != null && typeof p.dedupeKey !== 'string') ||
          (p.level != null &&
            (typeof p.level !== 'string' || !(type.levels as readonly string[]).includes(p.level))) ||
          (p.historyText != null &&
            (!isObject(p.historyText) ||
              Object.keys(p.historyText).some((k) => !['title', 'body'].includes(k)))) ||
          (p.actions != null && (!Array.isArray(p.actions) || p.actions.length > 3))
        )
          throw Error(hostText('services.hostApi.publishArguments'));
        const actions = (Array.isArray(p.actions) ? p.actions : []).map((a: unknown) => {
          if (
            !isObject(a) ||
            Object.keys(a).some(
              (k) => !['key', 'label', 'primary', 'disabled', 'command', 'browserUrl'].includes(k),
            ) ||
            typeof a.key !== 'string' ||
            !a.key ||
            a.key.length > 100 ||
            typeof a.label !== 'string' ||
            !a.label ||
            a.label.length > 100 ||
            (a.primary !== undefined && typeof a.primary !== 'boolean') ||
            (a.disabled !== undefined && typeof a.disabled !== 'boolean') ||
            (a.browserUrl === undefined
              ? typeof a.command !== 'string' || !e.commands.some((c) => c.id === a.command)
              : a.command !== undefined)
          )
            throw Error(hostText('services.hostApi.ownNotificationCommand'));
          const command = a.command;
          if (a.browserUrl !== undefined) requireCapability('browser');
          const browserUrl = a.browserUrl === undefined ? undefined : browserHttpsUrl(a.browserUrl);
          return {
            browserUrl,
            key: a.key,
            label: a.label,
            primary: a.primary,
            disabled: a.disabled,
            ...(a.key === p.bodyAction && {
              bodyClick: p.acknowledgeOnBodyAction === true ? 'acknowledge' as const : true as const,
            }),
            run: async () => {
              if (
                e.state !== 'running' ||
                e.runtimeSession !== generation ||
                (!browserUrl && !e.commands.some((c) => c.id === command))
              )
                throw Error(hostText('services.hostApi.notificationProviderStopped'));
              if (browserUrl) await shell.openExternal(browserUrl);
              else if (typeof command === 'string') await executeCommand(command);
            },
          };
        });
        if (p.bodyAction !== undefined && !actions.some((a) => a.key === p.bodyAction))
          throw Error(hostText('services.hostApi.publishArguments'));
        if (new Set(actions.map((a: { key: string }) => a.key)).size !== actions.length)
          throw Error(hostText('services.hostApi.duplicateActionKey'));
        return service.publish(
          owner,
          p.typeId,
          {
            title: p.title as string,
            body: p.body as string,
            level: (p.level ?? type.defaultLevel) as import('../../shared/notifications').NotificationLevel,
            dedupeKey: p.dedupeKey ?? undefined,
            historyText: (p.historyText ?? undefined) as { title: string; body: string } | undefined,
            actions,
            restartTimer: p.restartTimer,
            windowsSilent: p.silent === true,
          },
          generation,
        );
      }
      case 'host.browser.open': {
        requireCapability('browser');
        await shell.openExternal(browserHttpsUrl(p.url));
        return null;
      }
      case 'host.ui.imageDirectory':
        requireCapability('local-images');
        return imageDirectory(dataRoot, id);
      case 'host.ui.openDetails':
        requireCapability('ui');
        if (Object.keys(p).length || !pageUi)
          throw Error(hostText('services.hostApi.ownAppletDetails'));
        return pageUi.openDetails(id);
      case 'host.ui.openSettings':
        requireCapability('ui');
        if (Object.keys(p).length || !pageUi?.openSettings)
          throw Error(hostText('services.hostApi.ownAppletSettings'));
        return pageUi.openSettings(id);
      case 'host.uiState.get':
      case 'host.uiState.set': {
        requireCapability('settings');
        const writing = method === 'host.uiState.set';
        const allowed = writing ? ['key', 'value', 'expectedRevision'] : ['key'];
        if (
          Object.keys(p).some((name) => !allowed.includes(name)) ||
          (writing && !Object.hasOwn(p, 'value'))
        )
          throw Error('Invalid Applet UI state arguments');
        return writing
          ? uiState.set(id, p.key, p.value, p.expectedRevision)
          : uiState.get(id, p.key);
      }
      case 'host.storage.files.readText':
      case 'host.storage.files.writeText':
      case 'host.storage.files.delete': {
        requireCapability('storage');
        const allowed = method.endsWith('.readText')
          ? ['name', 'scope']
          : method.endsWith('.writeText')
            ? ['name', 'scope', 'text', 'expectedRevision']
            : ['name', 'scope', 'expectedRevision'];
        if (Object.keys(p).some((key) => !allowed.includes(key)))
          throw Error('Invalid Storage file arguments');
        if (
          p.scope !== undefined &&
          !['device', 'shared', 'configuration'].includes(p.scope as string)
        )
          throw Error('Invalid Storage file scope');
        const scope =
          p.scope === 'configuration'
            ? settings.appletConfigurationScope(id)
            : p.scope === 'shared'
              ? 'shared'
              : 'device';
        if (p.scope === 'configuration') e.fileStorageScope = scope;
        if (method.endsWith('.readText')) return storageFiles.read(id, p.name, scope);
        if (method.endsWith('.writeText'))
          return storageFiles.write(id, p.name, p.text, p.expectedRevision, scope);
        return storageFiles.delete(id, p.name, p.expectedRevision, scope);
      }
      case 'host.cache.getMany':
      case 'host.cache.setMany':
        requireCapability('cache');
        if (!kvCache || localPage) throw Error('CACHE_UNAVAILABLE');
        return appletCacheBatch(kvCache, e, method === 'host.cache.setMany', p);
      case 'host.storage.get':
      case 'host.storage.set': {
        requireCapability('storage');
        const k = key();
        if (Object.keys(p).some((key) => !['key', 'value', 'scope'].includes(key)))
          throw Error('Invalid Storage arguments');
        if (p.scope === 'memory') {
          const memory = (e.memoryStorage ??= new MemoryStorage());
          if (method.endsWith('.get')) return memory.get(k);
          const text = JSON.stringify(p.value ?? null);
          memory.set(k, JSON.parse(text), !localPage);
          notifyAppletPages(id);
          return null;
        }
        const writing = method.endsWith('.set');
        const file = safeAppletStorageFile(sharedDataRoot, id, k, p.scope, storageMachine, writing);
        if (!writing) return file ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
        const text = JSON.stringify(p.value ?? null);
        atomicWrite(file!, text);
        return null;
      }
      case 'host.secrets.get':
      case 'host.secrets.set':
      case 'host.secrets.delete': {
        requireCapability('secrets');
        if (!safeStorage.isEncryptionAvailable())
          throw new Error(hostText('services.hostApi.encryptionUnavailable'));
        const writing = method.endsWith('.set');
        if (writing && typeof p.value !== 'string')
          throw new Error(hostText('services.hostApi.secretSizeLimit'));
        const file = safeAppletSecretFile(dataRoot, id, key(), writing);
        if (method.endsWith('.get'))
          return file
            ? safeStorage.decryptString(Buffer.from(fs.readFileSync(file, 'utf8'), 'base64'))
            : null;
        if (method.endsWith('.delete')) {
          if (file) fs.unlinkSync(file);
          return null;
        }
        // Base64 is used only for the atomic writer, never exposed through the renderer.
        atomicWrite(file!, safeStorage.encryptString(p.value as string).toString('base64'));
        return null;
      }
      default:
        throw new Error(hostText('services.hostApi.unsupportedMethod', { method: String(method) }));
    }
  };
  const api: typeof invoke = (e, method, params, localPage, presentation) => {
    // The wallpaper history cache and gallery preferences are internal view state.
    if (
      e.manifest.id === 'at365.frame' &&
      (method === 'host.uiState.get' ||
        method === 'host.uiState.set' ||
        ((method === 'host.storage.get' || method === 'host.storage.set') &&
          isObject(params) &&
          params.scope === 'memory'))
    )
      return invoke(e, method, params, localPage, presentation);
    if (
      !/^host\.(?:settings|uiState|storage|secrets|notifications|registeredImages|audio|inputPalette)\./.test(
        method,
      ) &&
      method !== 'host.browser.open'
    )
      return invoke(e, method, params, localPage, presentation);
    return auditCall(
      {
        source: e.manifest.id,
        name: method,
        actor: {
          ...auditEntity('applet', e.manifest.id),
          name: e.manifest.displayName ?? e.manifest.name,
          version: e.manifest.version,
          identitySource: 'host-registry',
        },
        request: params,
        metadataOnly:
          method.startsWith('host.secrets.') ||
          method.startsWith('host.uiState.') ||
          method.startsWith('host.inputPalette.') ||
          method.startsWith('host.storage.files.'),
      },
      () => invoke(e, method, params, localPage, presentation),
    );
  };
  return api;
}
