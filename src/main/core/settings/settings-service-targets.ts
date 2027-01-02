import type { Settings, SettingDefinition, ExtensionSnapshot } from '../../../shared/contracts';
import { hostText } from '../../../shared/i18n';
import { parseAiSettings } from '../../../shared/ai';
import { sameSetting } from '../../../shared/settings-defaults';
import { settingInputSchema } from '../../../shared/settings-commands';
import { hostSettingItem, appletCommonDescriptions } from '../../../shared/settings-catalog';
import { createDefaultSettings } from '../../../shared/settings-schema';
import {
  validateMcpSetting,
  mcpSettingPublished,
  mcpSettingSupported,
} from '../../../shared/mcp-setting-fields';
import { appletCommonDefinitions } from '../../../shared/applet-common-settings';
import { appletEnabled, defaultAppletEnabled } from '../../../shared/applet-state';
import { managedApplets, reorderManagedApplets } from '../../../shared/applet-management';
import { AppletManagementError } from '../extensions/applet-management';
import {
  commandTriggerSettingDefinitions,
  getCommandTriggerOptions,
  parseCommandTriggerOptions,
} from '../../../shared/command-trigger-options';
import { SettingsConflictError } from './settings';
import {
  SettingsTargetError,
  type SettingsFieldTarget,
  type SettingsListTarget,
  type SettingsTarget,
} from './settings-target-types';
import { parseImageAiSettings } from '../../../shared/image-ai';
import { launchSettingsTarget } from './settings-launch-target';
import { settingsUiFields, settingsUiGroup } from '../../../shared/settings-mcp-access';
import {
  assign,
  at,
  fail,
  object,
  project,
  updateRecord,
  type Field,
  type RecordValue,
  type ServiceTargetOptions,
  type Target,
} from './settings-service-target-helpers';
import {
  buildAiConnectionsTarget,
  buildAiConnectionTarget,
  buildAiGeneralTarget,
  buildImageAiConnectionsTarget,
  buildImageAiConnectionTarget,
  buildImageAiGeneralTarget,
} from './settings-generation-targets';
import {
  buildTtsConnectionsTarget,
  buildTtsTarget,
  buildTtsVoicesTarget,
} from './settings-tts-targets';
import {
  buildNotificationPolicyTarget,
  buildNotificationSoundTarget,
  buildNotificationSpeechTarget,
} from './settings-notification-targets';

