import { hostText } from '../../../shared/i18n';
import {
  opensAppletManagement,
  isManagementSettingsRequest,
  isManagementSettingsContext,
} from '../../../shared/settings-page';
import { isManagementView } from '../../../shared/system-management';
import { hostStartupTiming } from '../logging/host-startup-timing';
import { randomUUID } from 'node:crypto';
import type { HostSnapshot } from '../../../shared/contracts';
import type {
  SettingsPageAuxiliary,
  SettingsPageModel,
  SettingsPageRequest,
  SettingsNavigationState,
  SettingsPageAction,
  SettingsInputModeRequest,
  SettingsPaletteRequest,
  SettingsImagePreviewRequest,
  SettingsPageLinkRequest,
} from '../../../shared/settings-page';
import type { CommandPaletteResult } from '../../../shared/overlays';
import { validSettingsPaletteRequest } from '../../../shared/overlays';
import { validPageLinkTarget } from '../../../shared/description-text';
import type { SettingsPageDefinition } from '../../../shared/settings-catalog';
import { searchSettings, settingsPageDefaults } from '../../../shared/settings-catalog';
import { configuredAppletDefault } from '../../../shared/settings-schema';
import { settingVisibilityValues, visibleSettingTarget } from '../../../shared/setting-visibility';
import type { SettingsIndexModel } from '../../../shared/settings-page';
import type { SettingsInputSession } from './settings-input-session';

export function projectSettingsIndex(
  catalog: SettingsPageDefinition[],
  pageId: string,
  query: string,
  language: SettingsIndexModel['language'],
): SettingsIndexModel {
  const titles = new Map(catalog.map((page) => [page.id, page.title]));
  return {
    language,
    page: { id: pageId },
    navigation: catalog
      .filter((page) => page.id !== 'custom-commands' && page.id !== 'applets')
      .map(({ id, title, owner, appletIcon }) => ({ id, title, owner, ...(appletIcon && { appletIcon }) })),
    query,
    results: searchSettings(catalog, query).map(
      ({ definition, keywords, referenceTexts, ...item }) => ({
        ...item,
        pageTitle: titles.get(item.pageId)!,
      }),
    ),
  };
}

