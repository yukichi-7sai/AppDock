import { ribbonDisplayStyles, type BarItem } from '../../../shared/bar-layout';
import { hostText } from '../../../shared/i18n';
import type { Settings, SettingsSnapshot, ExtensionSnapshot } from '../../../shared/contracts';
import { ribbonItems, orderRibbon } from '../../../shared/ribbon-items';
import { SettingsConflictError, type SettingsStore } from '../settings/settings';
import { SettingsCommands, SettingsCommandError } from '../settings/settings-commands';
import type { AutomationCommand } from '../automation/automation-commands';
import {
  ribbonIndex,
  editRibbon,
  RibbonLayoutError,
  ribbonRetainedIds,
  ribbonPresentation,
} from '../../../shared/ribbon-layout';
import { ribbonGroupIcons } from '../../../shared/ribbon';
import { createDefaultSettings } from '../../../shared/settings-schema';

type Layout = Settings['ribbon'];
const commandId = 'appdock.ribbon.update';
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const exact = (v: unknown, keys: string[]): v is Record<string, unknown> =>
  object(v) && Object.keys(v).every((k) => keys.includes(k));
const invalid = () =>
  new SettingsCommandError(
    'INVALID_ARGUMENT',
    hostText('services.ribbonCommands.invalidArguments'),
  );
const idSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 190,
  description: 'ribbon.getで取得したリボンID。コマンドIDではありません。',
};
const placementSchema = { type: 'string', enum: ['top', 'bottom'] };
const registeredImageSchema = {
  anyOf: [
    { type: 'null' },
    {
      type: 'object',
      properties: { file: { type: 'string', minLength: 1, maxLength: 180 } },
      required: ['file'],
      additionalProperties: false,
    },
  ],
};
const operation = (kind: string, properties: Record<string, unknown>, optional: string[] = []) => ({
  type: 'object',
  properties: { kind: { const: kind }, ...properties },
  required: ['kind', ...Object.keys(properties).filter((key) => !optional.includes(key))],
  additionalProperties: false,
});
// Limit external reads to the documented fields, retaining extra local fields on save.
const layoutOf = (settings: Settings): Layout => {
  const { top, bottom, rightClickCommand } = settings.ribbon;
  return structuredClone({
    top,
    bottom,
    ...(rightClickCommand !== undefined && { rightClickCommand }),
  });
};
export class RibbonCommands {
  constructor(
    private options: {
      settings: SettingsStore;
      settingsCommands: SettingsCommands;
      save(value: Settings, revision: number): SettingsSnapshot;
      ribbonApplets?(): ExtensionSnapshot[];
    },
  ) {}
  commands(): AutomationCommand[] {
    return [
      {
        id: commandId,
        title: hostText('services.ribbonCommands.title'),
        appletId: null,
        available: true,
        unavailableReason: null,
        completion: 'settingsSaved',
        permission: 'ribbon.write',
        inputSchema: {
          type: 'object',
          properties: {
            expectedRevision: { type: 'string', description: 'ribbon.getで取得したrevision' },
            dryRun: { type: 'boolean', description: '保存せず結果を検証する' },
            operations: {
              type: 'array',
              minItems: 1,
              maxItems: 100,
              items: {
                oneOf: [
                  operation('update', {
                    id: idSchema,
                    changes: {
                      type: 'object',
                      properties: { visible: { type: 'boolean' }, placement: placementSchema },
                      minProperties: 1,
                      additionalProperties: false,
                    },
                  }),
                  operation('reorder', {
                    placement: placementSchema,
                    ids: {
                      type: 'array',
                      items: idSchema,
                      uniqueItems: true,
                      description:
                        '指定配置の全itemsのID。非表示/無効Appletも含む。retainedIdsは含めない。',
                    },
                  }),
                  operation('addSeparator', {
                    id: {
                      type: 'string',
                      pattern: '^separator:[a-z0-9][a-z0-9-]{0,79}$',
                      description: '一意なseparator:<stable-id>',
                    },
                    placement: placementSchema,
                  }),
                  operation('removeSeparator', { id: idSchema }),
                  operation('updateSeparator', {
                    id: idSchema,
                    changes: {
                      type: 'object',
                      properties: { title: { type: 'string', maxLength: 80 } },
                      required: ['title'],
                      additionalProperties: false,
                    },
                  }),
                  operation('removeMissing', { id: idSchema }),
                  operation(
                    'addButton',
                    {
                      id: idSchema,
                      title: { type: 'string', minLength: 1, maxLength: 80 },
                      icon: { enum: ribbonGroupIcons },
                      commandId: { type: 'string', minLength: 1, maxLength: 180 },
                      displayStyle: { type: 'string', enum: ribbonDisplayStyles },
                      iconOnly: { type: 'boolean' },
                      image: registeredImageSchema,
                      placement: placementSchema,
                    },
                    ['displayStyle', 'iconOnly', 'image'],
                  ),
                  operation('updateButton', {
                    id: idSchema,
                    changes: {
                      type: 'object',
                      minProperties: 1,
                      additionalProperties: false,
                      properties: {
                        title: { type: 'string', minLength: 1, maxLength: 80 },
                        icon: { enum: ribbonGroupIcons },
                        commandId: { type: 'string', minLength: 1, maxLength: 180 },
                        displayStyle: { type: 'string', enum: ribbonDisplayStyles },
                        iconOnly: { type: 'boolean' },
                        image: registeredImageSchema,
                      },
                    },
                  }),
                  operation('removeButton', { id: idSchema }),
                  operation('setRightClickCommand', {
                    commandId: { type: 'string', minLength: 1, maxLength: 180 },
                  }),
                  operation('updateItem', {
                    id: idSchema,
                    changes: {
                      type: 'object',
                      minProperties: 1,
                      additionalProperties: false,
                      properties: {
                        title: { type: 'string', maxLength: 80 },
                        icon: { anyOf: [{ enum: ribbonGroupIcons }, { type: 'null' }] },
                        displayModeIcons: {
                          anyOf: [
                            { type: 'null' },
                            {
                              type: 'object',
                              additionalProperties: false,
                              properties: Object.fromEntries(
                                ['compact', 'expanded'].map((mode) => [
                                  mode,
                                  {
                                    type: 'object',
                                    additionalProperties: false,
                                    properties: {
                                      icon: {
                                        anyOf: [{ enum: ribbonGroupIcons }, { type: 'null' }],
                                      },
                                      image: registeredImageSchema,
                                    },
                                  },
                                ]),
                              ),
                            },
                          ],
                        },
                        displayStyle: { type: 'string', enum: ribbonDisplayStyles },
                        iconOnly: { type: 'boolean' },
                        image: registeredImageSchema,
                      },
                    },
                  }),
                  operation(
                    'addGroup',
                    {
                      id: idSchema,
                      title: { type: 'string', maxLength: 80 },
                      icon: { enum: ribbonGroupIcons },
                      expansion: { enum: ['persistent', 'temporary'] },
                      placement: placementSchema,
                      displayStyle: { type: 'string', enum: ribbonDisplayStyles },
                      iconOnly: { type: 'boolean' },
                      image: registeredImageSchema,
                      color: {
                        anyOf: [{ type: 'string', pattern: '^#[a-fA-F0-9]{6}$' }, { type: 'null' }],
                      },
                    },
                    ['displayStyle', 'iconOnly', 'color', 'image'],
                  ),
                  operation('updateGroup', {
                    id: idSchema,
                    changes: {
                      type: 'object',
                      minProperties: 1,
                      additionalProperties: false,
                      properties: {
                        title: { type: 'string', maxLength: 80 },
                        icon: { enum: ribbonGroupIcons },
                        expansion: { enum: ['persistent', 'temporary'] },
                        displayStyle: { type: 'string', enum: ribbonDisplayStyles },
                        iconOnly: { type: 'boolean' },
                        image: registeredImageSchema,
                        color: {
                          anyOf: [
                            { type: 'string', pattern: '^#[a-fA-F0-9]{6}$' },
                            { type: 'null' },
                          ],
                        },
                      },
                    },
                  }),
                  operation('ungroup', { id: idSchema }),
                  operation('reorderChildren', {
                    id: idSchema,
                    ids: { type: 'array', uniqueItems: true, items: idSchema },
                  }),
                  {
                    type: 'object',
                    additionalProperties: false,
                    required: ['kind', 'id', 'parentId', 'beforeId'],
                    properties: {
                      kind: { const: 'moveItem' },
                      id: idSchema,
                      parentId: { anyOf: [idSchema, { type: 'null' }] },
                      beforeId: { anyOf: [idSchema, { type: 'null' }] },
                      placement: placementSchema,
                    },
                  },
                  operation('reset', {}),
                ],
              },
            },
          },
          required: ['expectedRevision', 'operations'],
          additionalProperties: false,
        },
      },
    ];
  }
  private catalog(layout: Layout) {
    return orderRibbon(
      ribbonItems(this.options.ribbonApplets?.() ?? [], layout),
      [...layout.top, ...layout.bottom].map((row) => row.id),
    );
  }
  private describe(layout: Layout, commands?: { id: string; available: boolean }[]) {
    const applets = this.options.ribbonApplets?.() ?? [];
    const catalog = this.catalog(layout);
    const index = ribbonIndex(layout);
    const items = catalog.map((item) => {
      const allowedCommand =
        item.command && commands?.find((c) => c.id === item.command!.commandId);
      const row = index.rows.get(item.id);
      const enabled =
        item.command && commands
          ? !!allowedCommand?.available
          : item.extensionId
            ? applets.find((a) => a.id === item.extensionId)?.enabled === true
            : true;
      const visible = !row?.hidden;
      return {
        id: item.id,
        title:
          item.command && commands && !allowedCommand && !row?.title
            ? hostText('settings.ribbonSettings.command')
            : ribbonPresentation(layout, item, index).title,
        kind: item.kind ?? (item.extensionId ? 'page' : 'builtin'),
        appletId: item.extensionId ?? null,
        pageId: item.pageId ?? null,
        parentId: index.parents.get(item.id)?.id ?? null,
        placement:
          index.placements.get(item.id) ??
          item.contribution?.defaultPlacement ??
          item.defaultPlacement ??
          'top',
        visible,
        enabled,
        displayed: visible && !index.parents.get(item.id)?.hidden && enabled,
      };
    });
    const permitted = (row: BarItem): BarItem => {
      const { commandId, children, ...rest } = row;
      return {
        ...rest,
        ...(commandId && commands?.some((c) => c.id === commandId) && { commandId }),
        ...(children && { children: children.map(permitted) }),
      };
    };
    return {
      layout: commands
        ? {
            ...layout,
            top: layout.top.map(permitted),
            bottom: layout.bottom.map(permitted),
            ...(layout.rightClickCommand !== undefined
              ? {
                  rightClickCommand: commands.some((c) => c.id === layout.rightClickCommand)
                    ? layout.rightClickCommand
                    : undefined,
                }
              : {}),
          }
        : layout,
      items,
      retainedIds: ribbonRetainedIds(layout, catalog),
    };
  }
  get(commands?: { id: string; available: boolean }[]) {
    return {
      ...this.describe(layoutOf(this.options.settings.value), commands),
      revision: this.options.settingsCommands.revision(),
      warning: this.options.settings.syncError ?? null,
    };
  }
  execute(args: unknown, commands?: { id: string; available: boolean }[]) {
    if (
      !exact(args, ['operations', 'expectedRevision', 'dryRun']) ||
      typeof args.expectedRevision !== 'string' ||
      !Array.isArray(args.operations) ||
      !args.operations.length ||
      args.operations.length > 100 ||
      (args.dryRun !== undefined && typeof args.dryRun !== 'boolean')
    )
      throw invalid();
    this.options.settingsCommands.checkRevision(args.expectedRevision);
    const store = this.options.settings,
      before = layoutOf(store.value);
    let next = structuredClone(before);
    try {
      for (const op of args.operations) {
        if (!object(op)) throw invalid();
        next = editRibbon(next, this.catalog(next), op, createDefaultSettings().ribbon);
      }
    } catch (error) {
      if (error instanceof SettingsCommandError) throw error;
      if (error instanceof RibbonLayoutError)
        throw new SettingsCommandError(error.code, error.message);
      throw invalid();
    }
    const changed = JSON.stringify(before) !== JSON.stringify(next);
    if (changed && args.dryRun !== true) {
      try {
        this.options.save(
          {
            ...structuredClone(store.value),
            ribbon: { ...structuredClone(store.value.ribbon), ...next },
          },
          store.revision,
        );
      } catch (error) {
        if (error instanceof SettingsCommandError) throw error;
        if (error instanceof SettingsConflictError)
          throw new SettingsCommandError(
            'REVISION_CONFLICT',
            hostText('services.settingsCommands.refreshChanges'),
          );
        throw new SettingsCommandError(
          'SAVE_FAILED',
          hostText('services.ribbonCommands.saveFailed'),
        );
      }
    }
    return {
      ...this.describe(next, commands),
      dryRun: args.dryRun === true,
      changed,
      revision: this.options.settingsCommands.revision(),
      warning: store.syncError ?? null,
      applies: 'ribbonChanged',
      message: hostText('services.ribbonCommands.savedEffect'),
    };
  }
}
