import type { SettingDefinition } from './contracts';
import { jsonObject, validateJson, checkCustomSchema } from './custom-commands';
import { hostText } from './i18n';

export interface ServiceProviderDeclaration {
  contract: string;
  methods: string[];
}
export interface SettingsProviderDeclaration {
  id: string;
  key: string;
  title: string;
  scope: 'device';
  tabs: { id: string; title: string; description?: string; recovery?: boolean }[];
  actions: {
    id: string;
    localOnly: true;
    permission: 'read' | 'write' | 'execute';
    inputSchema: Record<string, unknown>;
    outputSchema: Record<string, unknown>;
  }[];
}
export interface CommandCollectionDeclaration {
  id: string;
  prefix: string;
  serviceContract: string;
  settingKey: string;
  path: string[];
  idKey: string;
  titleKey: string;
  enabledKey: string;
  automationKey?: string;
  allowAutomation: boolean;
  completion: 'accepted' | 'handlerReturned';
  settingsProvider: string;
  tab: string;
  editAction?: string;
}
const providerActionIcons = ['download', 'upload', 'refresh'] as const;
type ProviderActionIcon = (typeof providerActionIcons)[number];
export interface ProviderAction {
  icon?: ProviderActionIcon;
  id: string;
  title: string;
  disabled?: boolean;
  rowId?: string;
  values?: Record<string, unknown>;
  confirm?: string;
  role?: 'add' | 'edit' | 'delete' | 'toggle' | 'order';
  primary?: boolean;
}
export interface ProviderField extends SettingDefinition {
  readOnly?: boolean;
  masked?: boolean;
  presentation?: 'multiline' | 'url' | 'lines';
  initialFocus?: boolean;
  required?: boolean;
  onChange?: ProviderAction;
}
export interface ProviderPanel {
  id: string;
  title: string;
  description?: string;
  fields?: ProviderField[];
  values?: Record<string, unknown>;
  columns?: { key: string; title: string }[];
  rows?: { id: string; values: Record<string, unknown>; actions?: ProviderAction[] }[];
  actions?: ProviderAction[];
  list?: {
    titleKey: string;
    descriptionKey?: string;
    enabledKey?: string;
    commandIdKey?: string;
    /** Accepted for compatibility with older provider list descriptors. */
    publishedKey?: string;
  };
}
export interface ProviderView {
  revision: string;
  available: boolean;
  reason?: string;
  tabs: { id: string; panels: ProviderPanel[]; toolbar?: ProviderToolbarItem[] }[];
}
export interface ProviderToolbarWarning {
  title: string;
  warning: string;
  action: ProviderAction;
}
export type ProviderToolbarItem =
  | ProviderAction
  | { title: string; icon?: ProviderActionIcon; items: ProviderAction[] }
  | ProviderToolbarWarning;
export interface ProviderDialog {
  title: string;
  fields: ProviderField[];
  values: Record<string, unknown>;
  submit: ProviderAction;
  actions?: ProviderAction[];
  revision: string;
  onOpen?: ProviderAction;
}
export interface ProviderReply {
  value?: unknown;
  dialog?: ProviderDialog;
  panel?: ProviderPanel;
  issue?: import('./operation-issue').OperationIssue;
  feedback?: string;
  warning?: string;
}
export interface ProviderRequest {
  requestId: string;
  authorization: string;
  method: string;
  params: Record<string, unknown>;
  actor: {
    owner: string;
    kind: 'host' | 'applet' | 'mcp';
    external: boolean;
    management?: boolean;
  };
}
export interface ProviderSettingsSnapshot {
  revision: string;
  value: unknown;
  secrets: Record<string, string>;
}
export interface ProviderSavePlan {
  value: unknown;
  secrets?: { key: string; value: string | null }[];
}
export interface ProviderHostApi {
  http: {
    open(
      id: string,
      url: string,
      init: { method: string; headers: string[][]; body?: string },
      authorization: string,
    ): Promise<{ status: number; statusText: string; headers: string[][]; hasBody: boolean }>;
    read(id: string): Promise<{ done: boolean; data?: string }>;
    cancel(id: string): Promise<void>;
  };
  settings(providerId: string): Promise<ProviderSettingsSnapshot>;
  commit(
    providerId: string,
    expectedRevision: string,
    plan: ProviderSavePlan,
    authorization: string,
    dryRun?: boolean,
  ): Promise<ProviderSettingsSnapshot>;
  authorize(authorization: string, retain?: boolean): Promise<ProviderRequest['actor']>;
  release(authorization: string): Promise<void>;
  changed(): Promise<void>;
  report(event: Record<string, unknown>): Promise<void>;
  commands(
    collection: string,
    revision: string,
    commands: { id: string; available: boolean; disabledReason?: string }[],
  ): Promise<void>;
  jobs: {
    create(
      authorization: string,
      input: { serverId: string; toolName: string },
    ): Promise<Record<string, unknown>>;
    sent(jobId: string, authorization: string): Promise<void>;
    retain(jobId: string, result: unknown, authorization: string): Promise<void>;
    finish(
      jobId: string,
      state: string,
      error: unknown,
      authorization: string,
    ): Promise<Record<string, unknown>>;
    get(jobId: string, authorization: string): Promise<Record<string, unknown>>;
  };
}
const identifier = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[a-z0-9][a-zA-Z0-9._/-]*$/.test(v) &&
  !['__proto__', 'constructor', 'prototype'].includes(v);
