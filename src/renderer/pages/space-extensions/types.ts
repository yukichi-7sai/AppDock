import { associationEnabled } from '../../../shared/core-plugins/space-extensions';
import { spaceFileSuffix } from '../../../shared/space-extensions';
import type { ComponentType, ReactNode, RefObject } from 'react';
import type { ExtensionCall, ExtensionSnapshot } from '../../../shared/space-extensions';
import type { SpaceEntry, SpacePageModel, SpacePageAction } from '../space-presentation';
import type { PagePaneSlot } from '../../page-panes/PagePaneLayout';
import type { ContextMenuItem } from '../../ui/context-menu/ContextMenu';
import type { useHostTranslation } from '../../HostTranslation';
import type { IconName } from '../../Icon';

export interface SelectionSnapshot {
  folder: string;
  entries: SpaceEntry[];
  primary?: SpaceEntry;
}
export interface SpaceActionResult {
  ok?: boolean;
  viewRevision?: number;
  error?: string;
  active?: boolean;
  source?: string;
  text?: string;
  token?: string;
  highlight?: import('../../../shared/space-code-highlight').SpaceCodeHighlight;
  editToken?: string;
  editedId?: string;
  field?: string;
  previewToken?: string;
  selectedOnly?: boolean;
  entries?: SpaceEntry[];
  undo?: SpacePageModel['content']['undo'];
  [key: string]: unknown;
}
export interface ModuleContext {
  module: ExtensionSnapshot;
  model: SpacePageModel;
  t: ReturnType<typeof useHostTranslation>['t'];
  root: RefObject<HTMLElement | null>;
  selection: SelectionSnapshot;
  call(
    call: ExtensionCall,
    quiet?: boolean,
    source?: HTMLElement | null,
  ): Promise<SpaceActionResult>;
  view(patch: Extract<SpacePageAction, { command: 'view' }>['patch']): Promise<SpaceActionResult>;
  openFile(entry: SpaceEntry): void;
  filesFocused(): boolean;
  select(keys: string[], notify: boolean): void;
  focus(key: string): HTMLElement | null;
  overlay(node: ReactNode): void;
  active(): boolean;
}
export interface SpaceRightPane extends Omit<PagePaneSlot, 'onWidth'> {
  saveWidth(width: number): Promise<SpaceActionResult>;
}

export interface SpacePanelAction {
  id: string;
  icon: IconName;
  label: string;
  open(): Promise<SpaceActionResult>;
}

export interface SpaceModuleUI {
  id: string;
  selectionChanged?(context: ModuleContext, signal: AbortSignal): void;
  status?(ctx: ModuleContext): ReactNode;
  right?: {
    actions(ctx: ModuleContext): readonly SpacePanelAction[];
    pane(
      ctx: ModuleContext,
      columnOutlet: HTMLDivElement | null,
      onClose: () => void,
    ): (SpaceRightPane & { actionId: string; openRevision?: number; column?: SpaceRightPane }) | undefined;
    close(ctx: ModuleContext): Promise<SpaceActionResult>;
  };
  accepts?(entry: SpaceEntry): boolean;
  probe?(ctx: ModuleContext, entry: SpaceEntry, signal?: AbortSignal): Promise<boolean>;
  open?(ctx: ModuleContext, entry: SpaceEntry, opener: HTMLElement | null): void;
  menu?(
    ctx: ModuleContext,
    entries: SpaceEntry[],
    pointed: string | undefined,
    opener: HTMLElement,
    selectionSize: number,
  ): ContextMenuItem[];
  bottom?: ComponentType<{ ctx: ModuleContext; entry?: SpaceEntry; panelId: string }>;
  previewToolbar?(ctx: ModuleContext, entry: SpaceEntry): ReactNode;
  hidePreviewHeading?: boolean;
  resizeBottom?: boolean;
  persistent?(ctx: ModuleContext): boolean;
}
export interface MountedModule {
  ui: SpaceModuleUI;
  ctx: ModuleContext;
}
export const reference = ({ rootId, key, generation }: SpaceEntry) => ({ rootId, key, generation });
export function previewCandidates(modules: MountedModule[], entry: SpaceEntry) {
  const suffix = spaceFileSuffix(entry.name);
  return modules
    .filter(
      ({ ctx, ui }) =>
        !entry.directory &&
        ui.bottom &&
        associationEnabled(ctx.module, 'file', suffix) &&
        (ui.accepts?.(entry) ?? true),
    )
    .sort((a, b) => a.ctx.module.previewRank - b.ctx.module.previewRank);
}
export async function acceptsPreview(candidate: MountedModule, entry: SpaceEntry, signal?: AbortSignal) {
  if (signal?.aborted || !candidate.ctx.active()) return false;
  const accepts = !candidate.ui.probe || (await candidate.ui.probe(candidate.ctx, entry, signal));
  return accepts && candidate.ctx.active() && !signal?.aborted;
}

export async function resolvePreview(
  candidates: MountedModule[],
  entry: SpaceEntry,
  signal?: AbortSignal,
) {
  for (const candidate of candidates) {
    if (signal?.aborted) return;
    if (await acceptsPreview(candidate, entry, signal)) return candidate;
  }
}
