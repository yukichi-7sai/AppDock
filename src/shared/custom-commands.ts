import { hostText } from './i18n';
import { commandCategory } from './command-category';
import { parseCommandDefaults, type CommandDefaults } from './command-defaults';
/** Persisted command definitions are data; only current declarations grant authority. */
export type JsonObject = Record<string, unknown>;
export type CustomCommandOwner = { kind: 'host' } | { kind: 'applet'; id: string };
export interface CustomCommandField {
  key: string;
  title: string;
  type: 'string' | 'number' | 'boolean' | 'select' | 'json';
  default?: unknown;
  options?: { value: string; label: string }[];
}
export interface CustomCommandType {
  id: string;
  title: string;
  description?: string;
  configVersion: number;
  configSchema: JsonObject;
  automation?: boolean;
  fields?: CustomCommandField[];
}
export interface CustomCommandDefinition {
  id: string;
  title: string;
  description: string;
  category?: string;
  defaults?: CommandDefaults;
  typeId: string;
  owner: CustomCommandOwner;
  configVersion: number;
  config: JsonObject;
  enabled: boolean;
  automation: boolean;
}
export interface CustomCommandFileIssue {
  file: string;
  reason: 'invalid' | 'unavailable' | 'duplicate';
}
export interface CustomCommandBlock extends JsonObject {
  version: number;
}
export interface CustomCommandDescriptor extends CustomCommandType {
  corePluginId?: import('./core-plugins/catalog').CorePluginId;
  owner: CustomCommandOwner;
  typeRevision: string;
  available: boolean;
}
export interface CustomCommandSummary extends Omit<CustomCommandDefinition, 'config'> {
  commandId: string;
  available: boolean;
  unavailableReason: string | null;
}
export const customCommandId = (id: string) => `appdock.custom.${id}`;
export const customUpdateCommand = 'appdock.customCommands.update';
export const customCommandVersion = 2;
export function customDescription(value: unknown): string {
  if (typeof value !== 'string' || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))
    throw Error(hostText('settings.custom-commands.descriptionLength'));
  return value.replace(/\r\n?/g, '\n');
}
export const jsonObject = (v: unknown): v is JsonObject =>
  !!v && typeof v === 'object' && !Array.isArray(v);
export const customUuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
export const sameCustomOwner = (a: CustomCommandOwner, b: CustomCommandOwner) =>
  a.kind === b.kind && (a.kind === 'host' || (b.kind === 'applet' && a.id === b.id));
const identifier = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/.test(v);
const version = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) > 0;
export const customCommandTitle = (v: unknown): v is string =>
  typeof v === 'string' && !!v.trim() && !/[\x00-\x1f\x7f]/.test(v);