export { identifier as isProviderIdentifier };
const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every(identifier) && new Set(v).size === v.length;
const fail = (): never => {
  throw new Error(hostText('services.providers.invalidDeclaration'));
};
export function parseProviders(value: Record<string, unknown>) {
  validateJson(value.serviceProviders ?? []);
  validateJson(value.settingsProviders ?? []);
  validateJson(value.commandCollections ?? []);
  const services = value.serviceProviders ?? [],
    settings = value.settingsProviders ?? [],
    commands = value.commandCollections ?? [];
  if (!Array.isArray(services) || !Array.isArray(settings) || !Array.isArray(commands))
    return fail();
  for (const s of services)
    if (
      !jsonObject(s) ||
      !identifier(s.contract) ||
      !strings(s.methods) ||
      Object.keys(s).some((k) => !['contract', 'methods'].includes(k))
    )
      return fail();
  for (const s of settings) {
    if (
      !jsonObject(s) ||
      !identifier(s.id) ||
      !identifier(s.key) ||
      typeof s.title !== 'string' ||
      !s.title.trim() ||
      s.scope !== 'device' ||
      !Array.isArray(s.actions) ||
      !Array.isArray(s.tabs) ||
      Object.keys(s).some((k) => !['id', 'key', 'title', 'scope', 'tabs', 'actions'].includes(k))
    )
      return fail();
    for (const action of s.actions) {
      if (
        !jsonObject(action) ||
        !identifier(action.id) ||
        action.localOnly !== true ||
        typeof action.permission !== 'string' ||
        !['read', 'write', 'execute'].includes(action.permission) ||
        !jsonObject(action.inputSchema) ||
        !jsonObject(action.outputSchema) ||
        Object.keys(action).some(
          (key) => !['id', 'localOnly', 'permission', 'inputSchema', 'outputSchema'].includes(key),
        )
      )
        return fail();
      checkCustomSchema(action.inputSchema);
      checkCustomSchema(action.outputSchema);
    }
    if (new Set(s.actions.map((action) => action.id)).size !== s.actions.length) return fail();
    if (
      s.tabs.some(
        (t) =>
          !jsonObject(t) ||
          !identifier(t.id) ||
          typeof t.title !== 'string' ||
          (t.description !== undefined && typeof t.description !== 'string') ||
          (t.recovery !== undefined && typeof t.recovery !== 'boolean') ||
          Object.keys(t).some((k) => !['id', 'title', 'description', 'recovery'].includes(k)),
      )
    )
      return fail();
    if (new Set(s.tabs.map((t) => t.id)).size !== s.tabs.length) return fail();
  }
  for (const c of commands)
    if (
      !jsonObject(c) ||
      !identifier(c.id) ||
      !identifier(c.prefix) ||
      !identifier(c.serviceContract) ||
      !identifier(c.settingKey) ||
      !strings(c.path) ||
      !identifier(c.idKey) ||
      !identifier(c.titleKey) ||
      !identifier(c.enabledKey) ||
      (c.automationKey !== undefined && !identifier(c.automationKey)) ||
      typeof c.allowAutomation !== 'boolean' ||
      typeof c.completion !== 'string' ||
      !['accepted', 'handlerReturned'].includes(c.completion) ||
      !settings.some(
        (s) =>
          s.id === c.settingsProvider &&
          s.key === c.settingKey &&
          Array.isArray(s.tabs) &&
          s.tabs.some((t: unknown) => jsonObject(t) && t.id === c.tab),
      ) ||
      !services.some(
        (s) => s.contract === c.serviceContract && s.methods.includes('commands.execute'),
      ) ||
      (c.editAction !== undefined &&
        !settings.some(
          (s) =>
            s.id === c.settingsProvider &&
            Array.isArray(s.actions) &&
            s.actions.some((a: unknown) => jsonObject(a) && a.id === c.editAction),
        )) ||
      Object.keys(c).some(
        (k) =>
          ![
            'id',
            'prefix',
            'serviceContract',
            'settingKey',
            'path',
            'idKey',
            'titleKey',
            'enabledKey',
            'automationKey',
            'allowAutomation',
            'completion',
            'settingsProvider',
            'tab',
            'editAction',
          ].includes(k),
      )
    )
      return fail();
  for (const c of commands)
    if (
      commands.some(
        (other) =>
          other !== c &&
          (other.prefix === c.prefix ||
            other.prefix.startsWith(c.prefix + '.') ||
            c.prefix.startsWith(other.prefix + '.')),
      )
    )
      return fail();
  for (const [items, key] of [
    [services, 'contract'],
    [settings, 'id'],
    [settings, 'key'],
    [commands, 'id'],
  ] as const)
    if (new Set(items.map((s) => s[key])).size !== items.length) return fail();
  return {
    serviceProviders: structuredClone(services) as ServiceProviderDeclaration[],
    settingsProviders: structuredClone(settings) as SettingsProviderDeclaration[],
    commandCollections: structuredClone(commands) as CommandCollectionDeclaration[],
  };
}

