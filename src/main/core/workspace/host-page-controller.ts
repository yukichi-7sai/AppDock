import type {
  HostPageAction,
  HostPageModel,
  HostPageRequest,
  HostPageUpdate,
} from '../../../shared/host-pages';

/** Host-owned page state and operations, independent of renderer layout. */
export interface HostPageController {
  readonly id: string;
  readonly route: string;
  readonly kind: HostPageModel['kind'];
  snapshot(): HostPageModel;
  projectUpdate?(previous: HostPageModel, current: HostPageModel): HostPageUpdate;
  act(action: HostPageAction): Promise<unknown>;
  /** Read-only asset loads may finish while a host dialog blocks user actions. */
  passive?(action: HostPageAction): boolean;
  /** Only actions belonging to a dialog already opened by this page may bypass its background lock. */
  dialogAction?(action: HostPageAction): boolean;
  /** A pending decision must reach the renderer even while the native window is hidden. */
  allowNavigation?(): Promise<boolean> | undefined;
  update?(request: HostPageRequest): void;
  visible?(visible: boolean): void;
  dispose?(): void;
}
