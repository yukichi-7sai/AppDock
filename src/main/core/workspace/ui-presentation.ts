import { hostText } from '../../../shared/i18n';
import { spaceManagementRouteSection } from '../../../shared/space-management';
import { randomUUID, createHash } from 'node:crypto';
import { defaultNavigation, isPageRoute, type HistoryDirection } from '../../../shared/navigation';
import { visibleRibbonItems } from '../../../shared/ribbon-items';
import { barGroups, ribbonSides } from '../../../shared/bar-layout';
import {
  ribbonIndex,
  ribbonRoots,
  ribbonPlacement,
  ribbonPresentation,
} from '../../../shared/ribbon-layout';
import {
  ribbonBadgeView,
  type RibbonBadge,
  type RibbonAnchor,
  type RibbonItem,
} from '../../../shared/ribbon';
import type { ExtensionSnapshot, Settings } from '../../../shared/contracts';
import type { NavigationState, RibbonView, UiActionRequest } from '../../../shared/workspace-ui';
import type { UiCommand } from '../../../shared/commands';
import {
  assignmentSettingsTarget,
  managementEntryView,
  type ManagementCenterTarget,
  type ManagementView,
} from '../../../shared/system-management';

import { NavigationHistory, type NavigationPlace } from './navigation-history';

function managementEntry(route: string, source = ''): NavigationPlace | undefined {
  const view = managementEntryView(route);
  if (!view) return;
  const place = { route: 'system-management', managementView: view };
  if (view === 'jobs') return { ...place, centerTarget: { view, group: 'all' } };
  if (view === 'logs') return { ...place, centerTarget: { view, source } };
  if (view === 'notifications') return { ...place, centerTarget: { view } };
  return place;
}