export class ProviderError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Reject malformed or executable UI descriptions before they cross into the renderer. */
export function validateProviderView(
  value: unknown,
  declaration: SettingsProviderDeclaration,
  snapshot: boolean,
) {
  const invalid: () => never = () => {
    throw new ProviderError('INVALID_RESPONSE', hostText('services.providers.invalidResponse'));
  };
  if (!jsonObject(value)) return invalid();
  const actions = new Set(['snapshot', ...declaration.actions.map((a) => a.id)]);
  const action = (a: unknown) => {
    if (
      !jsonObject(a) ||
      typeof a.id !== 'string' ||
      !actions.has(a.id) ||
      typeof a.title !== 'string' ||
      (a.icon !== undefined &&
        (!providerActionIcons.includes(a.icon as ProviderActionIcon) || !a.title.trim())) ||
      (a.disabled !== undefined && typeof a.disabled !== 'boolean') ||
      (a.rowId !== undefined && typeof a.rowId !== 'string') ||
      (a.values !== undefined && !jsonObject(a.values)) ||
      (a.confirm !== undefined && typeof a.confirm !== 'string') ||
      (a.primary !== undefined && typeof a.primary !== 'boolean') ||
      (a.role !== undefined &&
        (typeof a.role !== 'string' ||
          !['add', 'edit', 'delete', 'toggle', 'order'].includes(a.role)))
    )
      invalid();
  };
  const fields = (list: unknown, values: unknown) => {
    if (
      !Array.isArray(list) ||
      !jsonObject(values) ||
      new Set(list.map((f) => (jsonObject(f) ? f.key : undefined))).size !== list.length
    )
      invalid();
    for (const f of list) {
      if (
        !jsonObject(f) ||
        !identifier(f.key) ||
        typeof f.title !== 'string' ||
        (f.description !== undefined && typeof f.description !== 'string') ||
        typeof f.type !== 'string' ||
        !['string', 'boolean', 'json', 'select', 'number', 'string-list'].includes(f.type) ||
        (f.presentation !== undefined &&
          (typeof f.presentation !== 'string' ||
            !['multiline', 'url', 'lines'].includes(f.presentation))) ||
        (f.presentation === 'lines' && f.type !== 'string-list') ||
        ['initialFocus', 'required', 'readOnly', 'masked'].some(
          (key) => f[key] !== undefined && typeof f[key] !== 'boolean',
        ) ||
        (f.options !== undefined &&
          (!Array.isArray(f.options) ||
            f.options.some(
              (o) => !jsonObject(o) || typeof o.value !== 'string' || typeof o.label !== 'string',
            ))) ||
        (f.visibleWhen !== undefined &&
          (Array.isArray(f.visibleWhen) ? f.visibleWhen : [f.visibleWhen]).some(
            (c) => !jsonObject(c) || !identifier(c.key),
          )) ||
        (f.masked === true &&
          values[f.key] !== undefined &&
          values[f.key] !== null &&
          values[f.key] !== '')
      )
        invalid();
      if (f.onChange !== undefined) {
        action(f.onChange);
        const onChangeId = jsonObject(f.onChange) ? f.onChange.id : undefined;
        if (!declaration.actions.some((a) => a.id === onChangeId && a.permission === 'read'))
          invalid();
      }
    }
  };
  const hasActionRole = (list: unknown, role: string) =>
    Array.isArray(list) && list.some((a) => jsonObject(a) && a.role === role);
  const panel = (panel: unknown) => {
    if (
      !jsonObject(panel) ||
      !identifier(panel.id) ||
      typeof panel.title !== 'string' ||
      (panel.description !== undefined && typeof panel.description !== 'string')
    )
      invalid();
    fields(panel.fields ?? [], panel.values ?? {});
    if (
      panel.columns !== undefined &&
      (!Array.isArray(panel.columns) ||
        panel.columns.some(
          (c: unknown) => !jsonObject(c) || !identifier(c.key) || typeof c.title !== 'string',
        ))
    )
      invalid();
    if (panel.rows !== undefined) {
      if (!Array.isArray(panel.rows)) invalid();
      for (const row of panel.rows) {
        if (
          !jsonObject(row) ||
          typeof row.id !== 'string' ||
          !jsonObject(row.values) ||
          !Array.isArray(row.actions ?? [])
        )
          invalid();
        if (Array.isArray(row.actions)) row.actions.forEach(action);
      }
    }
    if (!Array.isArray(panel.actions ?? [])) invalid();
    if (Array.isArray(panel.actions)) panel.actions.forEach(action);
    if (panel.list !== undefined) {
      const list = panel.list;
      if (
        !jsonObject(list) ||
        !identifier(list.titleKey) ||
        !Array.isArray(panel.rows) ||
        !Array.isArray(panel.columns) ||
        !panel.columns.some((c: unknown) => jsonObject(c) && c.key === list.titleKey) ||
        Object.entries(list).some(
          ([key, value]) =>
            !['titleKey', 'descriptionKey', 'enabledKey', 'commandIdKey', 'publishedKey'].includes(
              key,
            ) || !identifier(value),
        )
      )
        invalid();
      if (
        !hasActionRole(panel.actions, 'add') ||
        panel.rows.some(
          (r: unknown) =>
            !jsonObject(r) ||
            !hasActionRole(r.actions, 'edit') ||
            !hasActionRole(r.actions, 'delete'),
        )
      )
        invalid();
    }
    if (
      Array.isArray(panel.rows) &&
      new Set(panel.rows.map((r: unknown) => (jsonObject(r) ? r.id : undefined))).size !==
        panel.rows.length
    )
      invalid();
  };
  if (snapshot) {
    if (
      typeof value.revision !== 'string' ||
      typeof value.available !== 'boolean' ||
      !Array.isArray(value.tabs)
    )
      invalid();
    for (const tab of value.tabs) {
      if (
        !jsonObject(tab) ||
        !declaration.tabs.some((t) => t.id === tab.id) ||
        !Array.isArray(tab.panels)
      )
        invalid();
      tab.panels.forEach(panel);
      if (tab.toolbar !== undefined) {
        if (!Array.isArray(tab.toolbar)) invalid();
        for (const item of tab.toolbar) {
          if (jsonObject(item) && 'warning' in item) {
            if (
              Object.keys(item).some((key) => !['title', 'warning', 'action'].includes(key)) ||
              typeof item.title !== 'string' ||
              !item.title.trim() ||
              typeof item.warning !== 'string' ||
              !item.warning.trim()
            )
              invalid();
            action(item.action);
          } else if (jsonObject(item) && 'items' in item) {
            if (
              Object.keys(item).some((key) => !['title', 'items', 'icon'].includes(key)) ||
              typeof item.title !== 'string' ||
              !item.title.trim() ||
              (item.icon !== undefined &&
                !providerActionIcons.includes(item.icon as ProviderActionIcon)) ||
              !Array.isArray(item.items) ||
              !item.items.length
            )
              invalid();
            item.items.forEach(action);
          } else action(item);
        }
      }
    }
  } else if (value.dialog !== undefined) {
    const d = value.dialog;
    if (
      !jsonObject(d) ||
      typeof d.title !== 'string' ||
      typeof d.revision !== 'string' ||
      !Array.isArray(d.actions ?? [])
    )
      invalid();
    fields(d.fields, d.values);
    action(d.submit);
    if (d.onOpen !== undefined) {
      action(d.onOpen);
      const onOpenId = jsonObject(d.onOpen) ? d.onOpen.id : undefined;
      if (!declaration.actions.some((a) => a.id === onOpenId && a.permission === 'read'))
        invalid();
    }
    if (Array.isArray(d.actions)) d.actions.forEach(action);
  }
  if (!snapshot && value.panel !== undefined) panel(value.panel);
  validateJson(value);
  return value;
}
