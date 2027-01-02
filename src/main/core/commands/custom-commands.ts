import { corePluginDefinition, type CorePluginId } from '../../../shared/core-plugins/catalog';
import type { CorePlugins } from '../../core-plugins/core-plugins';
import { hostText } from '../../../shared/i18n';
import type { OperationIssue } from '../../../shared/operation-issue';
import { effectiveHostLanguage } from '../../../shared/host-language';
import { settingsLookups } from '../../../shared/settings-lookups';
import { hostStartupTiming } from '../logging/host-startup-timing';
import { createHash, randomUUID } from 'node:crypto';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv-provider.js';
import {
  validateJson,
  customCommandId,
  customCommandVersion,
  customDescription,
  customItems,
  customEditableKeys,
  customUpdateCommand,
  customUpdateSchema,
  jsonObject,
  parseCustomCommands,
  parseCustomTypes,
  sameCustomOwner,
  type CustomCommandDefinition,
  type CustomCommandDescriptor,
  type CustomCommandOwner,
  type CustomCommandType,
  type JsonObject,
} from '../../../shared/custom-commands';
import type { Settings, SettingsSnapshot } from '../../../shared/contracts';
import type { UiCommand } from '../../../shared/commands';
import type { AutomationCommand } from '../automation/automation-commands';
import { SettingsConflictError, type SettingsStore } from '../settings/settings';
import { SettingsCommands, SettingsCommandError } from '../settings/settings-commands';
import { enterCommand, type InputInvocation } from './command-contexts';

