import type { BrowserWindow } from 'electron';
import { defaultJobMode, jobModeKeys, sameSpaceLocation, spaceLocationContains, spaceWorkViewIncludesRoot, type SpaceLocation } from '../../../shared/space';
import { rescueGeneration } from '../generation-ai/generation-rescue';
import { openSpaceWindow } from './space-window';
import { SpaceHost } from './space-host';
import { spaceExtensions } from '../space-extensions/builtins';
import { spaceExtensionCatalog } from '../../../shared/core-plugins/space-extensions';
import { logFailureDiagnostic } from '../../core/logging/failure-diagnostics';
import { hostText } from '../../../shared/i18n';
import { CustomCommandError } from '../../core/commands/custom-commands';
import type { InputInvocation } from '../../core/commands/command-contexts';
import type { GenerationJobs } from '../generation-ai/generation-jobs';
import type { SpacePageRequest } from '../../../shared/space-page';
import type { SpaceGenerationKind } from '../../../shared/space-generation';

export async function startSpace(
  options: Omit<ConstructorParameters<typeof SpaceHost>[0], 'extensions' | 'generation'> & {
    chooseDirectory(window: BrowserWindow, options: unknown): Promise<string | null>;
    generationAiNotice(): import('../../../shared/i18n').HostTextKey | undefined;
    commandViewsChanged(): void;
    showCommandWindow(window: BrowserWindow, context: InputInvocation): Promise<void>;
  },
  generation: GenerationJobs,
) {
  const generationNotice = options.generationAiNotice();
  const extensions = spaceExtensions.map((extension) =>
    extension.id === 'generation' && generationNotice
      ? { ...extension, unavailableReason: generationNotice }
      : extension);
  const windows = new Map<BrowserWindow, { host: SpaceHost; refresh(): void; allowClose(): Promise<boolean> }>();
  const retiring = new Set<Promise<void>>();
  let stopping = false;
  const shared = options.view;
  const refresh = () => {
    options.changed();
    for (const entry of windows.values()) entry.refresh();
  };
  const open = async (opener: BrowserWindow, id: string, folder: SpaceLocation, context?: InputInvocation) => {
    if (stopping || opener.isDestroyed() || !options.management) throw Error('Space is closing');
    const definition = shared.catalogue().definitions.find((item) => item.visible && item.id === id);
    if (!definition) throw Object.assign(Error('STALE'), { code: 'STALE' });
    const ready = host.files.roots().filter((root) => root.state === 'ready' && spaceWorkViewIncludesRoot(definition, root.id));
    const inScope = ready.some((root) => root.id === folder.rootId) &&
      (!definition.displayFolder || spaceLocationContains(definition.displayFolder, folder));
    const available = inScope && sameSpaceLocation(await host.files.nearestFolder(folder), folder);
    const start = available ? folder : definition.displayFolder ?? (ready[0] ? { rootId: ready[0].id, key: '' } : folder);
    if (stopping || opener.isDestroyed()) throw Error('Space is closing');
    context?.signal?.throwIfAborted();
    const view = shared.openWindow(false, id, start);
    await openSpaceWindow({
      opener, view, layout: options.management, chooseDirectory: options.chooseDirectory, diagnostic: options.diagnostic,
      show: (window) => {
        context?.signal?.throwIfAborted();
        if (stopping || !shared.catalogue().definitions.some((item) => item.visible && item.id === id))
          throw Object.assign(Error('STALE'), { code: 'STALE' });
        if (context) return options.showCommandWindow(window, context);
        window.show();
        window.focus();
      },
      create: (window, management, changed, blockInteraction) => new SpaceHost({
        ...options, window, management, changed, blockInteraction, view, sharedView: shared, files: host.files,
        openWindow: (id, folder) => open(window, id, folder),
        generation: generation.createWindowPanel(async (results, saved, directory) => {
          const release = blockInteraction();
          try { await rescueGeneration(results, saved, directory, window); } finally { release(); }
        }),
        extensions,
      }),
      register: (window, host, refresh, allowClose) => windows.set(window, { host, refresh, allowClose }),
      remove: (window) => {
        const entry = windows.get(window);
        if (!entry) return;
        windows.delete(window);
        const task = entry.host.close().catch(options.diagnostic);
        retiring.add(task);
        void task.finally(() => retiring.delete(task));
      },
    });
  };
  const host: SpaceHost = new SpaceHost({
    ...options, view: shared.openWindow(true), sharedView: shared, generation, extensions,
    openWindow: (id, folder) => open(options.window, id, folder),
  });
  let scheduled = false;
  shared.onConfigurationChanged = (workViewsChanged) => {
    if (workViewsChanged) options.commandViewsChanged();
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (stopping) return;
      host.sharedSettingsChanged();
      for (const entry of windows.values()) entry.host.sharedSettingsChanged();
    });
  };
  try {
    const definition = spaceExtensionCatalog.generation;
    const generationEnabled = (media?: SpaceGenerationKind) => {
      if (generationNotice || !host.view.extensionEnabled(definition)) return false;
      if (media === undefined) return true;
      const field = definition.settings.fields.find((item) => item.id === media);
      return !!field && host.view.extensionSettingValue(definition.id, field);
    };
    generation.connectSpace(host.files, refresh, generationEnabled,
      (media) => shared.get()[jobModeKeys[media]] ?? defaultJobMode(media));
    void generation
      .recoverWrites()
      .catch((error) => logFailureDiagnostic('space-generation', 'recovery', error));
    return {
      async openWorkView(id: string, destination: 'main' | 'newWindow', context: InputInvocation) {
        const { signal } = context;
        signal?.throwIfAborted();
        if (stopping || host.operations.busy)
          throw new CustomCommandError('BUSY', hostText('space.workViews.openBlocked'));
        if (!shared.catalogue().definitions.some((item) => item.visible && item.id === id))
          throw new CustomCommandError('TYPE_UNAVAILABLE', hostText('space.workViews.unavailable'));
        if (destination === 'newWindow') {
          try {
            await host.files.start();
            await open(options.window, id, host.view.get().folder, context);
          } catch (error) {
            if (signal?.aborted) throw new CustomCommandError('CANCELLED', hostText('services.customCommands.cancelled'));
            if (!shared.catalogue().definitions.some((item) => item.visible && item.id === id))
              throw new CustomCommandError('TYPE_UNAVAILABLE', hostText('space.workViews.unavailable'));
            options.diagnostic(error);
            throw new CustomCommandError('OPEN_FAILED', hostText('space.workViews.openFailed'));
          }
        }
        else if (!await host.selectWorkView(id))
          throw new CustomCommandError('BUSY', hostText('space.workViews.openBlocked'));
      },
      refreshManagement: refresh,
      openPage: (request: SpacePageRequest) => host.session(request),
      async prepareQuit() {
        stopping = true;
        for (const entry of windows.values()) {
          if (!await entry.allowClose() || !await entry.host.prepareQuit()) return false;
        }
        return host.prepareQuit();
      },
      resume() {
        stopping = false;
        host.resume();
        for (const entry of windows.values()) entry.host.resume();
      },
      reloadView() {
        host.reloadView();
        for (const entry of windows.values()) entry.host.sharedSettingsChanged();
      },
      refreshExtensions() {
        host.refreshExtensions();
        for (const entry of windows.values()) { entry.host.refreshExtensions(); entry.refresh(); }
      },
      stopPlayback: host.stopPlayback.bind(host),
      async close() {
        stopping = true;
        shared.onConfigurationChanged = undefined;
        for (const window of windows.keys()) if (!window.isDestroyed()) window.destroy();
        await Promise.allSettled(retiring);
        await host.close();
      },
      generationEnabled,
      showJob: (id: string) => generationEnabled() && generation.showJob(id),
    };
  } catch (error) {
    await host.close().catch(options.diagnostic);
    throw error;
  }
}