export class SettingsPageSession {
  readonly kind = 'settings';
  readonly id: string;
  readonly route: string;
  private revision = 0;
  private signature = '';
  private actionPage = '';
  private disposed = false;
  private error = '';
  private cached?: {
    catalog: SettingsPageDefinition[];
    value: HostSnapshot['settings']['value'];
    settingsRevision: number;
    key: string;
    model: SettingsPageModel;
  };
  private navigation: SettingsNavigationState;
  private actions = new Map<string, { id: string; run: (args: unknown[]) => Promise<unknown> }>();
  private requests = new Map<string, Promise<{ model: SettingsPageModel; result: unknown }>>();
  constructor(
    private request: SettingsPageRequest,
    private options: {
      editor: SettingsInputSession;
      navigation?: SettingsNavigationState;
      host(): Pick<HostSnapshot, 'settings' | 'dark'>;
      auxiliary(page: SettingsPageDefinition): SettingsPageAuxiliary;
      actions(page: SettingsPageDefinition): Record<string, (args: unknown[]) => Promise<unknown>>;
      read?<T>(action: () => T): T;
      changed(): void;
      selected?(): void;
      release?(): void;
      resize?(width: number): void;
    },
  ) {
    if (
      !request ||
      request.kind !== 'settings' ||
      !['settings', 'extensions', 'system-management'].includes(request.route) ||
      (!['full', 'applet'].includes(request.context) &&
        !isManagementSettingsContext(request.context)) ||
      ((isManagementSettingsContext(request.context) || request.route === 'system-management') &&
        !isManagementSettingsRequest(request)) ||
      typeof request.id !== 'string' ||
      request.id.length > 100
    )
      throw Error('Invalid settings page request');
    this.id = request.id;
    this.route = request.route;
    this.navigation = options.navigation ?? { query: '' };
    if (request.pageId && request.pageId !== options.editor.metadata().pageId) {
      const state = options.editor.metadata();
      // The host's selected detail supplies the scope; a rejected transition keeps the original JSON.
      void options.editor
        .apply({
          sessionId: state.sessionId,
          editRevision: state.editRevision,
          operationId: randomUUID(),
          action: { type: 'select-page', pageId: request.pageId },
        })
        .catch((error) => {
          this.error = String(error);
          options.changed();
        });
    }
  }
  isCurrent() {
    return (
      !this.disposed &&
      (this.request.context === 'full' ||
        !this.request.pageId ||
        this.options.editor.metadata().pageId === this.request.pageId)
    );
  }
  snapshot(): SettingsPageModel {
    const read = () => {
      const input = hostStartupTiming.measure('settingsPageCheck', () =>
        this.options.editor.read(() => this.prepareSnapshot()),
      );
      const { catalog, host, key } = input;
      if (
        this.cached?.catalog === catalog &&
        this.cached.value === host.settings.value &&
        this.cached.settingsRevision === host.settings.revision &&
        this.cached.key === key
      )
        return this.cached.model;
      const model = hostStartupTiming.measure('settingsPage', () =>
        this.options.editor.read(() => this.snapshotCore(input)),
      );
      this.cached = {
        catalog,
        value: host.settings.value,
        settingsRevision: host.settings.revision,
        key,
        model,
      };
      return model;
    };
    return this.options.read ? this.options.read(read) : read();
  }
  private prepareSnapshot() {
    const state = this.options.editor.metadata();
    if (
      this.request.context !== 'full' &&
      this.request.pageId &&
      state.pageId !== this.request.pageId
    )
      throw Error(hostText('settings.pageError.targetChanged'));
    const host = this.options.host();
    const catalog = this.options.editor.catalog();
    const page = catalog.find((p) => p.id === state.pageId) ?? {
      id: state.pageId,
      title: hostText('settings.pageError.missingTitle'),
      kind: 'applet' as const,
      json: false,
      items: [],
      unavailableReason: hostText('settings.pageError.unavailable'),
    };
    const previous =
      this.actionPage === page.id
        ? this.actions
        : new Map<string, { id: string; run: (args: unknown[]) => Promise<unknown> }>();
    this.actionPage = page.id;
    this.actions = new Map(
      Object.entries(page.unavailableReason ? {} : this.options.actions(page)).map(([key, run]) => [
        key,
        { id: previous.get(key)?.id ?? randomUUID(), run },
      ]),
    );
    const auxiliary = page.unavailableReason ? {} : this.options.auxiliary(page);
    const { hostStartupTiming: timing, ...auxiliaryState } = auxiliary;
    // Clock ticks and our own work counters must not cause another model generation.
    // Phase transitions, counts and milestones remain live; completion includes every final value.
    const timingState =
      !timing || timing.complete
        ? timing
        : {
            startedAt: timing.startedAt,
            complete: false,
            milestones: timing.milestones,
            counts: timing.counts,
            phases: timing.phases.map(({ durationMs, ...phase }) => ({
              ...phase,
              durationMs: phase.state === 'running' ? undefined : durationMs,
            })),
          };
    const key = JSON.stringify({
      state,
      request: this.request,
      navigation: this.navigation,
      error: this.error,
      dark: host.dark,
      language: host.settings.value.host.language,
      showHints: host.settings.value.host.showHints,
      actions: [...this.actions].map(([name, action]) => [name, action.id]),
      auxiliary: auxiliaryState,
      timing: timingState,
    });
    return { state, host, catalog, page, auxiliary, key };
  }
  private snapshotCore({
    state,
    host,
    catalog,
    page,
    auxiliary,
  }: ReturnType<SettingsPageSession['prepareSnapshot']>): SettingsPageModel {
    const applet = page.owner && !page.collection ? configuredAppletDefault(page.owner) : undefined;
    const content: SettingsPageModel['content'] = {
      context: this.request.context,
      sidebarWidth: this.request.sidebarWidth ?? 280,
      hostWidth: this.request.hostWidth ?? 1024,
      showHints: host.settings.value.host.showHints,
      language: host.settings.value.host.language,
      values: page.json ? this.options.editor.projection() : {},
      jsonValues: page.json ? this.options.editor.jsonProjection() : {},
      ...(page.json && page.kind === 'host' ? { defaults: settingsPageDefaults(page, []) } : {}),
      ...(applet && {
        defaults: {
          extensions: {
            [page.owner!]: {
              startupDelaySeconds: applet.startupDelaySeconds,
              updateSource: applet.updateSource,
            },
          },
        },
      }),
      ...(this.request.context === 'full'
        ? projectSettingsIndex(
            catalog,
            page.id,
            this.navigation.query,
            host.settings.value.host.language,
          )
        : { navigation: [], query: '', results: [] }),
      page,
      move:
        this.request.context === 'full' && this.navigation.move?.pageId === page.id
          ? this.navigation.move
          : undefined,
      editing: {
        sessionId: state.sessionId,
        editRevision: state.editRevision,
        pending: state.pending,
        error: this.error,
        mode: state.mode,
      },
      actions: Object.fromEntries([...this.actions].map(([key, a]) => [key, a.id])),
      auxiliary,
    };
    const signature = JSON.stringify({ content, dark: host.dark });
    if (signature !== this.signature) {
      this.signature = signature;
      this.revision++;
    }
    return {
      schemaVersion: 2,
      id: this.id,
      contextId: 'primary',
      kind: 'settings',
      revision: this.revision,
      dark: host.dark,
      content,
    };
  }
  async act(action: SettingsPageAction) {
    if (
      this.disposed ||
      action?.type !== 'settings' ||
      action.id !== this.id ||
      typeof action.operationId !== 'string' ||
      !action.operationId ||
      action.operationId.length > 100
    )
      throw Error('Stale settings page');
    const existing = this.requests.get(action.operationId);
    if (existing) return existing;
    const work = this.perform(action);
    this.requests.set(action.operationId, work);
    while (this.requests.size > 512) this.requests.delete(this.requests.keys().next().value!);
    return work;
  }
  async input(request: SettingsInputModeRequest) {
    if (!request || typeof request.recording !== 'boolean')
      throw Error(hostText('settings.pageError.operationDenied'));
    await this.transientAction(request, 'setShortcutRecording')([request.recording]);
  }
  async palette(request: SettingsPaletteRequest): Promise<CommandPaletteResult | void> {
    if (!request || !['open', 'cancel'].includes(request.kind))
      throw Error(hostText('settings.pageError.operationDenied'));
    if (request.kind === 'open') {
      if (!validSettingsPaletteRequest(request.request))
        throw Error(hostText('settings.pageError.operationDenied'));
      return (await this.transientAction(
        request,
        'openCommandPalette',
      )([request.request])) as CommandPaletteResult;
    }
    if (typeof request.requestId !== 'string' || !/^[a-zA-Z0-9-]{1,100}$/.test(request.requestId))
      throw Error(hostText('settings.pageError.operationDenied'));
    await this.transientAction(request, 'cancelCommandPalette')([request.requestId]);
  }
  async previewImage(request: SettingsImagePreviewRequest) {
    // Image bytes are transient and do not belong in the settings action replay cache.
    const run = this.transientAction(request, 'imageAiPreview');
    return (await run([request.requestId, request.serverId, request.prompt])) as string[];
  }
  async navigate(request: SettingsPageLinkRequest) {
    if (request && 'action' in request) {
      if (this.error || this.options.editor.metadata().pending)
        throw Error(hostText('settings.pageError.operationDenied'));
      if (request.action === 'openAssignments') {
        await this.transientAction(request, 'openAssignments')([request.destinationPageId]);
      } else if (request.action === 'openGenerationAi') {
        await this.transientAction(request, 'openGenerationAi')([]);
      } else {
        throw Error(hostText('settings.pageError.operationDenied'));
      }
      return;
    }
    if (request && 'view' in request) {
      // A rejected stack edit belongs to its draft. It can be revisited from either managed view.
      const fromSettings = this.request.context === 'full' &&
        request.view === 'applet-management' && request.assignment === undefined;
      if (
        (this.request.route !== 'system-management' && !fromSettings) ||
        (fromSettings && !!this.error) ||
        this.options.editor.metadata().pending ||
        !isManagementView(request.view)
      )
        throw Error(hostText('settings.pageError.operationDenied'));
      await this.transientAction(
        request,
        'selectManagementView',
      )([request.view, request.assignment]);
      return;
    }
    if (!request || this.error || !validPageLinkTarget(request.target))
      throw Error(hostText('settings.pageError.operationDenied'));
    await this.transientAction(
      request,
      'openPageLink',
    )([
      request.target,
      () =>
        !this.error && this.isCurrent() && this.options.editor.metadata().pageId === request.pageId,
    ]);
  }
  private transientAction(
    request: Pick<SettingsInputModeRequest, 'sessionId' | 'pageId' | 'actionId'>,
    name:
      | 'setShortcutRecording'
      | 'openCommandPalette'
      | 'cancelCommandPalette'
      | 'openPageLink'
      | 'openGenerationAi'
      | 'openAssignments'
      | 'selectManagementView'
      | 'imageAiPreview',
  ) {
    const state = this.options.editor.metadata();
    const issued = this.actions.get(name);
    if (
      !this.isCurrent() ||
      !request ||
      request.sessionId !== state.sessionId ||
      request.pageId !== state.pageId ||
      this.actionPage !== state.pageId ||
      !issued ||
      request.actionId !== issued.id
    )
      throw Error(hostText('settings.pageError.operationDenied'));
    // Recheck availability without constructing/returning the settings page model.
    const page = this.options.editor.page(state.pageId);
    const run = !page.unavailableReason && this.options.actions(page)[name];
    if (!run) throw Error(hostText('settings.pageError.operationDenied'));
    return run;
  }
  private async perform(action: SettingsPageAction) {
    const state = this.options.editor.metadata();
    if (
      this.request.context !== 'full' &&
      this.request.pageId &&
      state.pageId !== this.request.pageId
    )
      throw Error(hostText('settings.pageError.targetChanged'));
    if (action.sessionId !== state.sessionId || action.editRevision !== state.editRevision)
      throw Error(hostText('settings.pageError.editChanged'));
    const op = action.operation;
    // A renderer can finish revealing an item after navigation. Its acknowledgement
    // belongs to that move and must never replace the current page's feedback.
    if (op.kind === 'moved') {
      const move = this.navigation.move;
      if (this.request.context !== 'full' || !move || move.id !== op.requestId ||
          move.pageId !== op.pageId || state.pageId !== op.pageId)
        throw Error(hostText('settings.pageError.staleMove'));
      move.completed = true;
      this.options.changed();
      return { model: this.snapshot(), result: undefined };
    }
    this.error = '';
    let actionOwnsError = false;
    try {
      let result: unknown;
      // The full settings surface navigates to this workspace through navigate(), never its editor.
      if (opensAppletManagement(op))
        throw Error(hostText('settings.pageError.moveUnsupported'));
      if (op.kind === 'search') {
        if (this.request.context !== 'full' || typeof op.text !== 'string' || op.text.length > 512)
          throw Error(hostText('settings.pageError.searchLong'));
        this.navigation.query = op.text;
      } else if (op.kind === 'move') {
        if (this.request.context !== 'full')
          throw Error(hostText('settings.pageError.moveUnsupported'));
        let item = this.options.editor
          .catalog()
          .flatMap((p) => p.items)
          .find((i) => i.id === op.itemId);
        if (!item) throw Error(hostText('settings.pageError.missingResult'));
        if (item.definition?.visibleWhen) {
          const page = this.options.editor.page(item.pageId);
          if (page.kind === 'applet' && page.owner) {
            const definitions = page.items.flatMap((entry) =>
              entry.definition ? [entry.definition] : [],
            );
            const stored =
              this.options.host().settings.value.extensions[page.owner]?.settings ?? {};
            const target = visibleSettingTarget(
              item.definition,
              definitions,
              settingVisibilityValues(definitions, stored),
            );
            item = page.items.find((entry) => entry.definition?.key === target.key) ?? item;
          }
        }
        await this.options.editor.apply({
          ...action,
          action: { type: 'select-page', pageId: item.pageId },
        });
        const selected = this.options.editor.metadata();
        if (selected.mode !== 'form')
          await this.options.editor.apply({
            sessionId: selected.sessionId,
            editRevision: selected.editRevision,
            operationId: randomUUID(),
            action: { type: 'mode', value: 'form' },
          });
        if (item.pageId !== state.pageId) this.options.release?.();
        this.navigation.move = { id: randomUUID(), itemId: item.id, pageId: item.pageId };
        this.options.selected?.();
      } else if (op.kind === 'viewport') {
        if (!Number.isFinite(op.width) || op.width < 320 || op.width > 10000)
          throw Error(hostText('settings.pageError.width'));
        this.request.hostWidth = op.width;
      } else if (op.kind === 'sidebar-width') {
        if (
          this.request.context !== 'full' ||
          !Number.isFinite(op.width) ||
          op.width < 220 ||
          op.width > 480
        )
          throw Error(hostText('settings.pageError.indexWidth'));
        this.request.sidebarWidth = Math.round(op.width);
        this.options.resize?.(this.request.sidebarWidth);
      } else if (op.kind === 'select') {
        if (this.request.context !== 'full')
          throw Error(hostText('settings.pageError.selectUnsupported'));
        await this.options.editor.apply({
          ...action,
          action: { type: 'select-page', pageId: op.pageId },
        });
        if (op.pageId !== state.pageId) this.options.release?.();
        this.navigation.move = undefined;
        this.options.selected?.();
      } else if (op.kind === 'edit') {
        if (this.request.context === 'applet-management' || this.options.editor.page(state.pageId).informationOnly)
          throw Error(hostText('settings.pageError.operationDenied'));
        if (
          !['mode', 'page-values', 'partial-text', 'reset-page', 'reload'].includes(op.action.type)
        )
          throw Error(hostText('settings.pageError.invalidOperation'));
        await this.options.editor.apply({ ...action, action: op.action });
      } else if (op.kind === 'invoke') {
        // Rebuild against current page and availability before resolving the issued ID.
        this.snapshot();
        const issued = [...this.actions.values()].find((a) => a.id === op.actionId);
        if (
          !issued ||
          issued === this.actions.get('imageAiPreview') ||
          issued === this.actions.get('openGenerationAi') ||
          issued === this.actions.get('openAssignments') ||
          issued === this.actions.get('selectManagementView') ||
          !Array.isArray(op.args ?? [])
        )
          throw Error(hostText('settings.pageError.operationDenied'));
        // The invoking control (for example SettingsDialog) owns action error feedback.
        actionOwnsError = true;
        result = await issued.run(op.args ?? []);
        actionOwnsError = false;
      } else throw Error(hostText('settings.pageError.invalidOperation'));
      return { model: this.snapshot(), result };
    } catch (error) {
      if (!actionOwnsError) this.error = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      this.options.changed();
    }
  }
  viewClosed() {
    this.options.release?.();
  }
  dispose() {
    this.disposed = true;
    this.cached = undefined;
    this.actions.clear();
    this.options.release?.();
  }
  update(request: SettingsPageRequest) {
    if (request.kind !== 'settings') return;
    if (
      Number.isFinite(request.sidebarWidth) &&
      request.sidebarWidth! >= 220 &&
      request.sidebarWidth! <= 480
    )
      this.request.sidebarWidth = request.sidebarWidth;
    if (
      Number.isFinite(request.hostWidth) &&
      request.hostWidth! >= 320 &&
      request.hostWidth! <= 10000
    )
      this.request.hostWidth = request.hostWidth;
  }
}