export class CustomCommandError extends SettingsCommandError {}
/** Retains the public error contract and identifies recoverable editor rejections. */
export class CustomCommandInputError extends CustomCommandError {
  constructor(
    code: string,
    readonly issue: OperationIssue,
  ) {
    super(code, issue.message);
  }
}
export interface CustomCommandProvider {
  corePluginId?: CorePluginId;
  owner: CustomCommandOwner;
  title: string;
  types: CustomCommandType[];
  generation: string;
  available: boolean;
  invoke(definition: CustomCommandDefinition, context: InputInvocation): Promise<unknown>;
  validateConfig?(config: JsonObject): string | null;
  editorChoices?(key: string): { value: string; label: string }[] | undefined;
  unavailableReason?(config: JsonObject): string | null;
  /** Presentation dependency token. Omit for an uncached dynamic unavailableReason. */
  stateVersion?(): unknown;
  /** Stable declaration version, including localized getters. Omit for mutable declarations. */
  typeVersion?: unknown;
  authorized?(context: InputInvocation): boolean;
}
const failure = (code: string, message: string): never => {
  throw new CustomCommandError(code, message);
};
const inputFailure = (
  code: string,
  message: string,
  field?: string,
  kind: OperationIssue['kind'] = 'validation',
): never => {
  throw new CustomCommandInputError(code, { kind, message, ...(field ? { field } : {}) });
};
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
// The installed SDK's validator uses draft-07. Only the checked common subset is
// passed to it; removing the dialect marker never enables unsupported keywords.
function executableSchema(value: JsonObject): JsonObject;
function executableSchema(value: unknown): unknown;
function executableSchema(value: unknown): unknown {
  if (!jsonObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== '$schema')
      .map(([key, v]) => [
        key,
        ['properties', '$defs'].includes(key) && jsonObject(v)
          ? Object.fromEntries(Object.entries(v).map(([k, child]) => [k, executableSchema(child)]))
          : ['allOf', 'anyOf', 'oneOf'].includes(key) && Array.isArray(v)
            ? v.map(executableSchema)
            : ['items', 'additionalProperties', 'not', 'if', 'then', 'else'].includes(key)
              ? executableSchema(v)
              : v,
      ]),
  );
}
export function compileCustomType(type: CustomCommandType) {
  const validator = new AjvJsonSchemaValidator();
  const validate = validator.getValidator(executableSchema(type.configSchema));
  for (const field of type.fields ?? [])
    if (field.default !== undefined) {
      const schema = { ...executableSchema(type.configSchema), required: [field.key] };
      if (!validator.getValidator(schema)({ [field.key]: field.default }).valid)
        throw Error(hostText('services.customCommands.defaultSchema'));
    }
  return validate;
}
export class CustomCommandService {
  private hosts = new Map<string, CustomCommandProvider>();
  private bindings = new Map<string, string>();
  private compiled = new Map<string, ReturnType<typeof compileCustomType>>();
  private typeRevisions = new WeakMap<CustomCommandType, { version: unknown; revision: string }>();
  private validated = new WeakMap<
    CustomCommandDefinition,
    { revision: string; reason: string | null }
  >();
  private catalog?: {
    settings: Settings;
    types: Set<string>;
    definitions: string;
    signature: string;
    commands: readonly UiCommand[];
  };
  private active = new Map<
    string,
    {
      definition: CustomCommandDefinition;
      generation: string;
      context: InputInvocation;
      controller: AbortController;
    }
  >();
  private epoch = randomUUID();
  constructor(
    private options: {
      settings: SettingsStore;
      settingsCommands: SettingsCommands;
      save(value: Settings, revision: number): SettingsSnapshot;
      providers(): CustomCommandProvider[];
      reservedIds?(): string[];
      authorized?(context: InputInvocation): boolean;
      changed?(): void;
      failed?(code: string, commandId: string): void;
      unavailable?(ids: string[]): void;
      timeoutMs?: number;
    },
  ) {}
  hostTypeIds() {
    return [...this.hosts.keys()];
  }
  registerHost(
    type: CustomCommandType | (() => CustomCommandType),
    handler: (
      config: JsonObject,
      context: InputInvocation,
      definition: CustomCommandDefinition,
    ) => Promise<unknown>,
    checks: Pick<
      CustomCommandProvider,
      'validateConfig' | 'unavailableReason' | 'stateVersion' | 'authorized' | 'editorChoices'
    > = {},
    core?: { id: CorePluginId; plugins: CorePlugins },
  ) {
    const read = () => parseCustomTypes(null, [typeof type === 'function' ? type() : type]);
    let types = read();
    const [parsed] = types;
    if (core && core.plugins.customTypeProvider(parsed.id) !== core.id) return;
    let language = effectiveHostLanguage();
    if (this.hosts.has(parsed.id)) throw Error(hostText('services.customCommands.duplicateType'));
    compileCustomType(parsed);
    this.hosts.set(parsed.id, {
      owner: { kind: 'host' },
      ...(core && { corePluginId: core.id }),
      get title() { return core ? hostText(corePluginDefinition(core.id).titleKey) : 'AppDock'; },
      get types() {
        const current = effectiveHostLanguage();
        if (typeof type === 'function' && language !== current) {
          types = read();
          language = current;
        }
        return types;
      },
      get available() { return !core || core.plugins.active(core.id); },
      get typeVersion() {
        return effectiveHostLanguage();
      },
      generation: randomUUID(),
      invoke: (definition, context) => handler(definition.config, context, definition),
      ...checks,
    });
    this.options.changed?.();
  }
  registerApplet(owner: string, generation: string, typeId: unknown) {
    const record = this.records().find(
      (r) =>
        r.type.id === typeId && r.provider.owner.kind === 'applet' && r.provider.owner.id === owner,
    );
    if (!record || !generation || record.provider.generation !== generation)
      throw Error(hostText('services.customCommands.ownTypeOnly'));
    if (this.bindings.get(record.type.id) === generation)
      throw Error(hostText('services.customCommands.generationDuplicate'));
    this.validator(record.type);
    this.bindings.set(record.type.id, generation);
    this.options.changed?.();
  }
  private records() {
    const providers = [...this.hosts.values(), ...this.options.providers()];
    const result = providers.flatMap((provider) =>
      provider.types.map((type) => ({ provider, type })),
    );
    if (new Set(result.map((r) => r.type.id)).size !== result.length)
      return failure('TYPE_UNAVAILABLE', hostText('services.customCommands.invalidDeclarations'));
    return result;
  }
  private validator(type: CustomCommandType, key = digest(type)) {
    let validator = this.compiled.get(key);
    if (!validator) {
      validator = compileCustomType(type);
      this.compiled.set(key, validator);
      while (this.compiled.size > 256) this.compiled.delete(this.compiled.keys().next().value!);
    }
    return validator;
  }
  descriptors(forEditor = false): CustomCommandDescriptor[] {
    return this.records().map(({ type, provider }) => ({
      ...structuredClone(type),
      ...(forEditor && provider.editorChoices && type.fields && {
        fields: type.fields.map((field) => {
          const options = provider.editorChoices!(field.key);
          return options ? { ...field, type: 'select' as const, options } : structuredClone(field);
        }),
      }),
      automation: true,
      owner: structuredClone(provider.owner),
      ...(provider.corePluginId && { corePluginId: provider.corePluginId }),
      typeRevision: digest({ type, owner: provider.owner }),
      available:
        provider.available &&
        (provider.owner.kind === 'host' || this.bindings.get(type.id) === provider.generation),
    }));
  }
  private state(
    item: CustomCommandDefinition,
    records?: ReturnType<CustomCommandService['recordIndex']>,
  ) {
    return hostStartupTiming.measure('commandState', () => this.stateCore(item, records));
  }
  private typeRevision(type: CustomCommandType, provider: CustomCommandProvider) {
    if (provider.typeVersion === undefined) return digest(type);
    const cached = this.typeRevisions.get(type);
    if (cached?.version === provider.typeVersion) return cached.revision;
    const revision = digest(type);
    this.typeRevisions.set(type, { version: provider.typeVersion, revision });
    return revision;
  }
  private recordIndex(types?: ReadonlySet<string>) {
    return new Map(
      this.records()
        .filter((record) => !types || types.has(record.type.id))
        .map((record) => [
          record.type.id,
          { ...record, revision: this.typeRevision(record.type, record.provider) },
        ]),
    );
  }
  private schemaReason(item: CustomCommandDefinition, type: CustomCommandType, revision: string) {
    const cached = this.validated.get(item);
    if (cached?.revision === revision) return cached.reason;
    let reason: string | null = null;
    try {
      if (!this.validator(type, revision)(item.config).valid)
        reason = hostText('settings.customCommandState.schemaMismatch');
    } catch {
      reason = hostText('settings.customCommandState.schemaUnavailable');
    }
    if (Object.isFrozen(item) && Object.isFrozen(item.config))
      this.validated.set(item, { revision, reason });
    return reason;
  }
  private stateCore(item: CustomCommandDefinition, records = this.recordIndex()) {
    const found = records.get(item.typeId);
    const record = found && sameCustomOwner(found.provider.owner, item.owner) ? found : undefined;
    let reason: string | null = null;
    if (!record) reason = hostText('settings.customCommandState.missingType');
    else if (record.provider.corePluginId && !record.provider.available)
      reason = hostText('corePlugins.unavailable');
    else if (
      !record.provider.available ||
      (item.owner.kind === 'applet' &&
        this.bindings.get(item.typeId) !== record.provider.generation)
    )
      reason = hostText('settings.customCommandState.stopped');
    else if (item.configVersion !== record.type.configVersion)
      reason = hostText('settings.customCommandState.configVersion');
    else {
      reason = this.schemaReason(item, record.type, record.revision);
      if (!reason) reason = record.provider.unavailableReason?.(item.config) ?? null;
    }
    return { record, reason };
  }
  summaries(records = this.recordIndex()) {
    return customItems(this.options.settings.value.customCommands).map((definition) => {
      const { config, ...item } = definition;
      const state = this.state(definition, records);
      return {
        ...item,
        commandId: customCommandId(item.id),
        available: state.reason === null,
        unavailableReason: state.reason,
      };
    });
  }
  uiCommands(): readonly UiCommand[] {
    const { settings, definitions, types, records, cacheable, signature } =
      hostStartupTiming.measure('commandCatalogCheck', () => this.catalogInputs());
    if (
      cacheable &&
      this.catalog?.definitions === definitions &&
      this.catalog.signature === signature
    ) {
      this.catalog.settings = settings;
      return this.catalog.commands;
    }
    const commands = hostStartupTiming.measure('commandCatalog', () =>
      this.uiCommandsCore(records),
    );
    this.catalog = cacheable ? { settings, definitions, types, signature, commands } : undefined;
    return commands;
  }
  private catalogInputs() {
    const settings = this.options.settings.value;
    const definitions =
      this.catalog?.settings === settings
        ? this.catalog.definitions
        : JSON.stringify(customItems(settings.customCommands));
    const types =
      this.catalog?.settings === settings
        ? this.catalog.types
        : new Set(customItems(settings.customCommands).map((item) => item.typeId));
    const records = this.recordIndex(types);
    let cacheable = true;
    const signature = JSON.stringify([
      effectiveHostLanguage(),
      [...records.values()].map(({ type, provider, revision }) => {
        if (provider.unavailableReason && !provider.stateVersion) cacheable = false;
        return [
          type.id,
          revision,
          provider.owner,
          provider.title,
          provider.corePluginId,
          provider.available &&
            (provider.owner.kind === 'host' || this.bindings.get(type.id) === provider.generation),
          provider.stateVersion?.(),
        ];
      }),
    ]);
    return { settings, definitions, types, records, cacheable, signature };
  }
  private uiCommandsCore(
    records: ReturnType<CustomCommandService['recordIndex']>,
  ): readonly UiCommand[] {
    return Object.freeze(
      customItems(this.options.settings.value.customCommands).map((item) => {
        const { record, reason } = this.state(item, records);
        const provider = record?.provider;
        return Object.freeze({
          id: customCommandId(item.id),
          customDefinitionId: item.id,
          title: item.title,
          description: item.description,
          ...(item.category !== undefined ? { category: item.category } : {}),
          ...(item.defaults !== undefined ? { defaults: item.defaults } : {}),
          extension: provider?.title ?? (item.owner.kind === 'host' ? 'AppDock' : item.owner.id),
          ...(provider?.corePluginId && { corePluginId: provider.corePluginId }),
          extensionId: item.owner.kind === 'host' ? null : item.owner.id,
          available: reason === null,
          disabledReason: reason ?? undefined,
        });
      }),
    );
  }
  publicCommands(context: InputInvocation = {}): AutomationCommand[] {
    const records = this.recordIndex();
    return customItems(this.options.settings.value.customCommands).map((item) => {
      const state = this.state(item, records);
      const reason =
        state.reason ??
        (state.record?.provider.authorized?.(context) === false
          ? hostText('services.customCommands.typePermission')
          : null);
      return {
        id: customCommandId(item.id),
        title: item.title,
        description: item.description,
        ...(item.category !== undefined ? { category: item.category } : {}),
        appletId: item.owner.kind === 'applet' ? item.owner.id : null,
        available: reason === null,
        unavailableReason: reason,
        completion: 'handlerReturned' as const,
      };
    });
  }
  managementCommand(): AutomationCommand {
    return {
      id: customUpdateCommand,
      title: hostText('services.customCommands.editTitle'),
      appletId: null,
      available:
        !this.options.settings.value.customCommands ||
        this.options.settings.value.customCommands.version === customCommandVersion,
      unavailableReason: null,
      completion: 'settingsSaved',
      permission: 'customCommands.write',
      inputSchema: customUpdateSchema,
    };
  }
  private owned(owner: CustomCommandOwner, caller?: string) {
    return caller === undefined || (owner.kind === 'applet' && owner.id === caller);
  }
  read(method: string, params: JsonObject, caller?: string): JsonObject {
    const revision = this.options.settingsCommands.revision();
    const descriptors = this.descriptors().filter((d) => this.owned(d.owner, caller));
    if (method === 'customCommands.types.get') {
      const type = descriptors.find((d) => d.id === params.typeId);
      if (!type) return failure('NOT_FOUND', hostText('services.customCommands.typeMissing'));
      return { type };
    }
    if (method === 'customCommands.get') {
      const item = customItems(this.options.settings.value.customCommands).find(
        (i) => i.id === params.id && this.owned(i.owner, caller),
      );
      if (!item) return failure('NOT_FOUND', hostText('services.customCommands.missing'));
      return {
        item: structuredClone(item),
        typeRevision:
          descriptors.find((d) => d.id === item.typeId && sameCustomOwner(d.owner, item.owner))
            ?.typeRevision ?? null,
        revision,
      };
    }
    if (caller !== undefined && params.ownerId !== undefined && params.ownerId !== caller)
      return failure('PERMISSION_DENIED', hostText('services.customCommands.ownProviderOnly'));
    const values =
      method === 'customCommands.types.list'
        ? descriptors.map(({ configSchema, fields, ...d }) => d)
        : this.summaries().filter((d) => this.owned(d.owner, caller));
    const filtered = values.filter(
      (d) =>
        params.ownerId === undefined ||
        (d.owner.kind === 'host' ? params.ownerId === null : params.ownerId === d.owner.id),
    );
    const signature = digest({
      epoch: this.epoch,
      revision,
      caller: caller ?? null,
      method,
      ownerId: params.ownerId,
      values: filtered,
    });
    let offset = 0;
    if (params.cursor !== undefined) {
      const match =
        typeof params.cursor === 'string' ? /^(\d+):([a-f0-9]{64})$/.exec(params.cursor) : null;
      if (!match || match[2] !== signature || Number(match[1]) >= filtered.length)
        return failure('STALE_CURSOR', hostText('services.customCommands.restartList'));
      offset = Number(match[1]);
    }
    const limit = params.limit === undefined ? 20 : Number(params.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50)
      return failure('INVALID_ARGUMENT', hostText('services.customCommands.pageSize'));
    const items = filtered.slice(offset, offset + limit);
    return {
      items,
      revision,
      nextCursor: offset + limit < filtered.length ? `${offset + limit}:${signature}` : null,
      supportedVersion:
        !this.options.settings.value.customCommands ||
        this.options.settings.value.customCommands.version === customCommandVersion,
    };
  }
  update(raw: unknown, caller?: string, replacement = false): JsonObject {
    if (
      !jsonObject(raw) ||
      typeof raw.expectedRevision !== 'string' ||
      (raw.dryRun !== undefined && typeof raw.dryRun !== 'boolean') ||
      Object.keys(raw).some((k) => !['expectedRevision', 'dryRun', 'operations'].includes(k)) ||
      !Array.isArray(raw.operations) ||
      !raw.operations.length ||
      (!replacement && raw.operations.length > 32)
    )
      return failure('INVALID_ARGUMENT', hostText('services.customCommands.patchArguments'));
    this.options.settingsCommands.checkRevision(raw.expectedRevision);
    const store = this.options.settings;
    if (
      !replacement &&
      store.value.customCommands &&
      store.value.customCommands.version !== customCommandVersion
    )
      return failure('UNSUPPORTED_VERSION', hostText('services.customCommands.unsupportedVersion'));
    const items = structuredClone(customItems(store.value.customCommands));
    const descriptors = this.descriptors();
    const validate = (item: CustomCommandDefinition, expected: unknown) => {
      const type = descriptors.find(
        (d) => d.id === item.typeId && sameCustomOwner(d.owner, item.owner),
      );
      if (!type)
        return inputFailure(
          'TYPE_UNAVAILABLE',
          hostText('services.customCommands.installType'),
          undefined,
          'conflict',
        );
      if (type.typeRevision !== expected)
        return inputFailure(
          'TYPE_CHANGED',
          hostText('services.customCommands.refreshType'),
          undefined,
          'conflict',
        );
      if (type.configVersion !== item.configVersion)
        return inputFailure(
          'UNSUPPORTED_CONFIG_VERSION',
          hostText('services.customCommands.configVersion'),
          undefined,
          'conflict',
        );
      if (!jsonObject(item.config))
        return failure('INVALID_ARGUMENT', hostText('services.customCommands.configObject'));
      validateJson(item.config);
      if (!this.validator(type)(item.config).valid)
        return inputFailure(
          'INVALID_ARGUMENT',
          hostText('services.customCommands.configSchema'),
          'config',
        );
      const provider = this.records().find((r) => r.type.id === item.typeId)?.provider;
      const invalid = provider?.validateConfig?.(item.config);
      if (invalid) return inputFailure('INVALID_ARGUMENT', invalid, 'config');
    };
    try {
      for (const operation of raw.operations) {
        if (!jsonObject(operation))
          return failure('INVALID_ARGUMENT', hostText('services.customCommands.operationFormat'));
        const allowed = (
          {
            add: ['op', 'item', 'expectedTypeRevision'],
            update: ['op', 'id', 'changes', 'expectedTypeRevision'],
            remove: ['op', 'id'],
          } as Record<string, string[]>
        )[String(operation.op)];
        if (!allowed || Object.keys(operation).some((k) => !allowed.includes(k)))
          return failure(
            'INVALID_ARGUMENT',
            hostText('services.customCommands.unsupportedOperation'),
          );
        if (operation.op === 'add') {
          const input = operation.item;
          if (
            !jsonObject(input) ||
            Object.keys(input).some(
              (k) =>
                ![
                  'id',
                  'typeId',
                  'title',
                  'description',
                  'category',
                  'defaults',
                  'configVersion',
                  'config',
                  'enabled',
                  'automation',
                ].includes(k),
            )
          )
            return failure(
              'INVALID_ARGUMENT',
              hostText('services.customCommands.definitionFormat'),
            );
          const type = descriptors.find(
            (d) => d.id === input.typeId && this.owned(d.owner, caller),
          );
          if (!type)
            return inputFailure(
              'TYPE_UNAVAILABLE',
              hostText('services.customCommands.managedTypeMissing'),
              undefined,
              'conflict',
            );
          const item = {
            ...input,
            description: customDescription(
              input.description === undefined ? '' : input.description,
            ),
            owner: type.owner,
            enabled: input.enabled ?? true,
            automation: input.automation ?? true,
          } as unknown as CustomCommandDefinition;
          validate(item, operation.expectedTypeRevision);
          if (
            items.some((i) => i.id === item.id) ||
            this.options.reservedIds?.().includes(customCommandId(item.id))
          )
            return failure('INVALID_ARGUMENT', hostText('services.customCommands.duplicateId'));
          items.push(item);
        } else {
          const index = items.findIndex(
            (i) => i.id === operation.id && this.owned(i.owner, caller),
          );
          if (index < 0)
            return inputFailure(
              'NOT_FOUND',
              hostText('services.customCommands.managedDefinitionMissing'),
              undefined,
              'conflict',
            );
          if (operation.op === 'remove') items.splice(index, 1);
          else {
            const changes = operation.changes;
            if (
              !jsonObject(changes) ||
              !Object.keys(changes).length ||
              Object.keys(changes).some((k) => !customEditableKeys.includes(k))
            )
              return failure('INVALID_ARGUMENT', hostText('services.customCommands.patchFields'));
            if (Object.hasOwn(changes, 'configVersion') && !Object.hasOwn(changes, 'config'))
              return failure(
                'INVALID_ARGUMENT',
                hostText('services.customCommands.fullConfigRequired'),
              );
            const before = items[index],
              item = { ...before, ...changes };
            if (changes.defaults === null) delete item.defaults;
            if (
              Object.hasOwn(changes, 'config') ||
              Object.hasOwn(changes, 'configVersion')
            )
              validate(item, operation.expectedTypeRevision);
            items[index] = item;
          }
        }
      }
      const block = parseCustomCommands({ version: customCommandVersion, items });
      if (!raw.dryRun) {
        this.options.settingsCommands.checkRevision(raw.expectedRevision);
        try {
          this.options.save({ ...store.value, customCommands: block }, store.revision);
        } catch (error) {
          if (error instanceof SettingsCommandError) throw error;
          if (error instanceof SettingsConflictError)
            return failure(
              'REVISION_CONFLICT',
              hostText('services.settingsCommands.refreshChanges'),
            );
          return failure('SAVE_FAILED', hostText('services.customCommands.saveFailed'));
        }
        this.reconcile();
      }
      return {
        dryRun: raw.dryRun === true,
        revision: this.options.settingsCommands.revision(),
        ids: items.filter((i) => this.owned(i.owner, caller)).map((i) => i.id),
      };
    } catch (error) {
      if (error instanceof SettingsCommandError) throw error;
      return failure('INVALID_ARGUMENT', hostText('services.customCommands.invalidStorage'));
    }
  }
  has(id: string) {
    return settingsLookups(this.options.settings.value).customByCommandId.has(id);
  }
  isAvailable(id: string) {
    const item = settingsLookups(this.options.settings.value).customByCommandId.get(id);
    return !!item && this.state(item).reason === null;
  }
  validateReplacement(next: Settings) {
    const current = this.options.settings.value.customCommands;
    if (JSON.stringify(current) === JSON.stringify(next.customCommands)) return;
    if (!next.customCommands || next.customCommands.version !== customCommandVersion)
      return failure(
        'UNSUPPORTED_VERSION',
        hostText('services.customCommands.fixedStorageVersion'),
      );
    const before = customItems(current),
      after = customItems(parseCustomCommands(next.customCommands));
    const types = this.descriptors();
    const beforeById = new Map(before.map((item) => [item.id, item]));
    const afterIds = new Set(after.map((item) => item.id));
    const typesById = new Map(types.map((type) => [type.id, type]));
    const operations: JsonObject[] = [];
    for (const item of before)
      if (!afterIds.has(item.id)) operations.push({ op: 'remove', id: item.id });
    for (const item of after) {
      const old = beforeById.get(item.id);
      const found = typesById.get(item.typeId);
      const type = found && sameCustomOwner(found.owner, item.owner) ? found : undefined;
      if (!old) {
        if (!type)
          return failure(
            'TYPE_UNAVAILABLE',
            hostText('services.customCommands.newDefinitionProvider'),
          );
        const { owner, ...input } = item;
        operations.push({ op: 'add', item: input, expectedTypeRevision: type.typeRevision });
      } else {
        if (old.typeId !== item.typeId || !sameCustomOwner(old.owner, item.owner))
          return failure('INVALID_ARGUMENT', hostText('services.customCommands.fixedProvider'));
        const changes = Object.fromEntries(
          customEditableKeys
            .filter(
              (k) =>
                JSON.stringify(old[k as keyof typeof old]) !==
                JSON.stringify(item[k as keyof typeof item]),
            )
            .map((k) => [
              k,
              k === 'defaults' && item.defaults === undefined ? null : item[k as keyof typeof item],
            ]),
        );
        if (Object.hasOwn(changes, 'configVersion')) changes.config = item.config;
        if (Object.keys(changes).length)
          operations.push({
            op: 'update',
            id: item.id,
            changes,
            expectedTypeRevision: type?.typeRevision,
          });
      }
    }
    if (!operations.length) return;
    this.update(
      { expectedRevision: this.options.settingsCommands.revision(), dryRun: true, operations },
      undefined,
      true,
    );
  }
  reconcile() {
    return hostStartupTiming.measure('commandReconcile', () => this.reconcileCore());
  }
  private reconcileCore() {
    const records = this.recordIndex();
    for (const [id, generation] of this.bindings)
      if (records.get(id)?.provider.generation !== generation) this.bindings.delete(id);
    for (const active of this.active.values()) {
      const item = settingsLookups(this.options.settings.value).customById.get(
        active.definition.id,
      );
      const state = item ? this.state(item, records) : undefined;
      if (
        !state?.record ||
        state.record.provider.generation !== active.generation ||
        !state.record.provider.available ||
        this.options.authorized?.(active.context) === false ||
        state.record.provider.authorized?.(active.context) === false
      )
        active.controller.abort();
    }
    this.options.unavailable?.(
      customItems(this.options.settings.value.customCommands)
        .filter((item) => {
          const found = records.get(item.typeId);
          const record =
            found && sameCustomOwner(found.provider.owner, item.owner) ? found : undefined;
          if (!record || item.configVersion !== record.type.configVersion) return true;
          try {
            return (
              this.schemaReason(item, record.type, record.revision) !== null ||
              !!record.provider.unavailableReason?.(item.config)
            );
          } catch {
            return true;
          }
        })
        .map((item) => customCommandId(item.id)),
    );
  }
  cancelAll() {
    for (const active of this.active.values()) active.controller.abort();
  }
  async execute(id: string, context: InputInvocation = {}): Promise<JsonObject> {
    const item = settingsLookups(this.options.settings.value).customByCommandId.get(id);
    if (!item) return failure('NOT_FOUND', hostText('services.customCommands.missing'));
    const state = this.state(item);
    if (state.reason || !state.record)
      return failure(
        'TYPE_UNAVAILABLE',
        state.reason ?? hostText('services.customCommands.typeUnavailable'),
      );
    if (
      this.options.authorized?.(context) === false ||
      state.record.provider.authorized?.(context) === false
    )
      return failure('PERMISSION_DENIED', hostText('services.customCommands.executionForbidden'));
    if (context.signal?.aborted)
      return failure('CANCELLED', hostText('services.customCommands.cancelled'));
    const appletId = item.owner.kind === 'applet' ? item.owner.id : undefined;
    if (
      context.commandChain?.includes(id) ||
      (appletId && context.commandApplets?.includes(appletId))
    )
      return failure('SELF_CALL', hostText('services.appdockApi.selfCall'));
    context = enterCommand(id, context, appletId);
    const executionId = randomUUID();
    const controller = new AbortController(),
      definition = structuredClone(item),
      provider = state.record.provider;
    const cancel = () => controller.abort();
    context.signal?.addEventListener('abort', cancel, { once: true });
    this.active.set(executionId, {
      definition,
      generation: provider.generation,
      controller,
      context,
    });
    let timeout = false;
    const timer = setTimeout(() => {
      timeout = true;
      controller.abort();
    }, this.options.timeoutMs ?? 30000);
    let aborted!: () => void;
    try {
      const result = await Promise.race([
        provider.invoke(definition, { ...context, signal: controller.signal }),
        new Promise<never>((_, reject) => {
          aborted = () =>
            reject(
              new CustomCommandError(
                timeout ? 'OUTCOME_UNKNOWN' : 'CANCELLED',
                timeout
                  ? hostText('services.customCommands.resultUnconfirmed')
                  : hostText('services.customCommands.waitCancelled'),
              ),
            );
          controller.signal.addEventListener('abort', aborted, { once: true });
          if (controller.signal.aborted) aborted();
        }),
      ]);
      this.reconcile();
      if (controller.signal.aborted)
        return failure('OUTCOME_UNKNOWN', hostText('services.customCommands.providerChanged'));
      if (result !== null && result !== undefined) {
        if (!jsonObject(result)) throw Error('result');
        validateJson(result);
      }
      return {
        id,
        completion: 'handlerReturned',
        effectVerified: false,
        ...(result === null || result === undefined ? {} : { result: structuredClone(result) }),
      };
    } catch (error) {
      if (error instanceof CustomCommandError) {
        if (error.code === 'OUTCOME_UNKNOWN')
          this.options.failed?.('CUSTOM_COMMAND_OUTCOME_UNKNOWN', id);
        throw error;
      }
      this.options.failed?.('CUSTOM_COMMAND_FAILED', id);
      return failure('OUTCOME_UNKNOWN', hostText('services.customCommands.executionUnconfirmed'));
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener('abort', aborted);
      context.signal?.removeEventListener('abort', cancel);
      controller.abort();
      this.active.delete(executionId);
    }
  }
}
