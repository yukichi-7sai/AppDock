import { randomUUID } from 'node:crypto';
import type { OverlayController } from './overlay-controller';
import type { OverlayAction, TitlebarMenuModel } from '../../../shared/overlays';
import type {
  TitlebarMenuAnchor,
  TitlebarMenuEntry,
  TitlebarMenuExit,
  WindowBarAction,
  WindowBarModel,
} from '../../../shared/window-bars';

export class TitlebarMenuSession implements OverlayController {
  readonly id = randomUUID();
  readonly kind = 'titlebar-group';
  private current?: TitlebarMenuModel;
  private barRevision = -1;
  private placement = '';
  private closed = false;
  private onClose = () => {};

  constructor(
    private options: {
      model(): WindowBarModel;
      invoke(action: Omit<WindowBarAction, 'sessionId'>): Promise<unknown>;
      selected(id: string): void;
      finished(restore?: { id: string; exit: TitlebarMenuExit }): void;
      failed(error: unknown): void;
    },
    private anchors: TitlebarMenuAnchor[],
  ) {}

  get sourceId() {
    return this.current?.content.anchor.id;
  }

  private group(model: WindowBarModel, id: string) {
    if (model.update.busy || !model.titlebar) return;
    const item = [...model.titlebar.left, ...model.titlebar.right].find((item) => item.id === id);
    if (item && 'children' in item && item.children.some((child) => !('separator' in child)))
      return item;
  }

  show(id: string, entry: TitlebarMenuEntry, anchors = this.anchors) {
    return this.project(this.options.model(), id, entry, anchors);
  }

  private placementOf(model: WindowBarModel) {
    return JSON.stringify(
      [model.titlebar?.left, model.titlebar?.right].map((items) =>
        items?.map(({ id, title, displayStyle, icon, assetId }) => [
          id,
          title,
          displayStyle,
          icon,
          assetId,
        ]),
      ),
    );
  }

  private project(
    model: WindowBarModel,
    id: string,
    entry: TitlebarMenuEntry,
    anchors: TitlebarMenuAnchor[],
  ) {
    if (this.closed) return false;
    const group = this.group(model, id);
    const anchor = anchors.find((value) => value.id === id);
    if (!group || !anchor) return false;
    this.anchors = anchors;
    this.barRevision = model.revision;
    this.placement = this.placementOf(model);
    this.current = {
      schemaVersion: 1,
      id: this.id,
      contextId: 'primary',
      kind: this.kind,
      dark: model.dark,
      modal: false,
      revision: (this.current?.revision ?? 0) + 1,
      content: {
        anchor,
        title: group.title,
        entry,
        items: group.children.map((item) =>
          'separator' in item
            ? item
            : {
                id: item.id,
                title: item.title,
                icon: item.icon,
                defaultIcon: item.defaultIcon,
                displayStyle: item.displayStyle,
                assetId: item.assetId,
                actionId: model.actions[item.operation],
              },
        ),
      },
    };
    return true;
  }

  snapshot() {
    const current = this.current!;
    const model = this.options.model();
    if (
      !this.closed &&
      model.revision !== this.barRevision &&
      (this.placement !== this.placementOf(model) ||
        !this.project(model, current.content.anchor.id, current.content.entry, this.anchors))
    )
      this.cancel('source-changed');
    return this.current!;
  }

  onClosed(callback: () => void) {
    this.onClose = callback;
  }

  cancel(_reason: string, exit?: TitlebarMenuExit) {
    if (this.closed) return;
    this.closed = true;
    this.onClose();
    const id = this.sourceId;
    this.options.finished(id && exit ? { id, exit } : undefined);
  }

  async act(action: OverlayAction) {
    if (this.closed || !action || action.id !== this.id) throw Error('Stale titlebar menu session');
    if (action.type === 'dismiss') {
      this.cancel('dismissed');
      return;
    }
    if (!('groupId' in action) || action.groupId !== this.sourceId) return;
    if (action.type === 'titlebarClose' && ['opener', 'next', 'previous'].includes(action.exit)) {
      this.cancel('dismissed', action.exit);
      return;
    }
    const snapshot = this.snapshot();
    if (this.closed) return;
    if (action.type === 'titlebarMove' && (action.direction === -1 || action.direction === 1)) {
      const index = this.anchors.findIndex((anchor) => anchor.id === this.sourceId);
      for (let step = 1; step < this.anchors.length; step++) {
        const next = (index + action.direction * step + this.anchors.length) % this.anchors.length;
        if (this.show(this.anchors[next].id, 'pointer')) {
          this.options.selected(this.anchors[next].id);
          return;
        }
      }
    }
    if (
      action.type !== 'titlebarChoose' ||
      typeof action.actionId !== 'string' ||
      !snapshot.content.items.some(
        (item) => 'actionId' in item && item.actionId === action.actionId,
      )
    )
      return;
    try {
      const operation = this.options.invoke({
        actionId: action.actionId,
        requestId: action.requestId,
      });
      this.cancel('selected', 'opener');
      await operation;
    } catch (error) {
      this.options.failed(error);
    }
  }
}