export class NavigationCoordinator {
  readonly history: NavigationHistory;
  private requestSequence = 0;
  private appliedSequence = 0;
  private lastManagementView: ManagementView = 'commands';
  state: NavigationState = { ...defaultNavigation, request: 0 };
  constructor(
    private changed: () => void,
    private beforeNavigate?: () => Promise<void | boolean>,
    private failed?: (error: unknown) => void,
    initialRoute?: string,
    private historyHost?: {
      settingsPlace(): NavigationPlace;
      open(place: NavigationPlace, current: () => boolean): Promise<void>;
      valid(place: NavigationPlace): boolean;
    },
    private blocked: () => boolean = () => false,
    private pageAvailable: (route: string) => boolean = () => true,
  ) {
    if (initialRoute && isPageRoute(initialRoute))
      this.state = { ...(managementEntry(initialRoute) ?? { route: initialRoute }), request: 0 };
    if (this.state.route === 'system-management')
      this.lastManagementView = this.state.managementView ?? 'jobs';
    this.history = new NavigationHistory(
      this.state.route === 'settings'
        ? { route: 'settings', pageId: defaultNavigation.section }
        : {
            route: this.state.route,
            ...(this.state.route === 'system-management' && {
              managementView: this.state.managementView ?? 'jobs',
              centerTarget: this.state.centerTarget,
            }),
          },
    );
  }
  recordSettings(replace = false) {
    if (
      this.state.route === 'settings' &&
      this.historyHost &&
      this.history.visit(this.historyHost.settingsPlace(), replace)
    ) {
      if (!replace) this.appliedSequence = ++this.requestSequence;
      this.changed();
    }
  }
  async travel(direction: HistoryDirection) {
    if (this.blocked()) return;
    const host = this.historyHost;
    if (!host) return;
    this.history.prune(host.valid);
    if (!this.history.target(direction)) return;
    const sequence = ++this.requestSequence;
    if (await this.beforeNavigate?.() === false) {
      if (sequence === this.requestSequence) this.appliedSequence = sequence;
      return;
    }
    if (sequence !== this.requestSequence || this.blocked()) return;
    this.history.prune(host.valid);
    const place = this.history.target(direction);
    if (!place) {
      this.changed();
      return;
    }
    const current = () =>
      !this.blocked() &&
      sequence === this.requestSequence &&
      this.history.target(direction) === place;
    await host.open(place, current);
    if (!current() || !host.valid(place) || !this.history.arrive(direction, place)) return;
    this.appliedSequence = sequence;
    this.state = {
      route: place.route,
      ...(place.spaceManagement && { spaceManagement: place.spaceManagement }),
      request: this.state.request + 1,
      ...(place.route === 'system-management'
        ? {
            managementView: place.managementView ?? 'jobs',
            ...(place.centerTarget && { centerTarget: place.centerTarget }),
            ...(place.assignmentTarget && { assignmentTarget: place.assignmentTarget }),
          }
        : {}),
    };
    if (this.state.managementView) this.lastManagementView = this.state.managementView;
    this.changed();
  }
  lease(route: string) {
    const sequence = this.requestSequence;
    return () =>
      sequence === this.requestSequence &&
      sequence === this.appliedSequence &&
      this.state.route === route;
  }
  restore(route: string) {
    // Startup restoration has lower priority than any explicit or pending navigation.
    if (this.requestSequence !== 0) return;
    const section = spaceManagementRouteSection(route);
    if (section && this.pageAvailable('space'))
      return this.transition({ route: 'space', spaceManagement: { section } }, undefined, true);
    const view = managementEntryView(route);
    if (view) return this.navigateManagement(view, true);
    return this.navigate(
      isPageRoute(route) && this.pageAvailable(route) ? route : null,
      undefined,
      undefined,
      undefined,
      true,
    );
  }
  private openAppletManagement(appletId?: string, replace = false, valid?: () => boolean) {
    return this.transition(
      {
        route: 'system-management',
        managementView: 'applet-management',
        centerTarget: { view: 'applet-management', ...(appletId && { appletId }) },
      },
      undefined,
      replace,
      valid,
    );
  }
  openManagementCenter(centerTarget: ManagementCenterTarget) {
    return this.transition({
      route: 'system-management',
      managementView: centerTarget.view,
      centerTarget,
    });
  }
  openManagementAssignment(assignmentTarget: NonNullable<NavigationState['assignmentTarget']>) {
    if (assignmentTarget.view === 'applet-management')
      return this.openManagementCenter({ view: assignmentTarget.view, mode: assignmentTarget.mode });
    return this.transition({
      route: 'system-management',
      managementView: assignmentTarget.view,
      assignmentTarget,
    });
  }
  openSpaceManagement(target: NonNullable<NavigationPlace['spaceManagement']>) {
    if (!this.pageAvailable('space')) return;
    if (this.state.spaceManagement?.section === target.section) return;
    return this.transition({ route: 'space', spaceManagement: target }, undefined, !!this.state.spaceManagement);
  }
  closeSpaceManagement() {
    if (!this.state.spaceManagement) return;
    const previous = this.history.target('back');
    return previous?.route === 'space' && !previous.spaceManagement
      ? this.travel('back') : this.transition({ route: 'space' }, undefined, true);
  }
  navigateManagement(view: ManagementView, replace = false) {
    if (this.state.route === 'system-management' && (this.state.managementView ?? 'jobs') === view)
      return;
    return this.transition(
      {
        route: 'system-management',
        managementView: view,
      },
      undefined,
      replace,
    );
  }
  navigate(
    route: string | null,
    section?: NavigationState['section'],
    appletId?: string,
    appletDetail?: NavigationState['appletDetail'],
    replace = false,
  ) {
    const entry = route && managementEntry(route, appletId);
    if (entry && entry.centerTarget) return this.transition(entry, undefined, replace);
    if (entry && entry.managementView)
      return this.navigateManagement(entry.managementView, replace);
    if (route === 'system-management')
      return this.navigateManagement(this.lastManagementView, replace);
    if (route === null) {
      route = defaultNavigation.route;
      section = defaultNavigation.section;
    }
    if (route === 'extensions' && appletDetail !== 'settings')
      return this.openAppletManagement(appletId, replace);
    if (route === 'extensions') route = 'settings';
    if (route === 'settings' && section === 'applets')
      return this.openAppletManagement(undefined, replace);
    if (!isPageRoute(route)) throw Error('Unknown route');
    if (!this.pageAvailable(route)) throw Error(hostText('corePlugins.unavailable'));
    const pageId =
      section ?? (appletDetail === 'settings' && appletId ? 'applet:' + appletId : undefined);
    const target = route === 'settings' && pageId ? { route, pageId } : undefined;
    const work = this.transition(
      { route, section, appletId, ...(appletDetail ? { appletDetail } : {}) },
      target,
      replace,
    );
    return work?.catch((error) => {
      this.failed?.(error);
    });
  }
  selectSettings(
    pageId: string,
    target: Pick<NavigationPlace, 'itemId' | 'settingsMode'> = {},
    valid?: () => boolean,
  ) {
    if (pageId === 'applets' || target.itemId === 'about/updateSource')
      return this.openAppletManagement(undefined, false, valid);
    const assignmentTarget = assignmentSettingsTarget(pageId, target.itemId);
    if (assignmentTarget)
      return this.transition(
        { route: 'system-management', managementView: assignmentTarget.view, assignmentTarget },
        undefined,
        false,
        valid,
      );
    return this.transition(
      { route: 'settings' },
      { route: 'settings', pageId, ...target },
      false,
      valid,
    );
  }
  openPage(route: string, valid: () => boolean) {
    if (!isPageRoute(route)) throw Error('Unknown route');
    if (!this.pageAvailable(route)) throw Error(hostText('corePlugins.unavailable'));
    const place = managementEntry(route) ?? { route };
    return this.transition(place, place, false, valid);
  }
  private transition(
    next: Omit<NavigationState, 'request'>,
    target?: NavigationPlace,
    replace = false,
    valid?: () => boolean,
  ) {
    if (this.blocked()) return;
    const sequence = ++this.requestSequence;
    const current = () =>
      !this.blocked() && sequence === this.requestSequence && (!valid || valid());
    if (
      next.route === this.state.route &&
      !target &&
      next.appletId === undefined &&
      next.managementView === undefined &&
      next.spaceManagement === this.state.spaceManagement
    ) {
      this.appliedSequence = sequence;
      return;
    }
    const apply = () => {
      if (!current()) return;
      this.appliedSequence = sequence;
      this.state = { ...next, request: this.state.request + 1 };
      if (next.route === 'system-management')
        this.lastManagementView = next.managementView ?? 'jobs';
      const place =
        target ??
        (next.route === 'settings'
          ? (this.historyHost?.settingsPlace() ?? {
              route: next.route,
              pageId: defaultNavigation.section,
            })
          : {
              route: next.route,
              ...(next.spaceManagement && { spaceManagement: next.spaceManagement }),
              ...(next.managementView ? { managementView: next.managementView } : {}),
              ...(next.centerTarget ? { centerTarget: next.centerTarget } : {}),
              ...(next.assignmentTarget ? { assignmentTarget: next.assignmentTarget } : {}),
            });
      this.history.visit(place, replace);
      this.changed();
    };
    if (this.beforeNavigate)
      return this.beforeNavigate().then(async (allowed) => {
        if (allowed === false) {
          if (sequence === this.requestSequence) this.appliedSequence = sequence;
          return;
        }
        if (target && current()) await this.historyHost?.open(target, current);
        apply();
      });
    apply();
  }
}
type Action = {
  appletId?: string;
  appletDetail?: 'settings';
  route?: string;
  section?: NavigationState['section'];
  command?: string;
  theme?: true;
  group?: string;
  displayMode?: true;
};
const allowAll = () => true;
type PresentationImage =
  string | { key: string; monochrome?: boolean; load(): Promise<string | undefined> };