const text = customCommandTitle;
export function validateJson(value: unknown, allowAllJsonKeys = false) {
  const seen = new Set<object>();
  const pending: { value: unknown; leave?: boolean }[] = [{ value }];
  while (pending.length) {
    const { value: v, leave } = pending.pop()!;
    if (leave) {
      seen.delete(v as object);
      continue;
    }
    if (v === null || typeof v === 'string' || typeof v === 'boolean') continue;
    if (typeof v === 'number' && Number.isFinite(v)) continue;
    if (!v || typeof v !== 'object' || seen.has(v))
      throw Error(hostText('settings.custom-commands.jsonValue'));
    if (!Array.isArray(v) && ![Object.prototype, null].includes(Object.getPrototypeOf(v)))
      throw Error(hostText('settings.custom-commands.jsonObject'));
    seen.add(v);
    pending.push({ value: v, leave: true });
    for (const [key, child] of Object.entries(v)) {
      if (!allowAllJsonKeys && ['__proto__', 'prototype', 'constructor'].includes(key))
        throw Error(hostText('settings.custom-commands.jsonKey'));
      pending.push({ value: child });
    }
  }
}
export function customItems(block: CustomCommandBlock | undefined): CustomCommandDefinition[] {
  return block?.version === customCommandVersion ? (block.items as CustomCommandDefinition[]) : [];
}
export function parseCustomCommands(value: unknown): CustomCommandBlock {
  if (!jsonObject(value) || !version(value.version))
    throw Error(hostText('settings.custom-commands.format'));
  validateJson(value);
  if (value.version !== customCommandVersion) return structuredClone(value) as CustomCommandBlock;
  if (
    Object.keys(value).some((k) => !['version', 'items'].includes(k)) ||
    !Array.isArray(value.items)
  )
    throw Error(hostText('settings.custom-commands.limit'));
  const ids = new Set<string>();
  const items = value.items.map((item: unknown) => {
    if (
      !jsonObject(item) ||
      Object.keys(item).some(
        (k) =>
          ![
            'id',
            'title',
            'description',
            'category',
            'defaults',
            'typeId',
            'owner',
            'configVersion',
            'config',
            'enabled',
            'automation',
          ].includes(k),
      ) ||
      !customUuid(item.id) ||
      ids.has(item.id) ||
      !text(item.title) ||
      !identifier(item.typeId) ||
      !version(item.configVersion) ||
      !jsonObject(item.config) ||
      typeof item.enabled !== 'boolean' ||
      typeof item.automation !== 'boolean' ||
      !jsonObject(item.owner) ||
      typeof item.owner.kind !== 'string' ||
      !['host', 'applet'].includes(item.owner.kind) ||
      (item.owner.kind === 'host'
        ? Object.keys(item.owner).length !== 1
        : Object.keys(item.owner).length !== 2 || !identifier(item.owner.id))
    )
      throw Error(hostText('settings.custom-commands.command'));
    validateJson(item.config);
    ids.add(item.id);
    return {
      ...item,
      // Older files may contain per-definition switches. Registered definitions are always enabled.
      enabled: true,
      automation: true,
      title: item.title.trim(),
      description: customDescription(item.description === undefined ? '' : item.description),
      ...(item.category !== undefined ? { category: commandCategory(item.category) } : {}),
      ...(item.defaults !== undefined ? { defaults: parseCommandDefaults(item.defaults) } : {}),
    };
  });
  return structuredClone({
    version: customCommandVersion,
    items: items.filter((item) => (item as Record<string, unknown>).typeId !== 'appdock.mcp.call'),
  });
}

