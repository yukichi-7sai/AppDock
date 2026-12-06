import { settingImageReference as imageReference } from './setting-assets';
import { hostText } from './i18n';
import type { ExtensionManifest, Settings, SettingDefinition, SettingOption } from './contracts';
import { readObjectList, objectFieldValue } from './object-list';
import { validShortcutList } from './shortcut-list';
import { discardRetiredConditions } from './retired-command-conditions';
export { validSendKeys } from './shortcut-list';
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
export function parseSettingOptions(value: unknown): SettingOption[] {
  if (!Array.isArray(value)) throw new Error(hostText('settings.setting-definitions.options'));
  const options: SettingOption[] = [];
  for (const o of value) {
    if (
      !object(o) ||
      typeof o.label !== 'string' ||
      !o.label ||
      typeof o.value !== 'string' ||
      !o.value
    )
      throw new Error(hostText('settings.setting-definitions.options'));
    options.push({ label: o.label, value: o.value });
  }
  if (new Set(options.map((o) => o.value)).size !== options.length)
    throw new Error(hostText('settings.setting-definitions.options'));
  return options;
}
export function validateSettingValue(definition: SettingDefinition, value: unknown) {
  const fail = () => {
    throw new Error(hostText('settings.setting-definitions.value', { title: definition.title }));
  };
  if (definition.type === 'boolean' && typeof value !== 'boolean') fail();
  if (
    definition.type === 'number' &&
    (typeof value !== 'number' ||
      !Number.isFinite(value) ||
      (definition.integer === true && !Number.isSafeInteger(value)) ||
      (definition.minimum !== undefined && value < definition.minimum) ||
      (definition.maximum !== undefined && value > definition.maximum))
  )
    fail();
  if (
    definition.type === 'string' &&
    (typeof value !== 'string' ||
      (definition.maxLength !== undefined && value.length > definition.maxLength) ||
      value.trim().length < (definition.minLength ?? 0))
  )
    fail();
  if (definition.type === 'registered-image' && value !== null && !imageReference(value)) fail();
  if (
    definition.type === 'string-list' &&
    (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !item.trim()))
  )
    fail();
  if (definition.type === 'object-list') {
    let items: Record<string, unknown>[];
    try {
      items = readObjectList(value);
    } catch {
      fail();
      return;
    }
    if (definition.list?.idKey) {
      const ids = items.map((item) => item[definition.list!.idKey!]);
      if (
        ids.some((id) => typeof id !== 'string' || !id.trim() || id.length > 100) ||
        new Set(ids).size !== ids.length
      )
        fail();
    }
    for (const key of definition.list?.uniqueKeys ?? []) {
      const values = items.map((item) => item[key]);
      if (new Set(values).size !== values.length) fail();
    }
    for (const item of items)
      for (const field of definition.fields ?? []) {
        let fieldValue: unknown;
        try {
          fieldValue = objectFieldValue(item, field);
        } catch {
          fail();
          return;
        }
        if (fieldValue === undefined && field.required) fail();
        if (fieldValue !== undefined) validateSettingValue(field, fieldValue);
      }
  }
  if (definition.type === 'json') {
    if (typeof value !== 'string') {
      fail();
      return;
    }
    try {
      JSON.parse(value);
    } catch {
      fail();
    }
  }
  if (definition.type === 'shortcut-list' && !validShortcutList(value)) fail();
  if (
    definition.type === 'select' &&
    (typeof value !== 'string' ||
      (definition.dynamic ? !value : !definition.options?.some((o) => o.value === value)))
  )
    fail();
}
export function parseSettingDefinitions(
  value: unknown,
  depth = 0,
): SettingDefinition[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 128)
    throw new Error(hostText('settings.setting-definitions.definitions'));
  const keys = new Set<string>();
  const definitions = value.map((s) => {
    if (
      !object(s) ||
      typeof s.key !== 'string' ||
      !/^[a-zA-Z0-9._-]{1,100}$/.test(s.key) ||
      ['constructor', 'prototype', '__proto__'].includes(s.key) ||
      keys.has(s.key) ||
      typeof s.title !== 'string' ||
      !s.title ||
      typeof s.type !== 'string' ||
      ![
        'boolean',
        'number',
        'string',
        'registered-image',
        'json',
        'select',
        'shortcut-list',
        'string-list',
        'object-list',
      ].includes(s.type) ||
      (s.description !== undefined && typeof s.description !== 'string')
    )
      throw new Error(hostText('settings.setting-definitions.definition'));
    keys.add(s.key);
    if (
      s.enabledWhen !== undefined &&
      (depth !== 1 ||
        !['boolean', 'number', 'string', 'select'].includes(s.type) ||
        !object(s.enabledWhen) ||
        typeof s.enabledWhen.key !== 'string' ||
        !['string', 'number', 'boolean'].includes(typeof s.enabledWhen.equals) ||
        (typeof s.enabledWhen.equals === 'number' && !Number.isFinite(s.enabledWhen.equals)))
    )
      throw Error(hostText('settings.setting-definitions.objectFields'));
    for (const key of ['minLength', 'maxLength']) {
      const lengthValue = s[key];
      if (
        lengthValue !== undefined &&
        (s.type !== 'string' ||
          typeof lengthValue !== 'number' ||
          !Number.isSafeInteger(lengthValue) ||
          lengthValue < 0)
      )
        throw Error(hostText('settings.setting-definitions.textLength'));
    }
    if (
      typeof s.minLength === 'number' &&
      typeof s.maxLength === 'number' &&
      s.minLength > s.maxLength
    )
      throw Error(hostText('settings.setting-definitions.textLength'));
    if (
      (s.automation !== undefined && typeof s.automation !== 'boolean') ||
      (s.secret !== undefined && typeof s.secret !== 'boolean') ||
      (s.localOnly !== undefined && typeof s.localOnly !== 'boolean') ||
      (s.required !== undefined && typeof s.required !== 'boolean') ||
      (s.integer !== undefined && (s.type !== 'number' || typeof s.integer !== 'boolean')) ||
      (s.automation === true &&
        ![
          'boolean',
          'number',
          'string',
          'select',
          'registered-image',
          'object-list',
          'string-list',
          'shortcut-list',
        ].includes(s.type)) ||
      (s.generateCommands !== undefined && (depth !== 0 || s.dynamic === true)) ||
      (s.generateCommands !== undefined &&
        (s.type !== 'boolean' ||
          typeof s.default !== 'boolean' ||
          !Array.isArray(s.generateCommands) ||
          !s.generateCommands.length ||
          s.generateCommands.some(
            (v: unknown) => typeof v !== 'string' || !['on', 'off', 'toggle'].includes(v),
          ) ||
          new Set(s.generateCommands).size !== s.generateCommands.length))
    )
      throw new Error(hostText('settings.setting-definitions.external'));
    if (
      (s.type === 'object-list' && (depth > 0 || !Array.isArray(s.fields) || !s.fields.length)) ||
      (depth === 0 && s.type === 'string-list') ||
      (depth > 0 && ['object-list', 'shortcut-list', 'json'].includes(s.type)) ||
      (s.itemTitle !== undefined && typeof s.itemTitle !== 'string') ||
      (s.format !== undefined &&
        (typeof s.format !== 'string' || !['directory', 'url'].includes(s.format))) ||
      (s.format === 'url' && s.type !== 'string') ||
      (s.directoryBase !== undefined &&
        (s.directoryBase !== 'space' ||
          depth !== 0 ||
          s.type !== 'string' ||
          s.format !== 'directory')) ||
      (s.numericOptions !== undefined && typeof s.numericOptions !== 'boolean') ||
      (s.aliases !== undefined &&
        (!Array.isArray(s.aliases) ||
          s.aliases.length > 8 ||
          s.aliases.some(
            (alias: unknown) =>
              typeof alias !== 'string' ||
              !/^[A-Za-z0-9._-]{1,100}$/.test(alias) ||
              ['__proto__', 'prototype', 'constructor'].includes(alias),
          )))
    )
      throw new Error(hostText('settings.setting-definitions.objectFields'));
    for (const key of ['minimum', 'maximum', 'step']) {
      const bound = s[key];
      if (bound !== undefined && (typeof bound !== 'number' || !Number.isFinite(bound)))
        throw new Error(hostText('settings.setting-definitions.range', { title: s.title }));
    }
    if (
      (typeof s.minimum === 'number' &&
        typeof s.maximum === 'number' &&
        s.minimum > s.maximum) ||
      (typeof s.step === 'number' && s.step <= 0) ||
      (s.dynamic !== undefined && typeof s.dynamic !== 'boolean')
    )
      throw new Error(hostText('settings.setting-definitions.range', { title: s.title }));
    const definition = {
      ...s,
      ...(s.type === 'select' ? { options: parseSettingOptions(s.options) } : {}),
      ...(s.type === 'object-list' ? { fields: parseSettingDefinitions(s.fields, depth + 1) } : {}),
    } as SettingDefinition;
    for (const field of definition.fields ?? []) {
      if (!field.enabledWhen) continue;
      const source = definition.fields!.find(
        (candidate) => candidate.key === field.enabledWhen!.key,
      );
      if (
        !source ||
        source.key === field.key ||
        !['boolean', 'number', 'string', 'select'].includes(source.type)
      )
        throw Error(hostText('settings.setting-definitions.objectFields'));
      validateSettingValue(source, field.enabledWhen.equals);
    }
    const safeKey = (key: unknown) =>
      typeof key === 'string' &&
      /^[a-zA-Z0-9_-]{1,100}$/.test(key) &&
      !['__proto__', 'prototype', 'constructor'].includes(key);
    if (
      s.propertyPath !== undefined &&
      (depth !== 1 ||
        !Array.isArray(s.propertyPath) ||
        !s.propertyPath.length ||
        s.propertyPath.length > 3 ||
        !s.propertyPath.every(safeKey))
    )
      throw Error(hostText('settings.setting-definitions.fieldPath'));
    if (s.list !== undefined) {
      const list = s.list,
        fields = definition.fields ?? [];
      const has = (key: unknown, type?: string) =>
        fields.some((field) => field.key === key && (!type || field.type === type));
      if (
        s.type !== 'object-list' ||
        !object(list) ||
        !Array.isArray(list.columns) ||
        !list.columns.length ||
        list.columns.length > 4 ||
        !list.columns.every((key: unknown) => has(key)) ||
        new Set(list.columns).size !== list.columns.length ||
        !has(list.titleKey) ||
        !list.columns.includes(list.titleKey) ||
        (list.descriptionKey !== undefined && !has(list.descriptionKey)) ||
        (list.enabledKey !== undefined && !has(list.enabledKey, 'boolean')) ||
        (list.idKey !== undefined && !has(list.idKey, 'string')) ||
        (list.imageKey !== undefined && !has(list.imageKey, 'registered-image')) ||
        (list.confirmDelete !== undefined && typeof list.confirmDelete !== 'boolean') ||
        (list.showIndex !== undefined && typeof list.showIndex !== 'boolean') ||
        (list.uniqueKeys !== undefined &&
          (!Array.isArray(list.uniqueKeys) ||
            list.uniqueKeys.some((key: unknown) => !has(key, 'string')) ||
            new Set(list.uniqueKeys).size !== list.uniqueKeys.length))
      )
        throw Error(hostText('settings.setting-definitions.listView'));
    }
    if (definition.default !== undefined) validateSettingValue(definition, definition.default);
    return definition;
  });
  const byKey = new Map(definitions.map((field) => [field.key, field]));
  for (const field of definitions) {
    if (field.visibleWhen === undefined) continue;
    const conditions = Array.isArray(field.visibleWhen) ? field.visibleWhen : [field.visibleWhen];
    if (depth !== 0 || !conditions.length)
      throw Error(hostText('settings.setting-definitions.definition'));
    for (const condition of conditions) {
      const source =
        object(condition) && typeof condition.key === 'string'
          ? byKey.get(condition.key)
          : undefined;
      if (
        !source ||
        !object(condition) ||
        source.key === field.key ||
        !['boolean', 'number', 'string', 'select'].includes(source.type) ||
        !['string', 'number', 'boolean'].includes(typeof condition.equals)
      )
        throw Error(hostText('settings.setting-definitions.definition'));
      validateSettingValue(source, condition.equals);
    }
  }
  const checked = new Set<string>();
  const visiting = new Set<string>();
  const visit = (field: SettingDefinition) => {
    if (visiting.has(field.key)) throw Error(hostText('settings.setting-definitions.definition'));
    if (checked.has(field.key)) return;
    visiting.add(field.key);
    const condition = field.visibleWhen;
    for (const entry of condition ? (Array.isArray(condition) ? condition : [condition]) : [])
      visit(byKey.get(entry.key)!);
    visiting.delete(field.key);
    checked.add(field.key);
  };
  for (const field of definitions) visit(field);
  return definitions;
}

export function validateAppletSettings(value: Settings, applets: ExtensionManifest[]) {
  for (const applet of applets)
    for (const definition of applet.settings ?? []) {
      const saved = value.extensions[applet.id]?.settings[definition.key];
      if (saved === undefined) continue;
      const shortcutTemplate = applet.pageCollections?.some(
        (collection) => collection.shortcutDefaultsKey === definition.key,
      );
      validateSettingValue(definition, shortcutTemplate ? discardRetiredConditions(saved) : saved);
    }
}
