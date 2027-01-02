import { AssetReadCancelled } from '../storage/asset-read-errors';
import {
  isAppletListTarget,
  isManagementGestureMethodTarget,
  isManagementView,
  type ManagementAction,
  type ManagementView,
} from '../../../shared/system-management';
import type {
  HostPageAction,
  HostPageModel,
  HostPageUpdate,
  HostPageRequest,
} from '../../../shared/host-pages';
import type { HostPageController } from './host-page-controller';

/** One host-rendered page. There are no provider bindings or native child views. */
export class HostPages {
  private current?: HostPageController;
  private previous?: HostPageModel;
  private revision = -1;
  private visible = false;
  constructor(
    private options: {
      route(): string;
      managementView?(): ManagementView;
      manage?(action: ManagementAction['action']): void | Promise<void>;
      ready(): boolean;
      visible?(): boolean;
      blocked(): boolean;
      create(request: HostPageRequest): HostPageController;
      available?(kind: HostPageRequest['kind']): boolean;
      displayRequest?(action: HostPageAction): boolean;
      changed(model: HostPageUpdate): void;
    },
  ) {}
  private matches(page: Pick<HostPageController, 'route' | 'kind'>) {
    return (
      page.route === this.options.route() &&
      (page.route !== 'system-management' || page.kind === this.options.managementView?.())
    );
  }
  open(request: HostPageRequest): HostPageModel | null {
    if (
      !request ||
      typeof request.id !== 'string' ||
      !request.id ||
      request.id.length > 100 ||
      !['logs', 'notifications', 'space', 'jobs', 'command-sets', 'core-plugins'].includes(request.kind) ||
      (request.kind === 'core-plugins' && request.route !== 'system-management')
    )
      throw Error('Invalid host page request');
    if (this.options.available?.(request.kind) === false) return null;
    // Navigation may still be confirming the renderer's restored route.
    if (!this.matches(request)) return null;
    if (this.current?.id === request.id) {
      if (this.current.kind !== request.kind) throw Error('Host page target changed');
      this.current.update?.(request);
    } else {
      const next = this.options.create(request);
      this.close();
      this.current = next;
    }
    if (!this.options.ready()) return null;
    this.visible = this.options.visible?.() ?? true;
    this.current.visible?.(this.visible);
    const model = this.current.snapshot();
    this.revision = model.revision;
    this.previous = this.current.projectUpdate ? model : undefined;
    return model;
  }
  get(id?: string): HostPageModel | null {
    const current = this.current;
    if (!current || !this.matches(current)) {
      if (id !== undefined) throw Error('Host page connection is stale');
      return null;
    }
    if (id !== undefined && id !== current.id) throw Error('Host page connection is stale');
    if (!this.options.ready()) return null;
    current.visible?.(this.options.visible?.() ?? true);
    return current.snapshot();
  }
  async act(action: HostPageAction) {
    const current = this.current;
    if (!action?.id) throw Error('Host page connection is stale');
    const displayRequest = this.options.displayRequest?.(action);
    const connected = () => current === this.current && !!current && this.matches(current);
    if (!current || action.id !== current.id || !connected()) {
      if (displayRequest) return { pageClosed: true };
      throw Error('Host page connection is stale');
    }
    if (!this.options.ready()) throw Error('Host page connection is stale');
    if (this.options.blocked() && !current.passive?.(action) && !current.dialogAction?.(action))
      throw Error('Close the dialog before operating the page');
    try {
      if (action.type === 'management') {
        const a = action.action;
        if (
          current.route !== 'system-management' ||
          !this.options.manage ||
          !a ||
          !(
            a.type === 'layout' ||
            (a.type === 'select' &&
              isManagementView(a.view) &&
              (a.assignment === undefined ||
                (a.view === 'applet-management' && isAppletListTarget(a.assignment)) ||
                (a.view === 'gesture-assignments' &&
                  isManagementGestureMethodTarget(a.assignment))))
          )
        )
          throw Error('Invalid management operation');
        return await this.options.manage(a);
      }
      const result = await current.act(action);
      return displayRequest && !connected() ? { pageClosed: true } : result;
    } catch (error) {
      if (displayRequest && error instanceof AssetReadCancelled && !connected())
        return { pageClosed: true };
      throw error;
    } finally {
      if (this.current === current) this.refresh(undefined, true);
    }
  }
  allowNavigation() {
    const decision = this.current?.allowNavigation?.();
    // A navigation request is explicit even when background model updates are suspended.
    if (decision) this.refresh(undefined, true);
    return decision;
  }
  close(id?: string) {
    if (id !== undefined && id !== this.current?.id) return;
    const current = this.current;
    this.current = undefined;
    this.previous = undefined;
    this.revision = -1;
    this.visible = false;
    current?.dispose?.();
  }
  refresh(kinds?: readonly HostPageModel['kind'][], explicit = false) {
    const current = this.current;
    if (!current) return;
    if (!this.matches(current)) {
      this.close();
      return;
    }
    if (!this.options.ready()) return;
    const visible = this.options.visible?.() ?? true;
    const visibilityChanged = visible !== this.visible;
    // Mark the transition before a controller can synchronously request another refresh.
    this.visible = visible;
    current.visible?.(visible);
    // Startup cannot show the window until the renderer receives its first model.
    if (
      this.revision !== -1 &&
      !visibilityChanged &&
      ((!visible && !explicit) || (kinds && !kinds.includes(current.kind)))
    )
      return;
    const model = current.snapshot();
    if (model.revision === this.revision) return;
    this.revision = model.revision;
    const previous = this.previous;
    this.previous = current.projectUpdate ? model : undefined;
    this.options.changed((previous && current.projectUpdate?.(previous, model)) ?? model);
  }
  dispose() {
    this.close();
  }
}