export class UiPresentation {
  readonly epoch = randomUUID();
  private revision = 0;
  private signature = '';
  private assets = new Map<string, PresentationImage>();
  private actions = new Map<string, Action>();
  private badgeIds: string[] = [];
  private cached?: {
    version: unknown;
    settings: Settings;
    state: string;
    allowed: (action: Action) => boolean;
    schemaVersion: 1 | 2;
    local: boolean;
    view: RibbonView;
  };
  private requests = new Map<
    string,
    { action: string; promise: Promise<unknown>; completed: boolean; expires: number }
  >();
  constructor(
    private options: {
      settings(): Settings;
      applets(): ExtensionSnapshot[];
      pageAvailable?(route: string): boolean;
      commands?(): UiCommand[];
      /** Changes when catalog inputs or registered images change. Omit for uncached sources. */
      version?(): unknown;
      dark(): boolean;
      image?(ref: unknown, shape?: string): PresentationImage | undefined;
      navigation: NavigationCoordinator;
      execute(command: string): Promise<unknown>;
      theme(): Promise<unknown>;
      expanded?(id: string): boolean;
      temporaryExpanded?(id: string): boolean;
      toggleGroup?(id: string): void;
      displayMode?(): import('../../../shared/ribbon').RibbonDisplayMode;
      toggleDisplayMode?(): void;
      badge?(id: string): RibbonBadge;
    },
  ) {}
  private asset(data: PresentationImage | undefined) {
    if (data && typeof data === 'object') {
      if (typeof data.key !== 'string' || data.key.length > 2048 || typeof data.load !== 'function')
        return;
      const id = createHash('sha256')
        .update(this.epoch + ':' + data.key)
        .digest('hex');
      this.assets.set(id, data);
      return id;
    }
    if (!data || !/^data:image\/(png|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) return;
    const id = createHash('sha256').update(data).digest('hex');
    this.assets.set(id, data);
    return id;
  }
  get(
    allowed: (action: Action) => boolean = allowAll,
    schemaVersion: 1 | 2 = 2,
    local = true,
  ): RibbonView {
    const settings = this.options.settings();
    const displayMode = this.options.displayMode?.() ?? settings.host.ribbonDisplayMode;
    const dark = this.options.dark();
    const route = this.options.navigation.state.route;
    const version = this.options.version?.();
    const state = () =>
      JSON.stringify([
        this.options.navigation.state,
        dark,
        displayMode,
        barGroups(settings.ribbon, ribbonSides).map(({ id }) => [
          id,
          this.options.expanded?.(id),
          this.options.temporaryExpanded?.(id),
        ]),
        this.badgeIds.map((id) => [id, this.options.badge?.(id)]),
      ]);
    if (
      this.options.version &&
      this.cached &&
      this.cached.version === version &&
      this.cached.settings === settings &&
      this.cached.allowed === allowed &&
      this.cached.schemaVersion === schemaVersion &&
      this.cached.local === local &&
      this.cached.state === state()
    )
      return this.cached.view;
    this.cached = undefined;
    const applets = this.options.applets();
    this.assets.clear();
    this.actions.clear();
    const contextAction: Action = settings.ribbon.rightClickCommand
      ? { command: settings.ribbon.rightClickCommand }
      : { route: 'settings', section: 'ribbon' };
    this.actions.set('ribbon.configure', contextAction);
    const commands = this.options.commands?.();
    const commandAvailable = (action: Action, provider?: ExtensionSnapshot) =>
      !action.command ||
      (commands
        ? commands.some((c) => c.id === action.command && c.available)
        : provider?.commands?.some((c) => c.id === action.command && c.available) === true);
    const contextEnabled = commandAvailable(contextAction) && allowed(contextAction);
    const catalog = visibleRibbonItems(applets, settings.ribbon).filter(
      (item) => this.options.pageAvailable?.(item.id) !== false,
    );
    const index = ribbonIndex(settings.ribbon);
    const itemById = new Map(catalog.map((item) => [item.id, item]));
    this.badgeIds = catalog.map((item) => item.id);
    const project = (item: RibbonItem): RibbonView['items'][number] => {
      const appearance = ribbonPresentation(settings.ribbon, item, index);
      const modeItem = item.id === 'ribbon-display-mode';
      const baseIcon = index.rows.get(item.id);
      const modeIcon = modeItem ? baseIcon?.displayModeIcons?.[displayMode] : undefined;
      const iconAppearance = modeIcon ?? baseIcon;
      const iconOverride = iconAppearance?.icon;
      const modeTitle = hostText(
        displayMode === 'compact'
          ? 'services.uiPresentation.expandRibbon'
          : 'services.uiPresentation.collapseRibbon',
      );
      const title = appearance.title;
      const actionId = modeItem ? 'ribbon.display-mode' : `ribbon.${item.id}`;
      const provider = applets.find((e) => e.id === item.extensionId);
      const page = provider?.pages?.find((p) => p.id === item.pageId);
      const action: Action = modeItem
        ? { displayMode: true }
        : item.kind === 'group'
          ? { group: item.id }
          : item.contribution
            ? { route: 'extensions', appletId: item.extensionId, appletDetail: 'settings' }
            : item.command
              ? { command: item.command.commandId }
              : item.extensionId
                ? { command: page?.openCommand }
                : item.id === 'theme'
                  ? { theme: true }
                  : { route: item.id };
      if (item.kind !== 'separator') this.actions.set(actionId, action);
      const available = modeItem
        ? local && schemaVersion === 2 && !!this.options.toggleDisplayMode
        : commandAvailable(action, provider);
      const enabled =
        item.kind === 'separator' ||
        (!!(action.route || action.theme || action.command || action.group || action.displayMode) &&
          available &&
          allowed(action) &&
          (item.group?.expansion !== 'temporary' || local));
      return {
        id: item.id,
        kind: item.kind === 'command' ? 'button' : (item.kind ?? 'button'),
        title,
        tooltip: modeItem && title !== modeTitle ? `${title}（${modeTitle}）` : title,
        placement:
          index.placements.get(item.id) ??
          item.contribution?.defaultPlacement ??
          item.defaultPlacement ??
          'top',
        selected: item.contribution
          ? route === 'extensions' &&
            this.options.navigation.state.appletId === item.extensionId &&
            this.options.navigation.state.appletDetail === 'settings'
          : route === item.id,
        enabled,
        ...(!enabled
          ? {
              disabledReason:
                provider?.commands?.find((c) => c.id === action.command)?.disabledReason ??
                (available
                  ? hostText('services.uiPresentation.connectionForbidden')
                  : hostText('services.uiPresentation.commandUnavailable')),
            }
          : {}),
        ...(item.kind === 'separator' || (modeItem && (!local || schemaVersion !== 2))
          ? {}
          : { actionId }),
        ...(schemaVersion === 2
          ? {
              badge: ribbonBadgeView(this.options.badge?.(item.id) ?? null),
              iconOnly: displayMode === 'compact' || appearance.iconOnly,
              hideLabel: appearance.iconOnly,
            }
          : {}),
        icon: {
          assetId: this.asset(
            (iconOverride || modeIcon
              ? [iconAppearance?.image]
              : [
                  iconAppearance?.image,
                  item.group?.image,
                  item.command?.image,
                  item.image,
                  item.contribution?.imageSetting
                    ? (settings.extensions[item.extensionId!]?.settings[
                        item.contribution.imageSetting
                      ] ??
                      provider?.settings?.find((s) => s.key === item.contribution!.imageSetting)
                        ?.default)
                    : undefined,
                ]
            )
              .map((ref) => this.options.image?.(ref, item.contribution?.imageShape))
              .find(Boolean),
          ),
          name:
            iconOverride ??
            (modeItem
              ? displayMode === 'expanded'
                ? 'chevron-left'
                : 'chevron'
              : item.id === 'theme'
                ? dark
                  ? 'sun'
                  : 'moon'
                : item.icon),
        },
      };
    };
    const prune = (items: RibbonView['items']) =>
      items.filter(
        (item, i) =>
          item.kind !== 'separator' ||
          (i > 0 &&
            i < items.length - 1 &&
            items[i - 1].kind !== 'separator' &&
            items.slice(i + 1).some((next) => next.kind !== 'separator')),
      );
    const allChildren = new Map<string, RibbonView['items']>();
    const roots = ribbonRoots(settings.ribbon, catalog).filter(
      (item) => !index.rows.get(item.id)?.hidden,
    );
    const grouped = roots.flatMap((item) => {
      if (!item.group) return [project(item)];
      const children = prune(
        item.group.children.flatMap((id) => {
          const child = itemById.get(id);
          return child && !index.rows.get(id)?.hidden ? [project(child)] : [];
        }),
      );
      if (!children.some((c) => c.kind !== 'separator')) return [];
      allChildren.set(item.id, children);
      const group = project(item);
      const persistentOpen =
        item.group.expansion === 'persistent' && !!this.options.expanded?.(item.id);
      const expanded =
        persistentOpen ||
        (item.group.expansion === 'temporary' && !!this.options.temporaryExpanded?.(item.id));
      if (schemaVersion === 1)
        return [{ ...group, kind: 'button' as const }, ...(persistentOpen ? children : [])];
      return [
        {
          ...group,
          expansion: item.group.expansion,
          color: item.group.color ?? null,
          expanded,
          selected: children.some((c) => c.selected),
          badge: children.some((c) => c.badge)
            ? ribbonBadgeView({
                kind: 'dot',
                label: hostText('services.uiPresentation.groupAttention'),
              })
            : undefined,
          childCount: children.filter((c) => c.kind !== 'separator').length,
          children: persistentOpen ? children : [],
        },
      ];
    });
    const items = (['top', 'bottom'] as const).flatMap((p) =>
      prune(grouped.filter((item) => item.placement === p)),
    );
    this.children = allChildren;
    const modeItem = items
      .flatMap((item) => [item, ...(item.children ?? [])])
      .find((item) => item.id === 'ribbon-display-mode');
    const body = {
      schemaVersion,
      epoch: this.epoch,
      contextId: 'primary' as const,
      dark,
      route,
      contextActionId: 'ribbon.configure',
      ...(schemaVersion === 2
        ? {
            displayMode,
            ...(local ? { buttonSpacing: settings.host.ribbonButtonSpacing } : {}),
            ...(local && modeItem
              ? {
                  displayModeToggle: {
                    actionId: 'ribbon.display-mode',
                    enabled: modeItem.enabled,
                    title: modeItem.title,
                  },
                }
              : {}),
            contextActionEnabled: contextEnabled,
            ...(!contextEnabled
              ? {
                  contextDisabledReason: hostText(
                    'services.uiPresentation.contextCommandUnavailable',
                  ),
                }
              : {}),
          }
        : {}),
      items,
    };
    // Projection permissions may differ between callers; revision describes host state only.
    const signature = JSON.stringify({
      settings,
      commands,
      route,
      dark,
      displayMode,
      applets: applets.map((e) => [e.id, e.state, e.enabled, e.pages, e.commands]),
      assets: [...this.assets.keys()],
      state: roots.map((i) => [i.id, this.options.expanded?.(i.id)]),
      temporary: roots.map((i) => [i.id, this.options.temporaryExpanded?.(i.id)]),
      badges: catalog.map((i) => [i.id, this.options.badge?.(i.id)]),
    });
    if (signature !== this.signature) {
      this.signature = signature;
      this.revision++;
    }
    const view = { ...body, revision: this.revision };
    if (this.options.version)
      this.cached = { version, settings, state: state(), allowed, schemaVersion, local, view };
    return view;
  }
  private children = new Map<string, RibbonView['items']>();
  private runningCommands = new Set<string>();
  group(id: string) {
    const view = this.get();
    const group = view.items.find((item) => item.id === id && item.kind === 'group');
    const layout = this.options.settings().ribbon;
    const config = ribbonIndex(layout).rows.get(id);
    return group
      ? {
          view,
          group,
          items: this.children.get(id)!,
          configuration: JSON.stringify([config, ribbonPlacement(layout, id), view.buttonSpacing]),
        }
      : undefined;
  }
  getAsset(id: unknown) {
    this.get();
    if (typeof id !== 'string' || !this.assets.has(id)) throw Error('Unknown presentation asset');
    const source = this.assets.get(id)!;
    if (typeof source === 'string') return { dataUrl: source };
    return source.load().then((dataUrl) => {
      this.get();
      if (
        !this.assets.has(id) ||
        !dataUrl ||
        !/^data:image\/(png|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)
      )
        throw Error('Unknown presentation asset');
      return { dataUrl, ...(source.monochrome ? { monochrome: true } : {}) };
    });
  }
  invoke(
    request: UiActionRequest,
    scope: string,
    execute?: (action: Action) => Promise<unknown>,
    local?: { openGroup?(id: string, anchor: RibbonAnchor | undefined): void; groupId?: string },
  ) {
    if (
      !request ||
      (request.contextId !== undefined && request.contextId !== 'primary') ||
      request.epoch !== this.epoch ||
      typeof request.requestId !== 'string' ||
      !/^[a-zA-Z0-9-]{1,100}$/.test(request.requestId)
    )
      throw Error('Stale epoch or invalid request ID');
    const key = `${scope}:${request.requestId}`;
    for (const [id, entry] of this.requests)
      if (entry.completed && entry.expires < Date.now()) this.requests.delete(id);
    const previous = this.requests.get(key);
    if (previous) {
      if (previous.action !== request.actionId)
        throw Error('Request ID reused with another action');
      return previous.promise;
    }
    this.get();
    const action = this.actions.get(request.actionId);
    if (!action) throw Error('Unknown or hidden action');
    if (this.requests.size >= 512) {
      const oldest = [...this.requests].find(([, entry]) => entry.completed);
      if (oldest) this.requests.delete(oldest[0]);
      else throw Error('Too many pending UI actions');
    }
    const promise = Promise.resolve().then(async () => {
      const current = this.get();
      if (JSON.stringify(this.actions.get(request.actionId)) !== JSON.stringify(action))
        throw Error('Action target changed');
      if (request.actionId === current.contextActionId && current.contextActionEnabled === false)
        throw Error(hostText('services.uiPresentation.contextCommandUnavailable'));
      const candidates = local?.groupId
        ? (this.children.get(local.groupId) ?? [])
        : current.items.flatMap((item) => [item, ...(item.children ?? [])]);
      if (
        request.actionId !== current.contextActionId &&
        !candidates.some((i) => i.actionId === request.actionId && i.enabled)
      )
        throw Error('Action is no longer available');
      if (action.displayMode) {
        if (execute || !this.options.toggleDisplayMode)
          throw Error(hostText('services.uiPresentation.localRibbonOnly'));
        this.options.toggleDisplayMode();
        return { accepted: true };
      }
      if (action.group && !execute) {
        const group = this.group(action.group);
        if (!group) throw Error(hostText('services.uiPresentation.groupUnavailable'));
        if (group.group.expansion === 'temporary') {
          if (!local?.openGroup) throw Error(hostText('services.uiPresentation.localRibbonOnly'));
          local.openGroup(action.group, request.anchor);
        } else this.toggleGroup(action.group);
        return { accepted: true };
      }
      if (action.command) {
        if (this.runningCommands.has(action.command))
          throw Error(hostText('services.uiPresentation.commandBusy'));
        this.runningCommands.add(action.command);
        try {
          return await (execute ? execute(action) : this.options.execute(action.command));
        } finally {
          this.runningCommands.delete(action.command);
        }
      }
      if (execute) return execute(action);
      if (action.theme) return this.options.theme();
      await this.options.navigation.navigate(
        action.route!,
        action.section,
        action.appletId,
        action.appletDetail,
      );
      return { accepted: true };
    });
    const entry = { action: request.actionId, promise, completed: false, expires: Infinity };
    this.requests.set(key, entry);
    const completed = () => {
      entry.completed = true;
      entry.expires = Date.now() + 120000;
    };
    void promise.then(completed, completed);
    return promise;
  }
  toggleGroup(id: string) {
    const group = this.group(id);
    if (!group || group.group.expansion !== 'persistent' || !this.options.toggleGroup)
      throw Error(hostText('services.uiPresentation.persistentGroupUnavailable'));
    this.options.toggleGroup(id);
  }
  disconnect(scope: string) {
    for (const key of this.requests.keys())
      if (key.startsWith(scope + ':')) this.requests.delete(key);
  }
}
