import { hostText } from '../../../shared/i18n';
import { barEntries, type BarItem } from '../../../shared/bar-layout';
import type { RegisteredImageRef } from '../../../shared/registered-images';
import { randomUUID } from 'node:crypto';
import {
  titlebarCommands,
  titlebarButtonIcon,
  titlebarSides,
  type TitlebarBuiltin,
  type TitlebarLayout,
} from '../../../shared/titlebar';
import type { UiCommand } from '../../../shared/commands';
import type {
  TitlebarButton,
  TitlebarView,
  WindowBarAction,
  WindowBarModel,
  WindowBarRegion,
} from '../../../shared/window-bars';

const builtinByCommand = new Map<string, TitlebarBuiltin>(
  (Object.keys(titlebarCommands) as TitlebarBuiltin[]).map((key) => [titlebarCommands[key], key]),
);
type Operation = keyof WindowBarModel['actions'];
type Receipt = { action: string; promise: Promise<unknown>; completed?: number };
/** Projects window/update services; no native View or renderer implementation belongs here. */
export class WindowBars {
  private catalog?: { commands: readonly UiCommand[]; byId: Map<string, UiCommand> };
  private ids = new Map<Operation, string>();
  private revisions = new Map<WindowBarRegion, { signature: string; revision: number }>();
  private requests = new Map<string, Receipt>();
  constructor(
    private options: {
      state(): Omit<
        WindowBarModel,
        'schemaVersion' | 'contextId' | 'region' | 'revision' | 'actions'
      >;
      titlebar(): {
        layout: TitlebarLayout;
        showName: boolean;
        showMark: boolean;
        commands: readonly UiCommand[];
      };
      image?(ref: RegisteredImageRef): { load(): Promise<string>; monochrome: boolean } | undefined;
      history?(): import('../../../shared/navigation').HistoryAvailability;
      run(operation: Operation): Promise<unknown>;
    },
  ) {}

  async asset(id: unknown) {
    const find = () =>
      barEntries(this.options.titlebar().layout, titlebarSides).find(
        (item) => item.image && item.image.file.slice('@assigned/'.length) === id,
      )?.image;
    const ref = find();
    const source = ref && this.options.image?.(ref);
    if (!source) throw Error('Unknown titlebar image');
    const dataUrl = await source.load();
    if (!find()) throw Error('Stale titlebar image');
    return { dataUrl, monochrome: source.monochrome };
  }