// Deliberate common subset of JSON Schema 2020-12 and draft-07. No remote/recursive
// references, regex, formats or asynchronous validators are accepted.
export function checkCustomSchema(schema: unknown) {
  if (!jsonObject(schema) || schema.type !== 'object')
    throw Error(hostText('settings.custom-commands.schemaRoot'));
  validateJson(schema);
  const scalar = new Set([
    'type',
    'title',
    'description',
    'default',
    'enum',
    'const',
    'minimum',
    'maximum',
    'exclusiveMinimum',
    'exclusiveMaximum',
    'multipleOf',
    'minLength',
    'maxLength',
    'minItems',
    'maxItems',
    'uniqueItems',
    'required',
    'minProperties',
    'maxProperties',
  ]);
  const walk = (node: unknown, stack: Set<unknown>) => {
    if (typeof node === 'boolean') return;
    if (!jsonObject(node) || stack.has(node))
      throw Error(hostText('settings.custom-commands.schemaCycle'));
    const next = new Set(stack).add(node);
    for (const [key, value] of Object.entries(node)) {
      if (key === '$schema') {
        if (
          value !== 'https://json-schema.org/draft/2020-12/schema' &&
          value !== 'http://json-schema.org/draft-07/schema#'
        )
          throw Error(hostText('settings.custom-commands.schemaUnsupported'));
      } else if (key === '$ref') {
        if (typeof value !== 'string' || !value.startsWith('#/$defs/'))
          throw Error(hostText('settings.custom-commands.schemaReference'));
        let target: unknown = schema;
        for (const part of value.slice(2).split('/'))
          target = jsonObject(target)
            ? target[part.replace(/~1/g, '/').replace(/~0/g, '~')]
            : undefined;
        walk(target, next);
      } else if (['properties', '$defs'].includes(key)) {
        if (!jsonObject(value)) throw Error(hostText('settings.custom-commands.schemaDeclaration'));
        for (const child of Object.values(value)) walk(child, next);
      } else if (['items', 'additionalProperties', 'not', 'if', 'then', 'else'].includes(key))
        walk(value, next);
      else if (['allOf', 'anyOf', 'oneOf'].includes(key)) {
        if (!Array.isArray(value) || !value.length)
          throw Error(hostText('settings.custom-commands.schemaBranch'));
        for (const child of value) walk(child, next);
      } else if (!scalar.has(key))
        throw Error(hostText('settings.custom-commands.schemaKeyword', { key: key }));
    }
  };
  walk(schema, new Set());
}
export function parseCustomTypes(ownerId: string | null, raw: unknown): CustomCommandType[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 16)
    throw Error(hostText('settings.custom-commands.typeLimit'));
  const ids = new Set<string>();
  return raw.map((value) => {
    validateJson(value);
    if (
      !jsonObject(value) ||
      Object.keys(value).some(
        (k) =>
          ![
            'id',
            'title',
            'description',
            'configVersion',
            'configSchema',
            'automation',
            'fields',
          ].includes(k),
      ) ||
      !identifier(value.id) ||
      !value.id.startsWith((ownerId ?? 'appdock') + '.') ||
      ids.has(value.id) ||
      !text(value.title) ||
      (value.description !== undefined && !text(value.description)) ||
      !version(value.configVersion) ||
      (value.automation !== undefined && typeof value.automation !== 'boolean')
    )
      throw Error(hostText('settings.custom-commands.typeDefinition'));
    checkCustomSchema(value.configSchema);
    if (value.fields !== undefined) {
      if (!Array.isArray(value.fields) || value.fields.length > 64)
        throw Error(hostText('settings.custom-commands.fieldLimit'));
      const keys = new Set<string>();
      for (const field of value.fields) {
        if (
          !jsonObject(field) ||
          !identifier(field.key) ||
          keys.has(field.key) ||
          !text(field.title) ||
          typeof field.type !== 'string' ||
          !['string', 'number', 'boolean', 'select', 'json'].includes(field.type) ||
          Object.keys(field).some(
            (k) => !['key', 'title', 'type', 'default', 'options'].includes(k),
          )
        )
          throw Error(hostText('settings.custom-commands.fieldDefinition'));
        keys.add(field.key);
        const schemaProperties =
          jsonObject(value.configSchema) && jsonObject(value.configSchema.properties)
            ? value.configSchema.properties
            : undefined;
        const property = schemaProperties?.[field.key];
        if (
          !jsonObject(property) ||
          (field.type !== 'json' &&
            property.type !== (field.type === 'select' ? 'string' : field.type) &&
            !(field.type === 'number' && property.type === 'integer'))
        )
          throw Error(hostText('settings.custom-commands.fieldType'));
        if (
          field.type === 'select' &&
          (!Array.isArray(field.options) ||
            !field.options.length ||
            field.options.length > 100 ||
            field.options.some(
              (o) =>
                !jsonObject(o) ||
                typeof o.value !== 'string' ||
                !text(o.label) ||
                !Array.isArray(property.enum) ||
                !property.enum.includes(o.value),
            ))
        )
          throw Error(hostText('settings.custom-commands.fieldOptions'));
      }
    }
    ids.add(value.id);
    return structuredClone(value) as unknown as CustomCommandType;
  });
}

const listInput = {
  type: 'object',
  properties: {
    ownerId: { type: ['string', 'null'], maxLength: 200 },
    cursor: { type: 'string', maxLength: 256 },
    limit: { type: 'integer', minimum: 1, maximum: 50 },
  },
  additionalProperties: false,
};
const read = {
  callers: ['host', 'applet'],
  permissions: ['read'],
} as const;
export const customCommandOperations = {
  'customCommands.types.list': {
    ...read,
    inputSchema: listInput,
  },
  'customCommands.types.get': {
    ...read,
    inputSchema: {
      type: 'object',
      properties: { typeId: { type: 'string', maxLength: 200 } },
      required: ['typeId'],
      additionalProperties: false,
    },
  },
  'customCommands.list': {
    ...read,
    inputSchema: listInput,
  },
  'customCommands.get': {
    ...read,
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', maxLength: 36 } },
      required: ['id'],
      additionalProperties: false,
    },
  },
} as const;
export const customEditableKeys: readonly string[] = [
  'title',
  'description',
  'category',
  'defaults',
  'configVersion',
  'config',
  'enabled',
  'automation',
];
export const customUpdateSchema = {
  type: 'object',
  properties: {
    expectedRevision: { type: 'string' },
    dryRun: { type: 'boolean' },
    operations: {
      type: 'array',
      minItems: 1,
      maxItems: 32,
      items: {
        type: 'object',
        properties: {
          op: { enum: ['add', 'update', 'remove'] },
          id: { type: 'string' },
          expectedTypeRevision: { type: 'string' },
          item: { type: 'object' },
          changes: { type: 'object' },
        },
        required: ['op'],
        additionalProperties: false,
      },
    },
  },
  required: ['expectedRevision', 'operations'],
  additionalProperties: false,
};