/** Host-owned projections use existing parsers, preference editing, storage and service guards. */
export class SettingsServiceTargets {
  constructor(private options: ServiceTargetOptions) {}
  targets(): SettingsTarget[] {
    const createFieldTarget = (spec: Target) => this.target(spec);
    return [
      ...[
        this.updates(),
        this.commandTriggerOptions(),
        ...(this.options.applets?.() ?? [])
          .filter((applet) => !applet.collection && applet.sourceKind !== 'builtin')
          .map((applet) => this.appletUpdateSource(applet)),
        ...(this.options.applets?.() ?? [])
          .filter((applet) => !applet.collection && applet.sourceKind !== 'builtin')
          .map((applet) => this.appletCommon(applet)),
        ...(this.options.imageAi
          ? [
              buildImageAiGeneralTarget(this.options),
              ...parseImageAiSettings(this.options.settings.value.imageAi).connections.map((c) =>
                buildImageAiConnectionTarget(this.options, c.id),
              ),
            ]
          : []),
        buildAiGeneralTarget(this.options),
        ...parseAiSettings(this.options.settings.value.ai).connections.map((connection) =>
          buildAiConnectionTarget(this.options, connection.id),
        ),
        buildTtsTarget(this.options),
        buildNotificationSpeechTarget(this.options),
        buildNotificationSoundTarget(this.options),
        ...this.options
          .notifications()
          .map((type) => buildNotificationPolicyTarget(this.options, type)),
      ].map(createFieldTarget),
      buildAiConnectionsTarget(this.options),
      ...(this.options.imageAi ? [buildImageAiConnectionsTarget(this.options)] : []),
      buildTtsConnectionsTarget(this.options, createFieldTarget),
      buildTtsVoicesTarget(this.options, createFieldTarget),
      this.appletOrder(),
    ];
  }
  private target(spec: Target): SettingsFieldTarget {
    const applies = (key: string) =>
      spec.applies?.(key) ??
      (spec.category === 'image-ai'
        ? 'imageAiSettingsChanged'
        : spec.category === 'ai'
          ? 'aiSettingsChanged'
          : spec.category === 'tts'
            ? 'ttsSettingsChanged'
            : 'notificationPreferencesChanged');
    const readOverrides = (): RecordValue | undefined => {
      try {
        const raw = spec.overrides(
          spec.stored ? spec.stored() : this.options.settings.storedValue(),
        );
        return { ...raw, ...(spec.guardRevision ? { $guard: spec.guardRevision() } : {}) };
      } catch {
        return undefined;
      }
    };
    return {
      targetId: spec.id,
      ui: spec.ui,
      ownerId: spec.ownerId ?? 'appdock',
      title: spec.title,
      category: spec.category,
      available: true,
      fields: spec.fields,
      values: () => spec.values(this.options.settings.value),
      overrides: readOverrides,
      inputSchema: (field) => (field as Field).schema ?? settingInputSchema(field),
      writable: (field) => (field as Field).writable !== false,
      resettable: (field) => (field as Field).resettable !== false,
      inheritable: (field) => (field as Field).inherit !== false,
      schemaContext: () => spec.context,
      applies,
      plan: (changes, reset, revision) => {
        this.options.checkRevision(revision);
        const store = this.options.settings,
          before = spec.values(store.value),
          original = readOverrides();
        let actual: RecordValue;
        try {
          actual = spec.normalize?.(changes) ?? { ...changes };
        } catch {
          return fail();
        }
        const resets = new Set(reset);
        for (const field of spec.fields) {
          if (Object.hasOwn(actual, field.key)) {
            if (
              field.type === 'select' &&
              !field.options?.some((option) => option.value === actual[field.key])
            )
              fail();
            if (field.writable === false && !sameSetting(before[field.key], actual[field.key]))
              fail('LOCAL_ACTION_REQUIRED');
            if (
              field.inherit !== false &&
              field.resetWhenDefault !== false &&
              field.default !== undefined &&
              sameSetting(actual[field.key], field.default)
            ) {
              delete actual[field.key];
              resets.add(field.key);
            }
          }
          if (resets.has(field.key) && field.resettable === false) fail();
        }
        let next: Settings;
        try {
          next = this.options.validate(
            spec.replace(structuredClone(store.value), actual, [...resets]),
          );
          spec.guard?.(next);
        } catch (error) {
          if (error instanceof SettingsTargetError) throw error;
          return fail();
        }
        const after = spec.values(next),
          keys = [...new Set([...Object.keys(changes), ...reset])];
        const changed = keys.filter(
          (key) =>
            !sameSetting(before[key], after[key]) ||
            spec.hasDependentChanges?.(store.value, next, key) ||
            (resets.has(key) &&
              spec.fields.find((field) => field.key === key)?.inherit !== false &&
              original !== undefined &&
              Object.hasOwn(original, key)),
        );
        const overrides = original === undefined ? undefined : { ...original };
        if (overrides)
          for (const key of keys) {
            if (resets.has(key)) delete overrides[key];
            else overrides[key] = after[key];
          }
        const commit = () => {
          this.options.checkRevision(revision);
          spec.guard?.(next);
          if (!changed.length) return;
          try {
            this.options.save(
              next,
              store.revision,
              [...resets].some((key) => original !== undefined && Object.hasOwn(original, key))
                ? [
                    typeof spec.rewriteScope === 'function'
                      ? spec.rewriteScope()
                      : (spec.rewriteScope ??
                        (['ai', 'tts', 'imageAi'].some((key) =>
                          spec.id.startsWith('service.' + key),
                        )
                          ? 'device'
                          : 'shared')),
                  ]
                : [],
            );
          } catch (error) {
            if (error instanceof SettingsTargetError) throw error;
            if (error instanceof SettingsConflictError)
              throw new SettingsTargetError(
                'REVISION_CONFLICT',
                hostText('services.settingsCommands.refreshChanges'),
              );
            throw new SettingsTargetError(
              'SAVE_FAILED',
              hostText('services.settingsCommands.saveFailed'),
            );
          }
        };
        return {
          changed,
          before,
          values: after,
          overrides,
          applies: Object.fromEntries(changed.map((key) => [key, applies(key)])),
          commit,
        };
      },
    };
  }
  private updates(): Target {
    const defaults = createDefaultSettings().updates;
    const fields: Field[] = Object.entries(defaults)
      .filter(([, value]) => ['boolean', 'string', 'number'].includes(typeof value))
      .map(([key, value]) => ({
        key,
        title: hostSettingItem('about', key).title,
        description: hostSettingItem('about', key).description,
        type: typeof value as 'boolean' | 'string' | 'number',
        default: value,
        ...(key === 'hostSource' ? { maxLength: 4096 } : {}),
        ...(key === 'startupDelaySeconds'
          ? { schema: { type: 'integer', minimum: 0, maximum: 3600 } }
          : {}),
      }));
    return {
      id: 'service.updates',
      rewriteScope: () => this.options.settings.settingScope(['updates', 'hostSource']),
      ui: settingsUiFields('about'),
      title: hostSettingItem('about', 'updates').title,
      category: 'updates',
      fields,
      values: (settings) => project(settings.updates, fields),
      overrides: (raw) => project(raw.updates, fields),
      replace: (settings, changes, reset) => {
        for (const [key, value] of Object.entries(changes))
          validateMcpSetting(
            fields.find((field) => field.key === key)!,
            value,
          );
        updateRecord(settings.updates as unknown as RecordValue, changes, reset, fields);
        return settings;
      },
      applies: (key) =>
        key === 'checkHostOnAboutOpen'
          ? 'nextAboutOpen'
          : ['hostSource', 'allowSameVersion'].includes(key)
            ? 'nextUpdateCheck'
            : key === 'startupDelaySeconds'
              ? 'nextStart'
              : 'nextStartupCheck',
    };
  }
  private commandTriggerOptions(): Target {
    const defaults = getCommandTriggerOptions(createDefaultSettings()) as Record<string, unknown>;
    const fields: Field[] = commandTriggerSettingDefinitions()
      .filter(
        (field) =>
          mcpSettingPublished(field) &&
          (field.type === 'string-list' || mcpSettingSupported(field)),
      )
      .map((field) => ({
        ...field,
        default: defaults[field.key],
        ...(field.type === 'string-list'
          ? {
              schema: {
                type: 'array',
                items: { type: 'string', minLength: 1 },
              },
            }
          : {}),
      }));
    return {
      id: 'service.command-triggers',
      ui: settingsUiFields('command-triggers'),
      title: hostText('settings.commandTriggerOptions.title'),
      category: 'command-triggers',
      fields,
      applies: () => 'commandTriggerOptionsChanged',
      values: (settings) => project(getCommandTriggerOptions(settings), fields),
      overrides: (raw) => project(raw.commandTriggerOptions, fields),
      normalize: (changes) => {
        const normalized = parseCommandTriggerOptions({
          ...getCommandTriggerOptions(this.options.settings.value),
          ...changes,
        });
        return Object.fromEntries(
          Object.keys(changes).map((key) => [key, (normalized as Record<string, unknown>)[key]]),
        );
      },
      replace: (settings, changes, reset) => {
        const value = { ...getCommandTriggerOptions(settings) };
        updateRecord(value, changes, reset, fields);
        settings.commandTriggerOptions = parseCommandTriggerOptions(value);
        return settings;
      },
    };
  }
  private appletUpdateSource(applet: ExtensionSnapshot): Target {
    const defaults = applet.updateRepository ? `github:${applet.updateRepository}` : undefined;
    const fields: Field[] = [
      {
        key: 'updateSource',
        title: hostText('settings.updateSettings.sources'),
        type: 'string',
        maxLength: 4096,
        default: defaults,
      },
    ];
    return {
      id: 'service.updates.applet.' + Buffer.from(applet.id).toString('base64url'),
      ui: settingsUiFields('applet:' + applet.id),
      ownerId: applet.id,
      title: applet.displayName,
      category: 'updates',
      fields,
      values: (settings) => ({
        updateSource: settings.extensions[applet.id]?.updateSource ?? defaults,
      }),
      overrides: (raw) => project(object(raw.extensions)[applet.id], fields),
      replace: (settings, changes, reset) => {
        const entry = settings.extensions[applet.id] ?? { enabled: applet.enabled, settings: {} };
        updateRecord(entry as unknown as RecordValue, changes, reset, fields);
        settings.extensions[applet.id] = entry;
        return settings;
      },
      applies: () => 'nextUpdateCheck',
    };
  }
  private appletCommon(applet: ExtensionSnapshot): Target {
    const pages = applet.state === 'blocked' ? [] : applet.pages ?? [];
    const ordinary = applet.state === 'blocked' ? [] : appletCommonDefinitions(applet).filter(
      (field) => mcpSettingPublished(field) && mcpSettingSupported(field),
    );
    const pageIds = new Map(pages.map((page) => ['page:' + page.id, page.id]));
    const fields: Field[] = [
      ...(this.options.appletManagement
        ? [
            {
              key: 'enabled',
              title: hostText('settings.appletManagementSettings.enabled'),
              type: 'boolean' as const,
              default: defaultAppletEnabled,
              inherit: false,
              resettable: false,
              writable: this.options.appletManagement.canEditEnabled(applet.id),
            },
          ]
        : []),
      ...ordinary.map((field) => ({
        ...field,
        ...(field.integer
          ? { schema: { type: 'integer', minimum: field.minimum, maximum: field.maximum } }
          : {}),
      })),
      ...pages.map((page): Field => ({
        key: 'page:' + page.id,
        title: hostText('settings.appletSettingsForm.displayLabel', { title: page.title }),
        description: appletCommonDescriptions.display,
        type: 'select',
        default: page.defaultDisplay ?? 'page',
        resettable: !Object.keys(
          object(this.options.settings.value.extensions[applet.id]?.pages?.[page.id]),
        ).some((key) => key !== 'display'),
        options: [
          { value: 'page', label: hostText('settings.appletSettingsForm.hostPage') },
          { value: 'window', label: hostText('settings.appletSettingsForm.window') },
        ],
      })),
    ];
    const scope = this.options.settings.appletConfigurationScope(applet.id);
    const projectCommon = (entry: RecordValue, defaults: boolean) =>
      Object.fromEntries(
        fields.flatMap((field) => {
          const value = pageIds.has(field.key)
            ? object(object(entry.pages)[pageIds.get(field.key)!]).display
            : entry[field.key];
          return value === undefined && !defaults ? [] : [[field.key, value ?? field.default]];
        }),
      );
    return {
      id: 'service.applets.common.' + Buffer.from(applet.id).toString('base64url'),
      ui: (field) => [
        ...settingsUiFields('applet:' + applet.id)(field),
        ...(field?.key === 'enabled' ? [{ pageId: 'applets', key: 'enabled:' + applet.id }] : []),
      ],
      ownerId: applet.id,
      title: applet.displayName,
      category: 'applet-common',
      fields,
      stored: () => this.options.settings.storedAppletConfiguration(applet.id),
      rewriteScope: scope,
      context: { scope, enabledScope: this.options.settings.settingScope(['extensions', applet.id, 'enabled']) },
      values: (settings) => projectCommon(object(settings.extensions[applet.id]), true),
      overrides: (raw) => projectCommon(raw, false),
      applies: (key) =>
        key === 'enabled'
          ? 'appletEnabledChanged'
          : pageIds.has(key)
            ? 'pageDisplayChanged'
            : (ordinary.find((field) => field.key === key)?.applies ??
              'appletConfigurationChanged'),
      replace: (settings, changes, reset) => {
        if (Object.hasOwn(changes, 'enabled'))
          this.prepareAppletEnabled(applet.id, changes.enabled as boolean, settings);
        const entry = settings.extensions[applet.id] ?? { enabled: applet.enabled, settings: {} };
        for (const field of ordinary) {
          if (Object.hasOwn(changes, field.key))
            (entry as unknown as RecordValue)[field.key] = changes[field.key];
          if (reset.includes(field.key)) delete (entry as unknown as RecordValue)[field.key];
        }
        for (const page of pages) {
          const key = 'page:' + page.id;
          if (!Object.hasOwn(changes, key) && !reset.includes(key)) continue;
          const rows = { ...entry.pages };
          if (reset.includes(key)) delete rows[page.id];
          else rows[page.id] = { ...rows[page.id], display: changes[key] as 'page' | 'window' };
          if (Object.keys(rows).length) entry.pages = rows;
          else delete entry.pages;
        }
        settings.extensions[applet.id] = entry;
        return settings;
      },
      guard: (next) => {
        if (
          this.options.appletManagement &&
          appletEnabled(next, applet.id) !== appletEnabled(this.options.settings.value, applet.id)
        )
          this.prepareAppletEnabled(applet.id, appletEnabled(next, applet.id), next);
      },
    };
  }
  private prepareAppletEnabled(id: string, enabled: boolean, next: Settings) {
    try {
      return this.options.appletManagement!.prepareEnabled(id, enabled, next);
    } catch (error) {
      if (error instanceof AppletManagementError)
        throw new SettingsTargetError(error.code, error.message);
      throw error;
    }
  }
  private appletOrder(): SettingsListTarget {
    const applets = this.options.applets?.() ?? [];
    const rows = () =>
      managedApplets(applets, this.options.settings.value.appletOrder).map((applet) => ({
        id: applet.id,
        name: applet.displayName,
      }));
    const fields: Field[] = [
      { key: 'id', title: hostText('settings.appletManagementSettings.appletId'), type: 'string' },
      { key: 'name', title: hostText('settings.appletManagementSettings.name'), type: 'string' },
    ];
    const definition: SettingDefinition = {
      key: 'appletOrder',
      title: hostText('settings.appletManagementSettings.displayOrder'),
      type: 'object-list',
      fields,
      list: { idKey: 'id', titleKey: 'name', columns: ['name'] },
    };
    return {
      kind: 'list',
      targetId: 'service.applets.order',
      ui: settingsUiGroup('applets', 'order'),
      ownerId: 'appdock',
      title: definition.title,
      category: 'applet-management',
      available: true,
      operations: ['reorder'],
      definition,
      fields,
      rows,
      applies: () => 'appletDisplayOrderChanged',
      schemaContext: () =>
        managedApplets(applets)
          .map((applet) => applet.id)
          .sort(),
      writable: () => false,
      itemWritable: () => false,
      removable: () => false,
      overrides: () => {
        try {
          return { appletOrder: this.options.settings.storedValue().appletOrder };
        } catch {
          return undefined;
        }
      },
      plan: (updated, revision) => {
        this.options.checkRevision(revision);
        const store = this.options.settings,
          original = rows().map((row) => row.id);
        const ordered = updated.map((row) => row.id);
        const replace = () => {
          try {
            return this.options.validate({
              ...structuredClone(store.value),
              appletOrder: reorderManagedApplets(
                this.options.applets?.() ?? [],
                store.value.appletOrder,
                ordered,
                original,
              ),
            });
          } catch {
            return fail();
          }
        };
        replace();
        const changed = sameSetting(original, ordered) ? [] : ['appletOrder'];
        return {
          changed,
          before: { appletOrder: original },
          values: { appletOrder: ordered },
          applies: { appletOrder: 'appletDisplayOrderChanged' },
          commit: () => {
            this.options.checkRevision(revision);
            if (!changed.length) return;
            const current = replace();
            try {
              this.options.save(current, store.revision, []);
            } catch (error) {
              if (error instanceof SettingsTargetError) throw error;
              if (error instanceof SettingsConflictError)
                throw new SettingsTargetError(
                  'REVISION_CONFLICT',
                  hostText('services.settingsCommands.refreshChanges'),
                );
              throw new SettingsTargetError(
                'SAVE_FAILED',
                hostText('services.settingsCommands.saveFailed'),
              );
            }
          },
        };
      },
    };
  }
}