  snapshot(region: WindowBarRegion): WindowBarModel {
    const state = this.options.state();
    const history = region === 'titlebar' ? this.options.history?.() : undefined;
    let titlebar: TitlebarView | undefined;
    const configured = new Set<Operation>();
    if (region === 'titlebar') {
      const { layout, showName, showMark, commands } = this.options.titlebar();
      titlebar = { left: [], right: [], showName, showMark };
      if (commands !== this.catalog?.commands)
        this.catalog = {
          commands,
          byId: new Map(commands.map((command) => [command.id, command])),
        };
      const visual = (item: BarItem) => {
        return {
          ...(item?.icon && { icon: item.icon }),
          ...(item.displayStyle && { displayStyle: item.displayStyle }),
          ...(item?.image && { assetId: item.image.file.slice('@assigned/'.length) }),
        };
      };
      const button = (item: BarItem): TitlebarButton => {
        const { id } = item;
        const commandId = item.commandId ?? id;
        const builtin = builtinByCommand.get(commandId);
        const command = this.catalog!.byId.get(commandId);
        const operation: TitlebarButton['operation'] = builtin ?? `command:${commandId}`;
        const available =
          builtin === 'back' || builtin === 'forward'
            ? history?.[builtin]
            : builtin || (command?.available && !command.hidden && !command.missing);
        if (available && !state.update.busy) configured.add(operation);
        return {
          id,
          title: item.title ?? command?.title ?? commandId,
          operation,
          ...(item.title && {
            displayStyle: builtin && builtin !== 'palette' ? ('icon' as const) : ('both' as const),
          }),
          ...(builtin && {
            defaultIcon: titlebarButtonIcon(commandId, state.speechPlaybackEnabled),
          }),
          ...visual(item),
        };
      };
      for (const side of titlebarSides) {
        for (const item of layout[side]) {
          if (item.hidden || item.kind === 'separator') continue;
          const { id } = item;
          titlebar[side].push(
            item.kind === 'group'
              ? {
                  id,
                  title: item.title || hostText('settings.ribbonSettings.group'),
                  ...visual(item),
                  children: item
                    .children!.filter((child) => !child.hidden)
                    .map((child) =>
                      child.kind === 'separator'
                        ? {
                            id: child.id,
                            separator: true,
                            ...(child.title && {
                              title: child.title,
                            }),
                          }
                        : button(child),
                    ),
                }
              : button(item),
          );
        }
      }
    }
    const operations: Operation[] =
      region === 'titlebar'
        ? [
            ...configured,
            'minimize',
            'maximize',
            'close',
            ...(state.update.busy && state.update.cancellable ? ['cancel' as const] : []),
          ]
        : [
            'palette',
            'jobsActive',
            'jobsEnded',
            ...(state.jobs.attention ? ['jobsAttention' as const] : []),
            ...(!state.update.busy && !state.update.blocked ? ['update' as const] : []),
            ...(state.update.busy && state.update.cancellable ? ['cancel' as const] : []),
          ];
    if (region === 'titlebar') {
      for (const key of this.ids.keys())
        if (key.startsWith('command:') && !configured.has(key)) this.ids.delete(key);
    }
    const actions: WindowBarModel['actions'] = {};
    for (const key of operations) {
      if (!this.ids.has(key)) this.ids.set(key, randomUUID());
      actions[key] = this.ids.get(key)!;
    }
    const signature = JSON.stringify([state, titlebar, actions]);
    const previous = this.revisions.get(region);
    const revision = (previous?.revision ?? 0) + (previous?.signature === signature ? 0 : 1);
    this.revisions.set(region, { signature, revision });
    return {
      schemaVersion: 1,
      contextId: 'primary',
      region,
      revision,
      ...structuredClone(state),
      ...(titlebar && { titlebar }),
      actions,
    };
  }

  invoke(region: WindowBarRegion, session: string, request: WindowBarAction): Promise<unknown> {
    if (
      !request ||
      request.sessionId !== session ||
      typeof request.requestId !== 'string' ||
      !/^[a-zA-Z0-9-]{1,100}$/.test(request.requestId) ||
      typeof request.actionId !== 'string'
    )
      throw Error('Invalid window bar action');
    const now = Date.now();
    for (const [id, value] of this.requests)
      if (value.completed !== undefined && now - value.completed > 120000) this.requests.delete(id);
    const key = session + ':' + request.requestId;
    const existing = this.requests.get(key);
    if (existing) {
      if (existing.action !== request.actionId) throw Error('Conflicting window bar request');
      return existing.promise;
    }
    const actions = this.snapshot(region).actions;
    const operation = (Object.keys(actions) as Operation[]).find(
      (key) => actions[key] === request.actionId,
    );
    if (!operation) throw Error('Window bar action is unavailable');
    if (this.requests.size >= 512) throw Error('Window bar request limit reached');
    const receipt: Receipt = { action: request.actionId, promise: Promise.resolve() };
    receipt.promise = Promise.resolve()
      .then(() => {
        if (this.snapshot(region).actions[operation] !== request.actionId)
          throw Error('Window bar action is no longer available');
        return this.options.run(operation);
      })
      .finally(() => {
        receipt.completed = Date.now();
      });
    this.requests.set(key, receipt);
    return receipt.promise;
  }

  disconnect(session: string) {
    for (const key of this.requests.keys())
      if (key.startsWith(session + ':')) this.requests.delete(key);
  }
}
