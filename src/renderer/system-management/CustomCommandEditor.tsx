import { useHostTranslation } from '../HostTranslation';
import { useContext, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { GroupedDraft, useDraftField } from '../settings-ui/grouped-draft';
import {
  customCommandInputRules,
  customFieldRule,
  requiredConfigKeys,
} from '../../shared/custom-command-input';
import {
  formatCommandDocument,
  readCommandDocument,
  sameCommandValue,
} from '../../shared/custom-command-document';
import { OperationIssueError } from '../../shared/operation-issue';
import { validateInputControl, validateInputScope } from '../settings-ui/input-validation';
import { inputValidationMessage } from '../../shared/input-validation';
import {
  type CustomCommandDefinition,
  type CustomCommandDescriptor,
} from '../../shared/custom-commands';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { SettingsCombobox } from '../settings-ui/SettingsCombobox';
import { SettingsInput, SettingsSelect, SettingsTextarea } from '../settings-ui/SettingsInput';
import { SettingsField, SettingsChoice } from '../settings-ui/SettingsSections';
import { SettingsMcpScope } from '../settings-ui/SettingsMcpAccess';
import { settingsItemId } from '../../shared/settings-catalog';
import { ProcessCommandFields } from './ProcessCommandFields';
import { defaultProcessLaunch } from '../../shared/process-launch';
import { parseCommandDefaults } from '../../shared/command-defaults';
import type { Keybinding } from '../../shared/keybindings';
import { CommandConditionEditor } from '../settings-ui/CommandConditionEditor';
import { conditionExclusions, useConditionProcesses } from '../settings-ui/CommandConditionDetails';
import { ShortcutCaptureField } from '../settings-ui/ShortcutCaptureField';
import { SettingsDescriptionIcon } from '../settings-ui/SettingsHintIcon';
import { SettingsTabs } from '../settings-ui/SettingsTabs';

type EditorTab = 'basic' | 'conditions' | 'options' | 'json';
const editorTabs: readonly EditorTab[] = ['basic', 'conditions', 'options', 'json'];

function EditorPanel({
  tab,
  active,
  id,
  children,
}: {
  tab: EditorTab;
  active: EditorTab;
  id: string;
  children: ReactNode;
}) {
  // Only one representation owns input and validation. Form tabs share their mounted drafts.
  return (
    <section
      role="tabpanel"
      id={id + '-panel-' + tab}
      aria-labelledby={id + '-tab-' + tab}
      hidden={active !== tab}
    >
      {(active === 'json') === (tab === 'json') && children}
    </section>
  );
}

export function CustomCommandEditor({
  saving,
  original,
  duplicateOf,
  types,
  onApply,
  onClose,
  applets,
  categories,
}: {
  categories: { id: string; name: string }[];
  saving?: boolean;
  original: CustomCommandDefinition | null;
  duplicateOf?: CustomCommandDefinition;
  types: CustomCommandDescriptor[];
  onApply(operation: unknown): Promise<unknown>;
  onClose(): void;
  applets: { id: string; title: string }[];
}) {
  const { t: translate } = useHostTranslation();
  const defaults = (id: string) =>
    id === 'appdock.process.start'
      ? { ...defaultProcessLaunch() }
      : Object.fromEntries(
          (types.find((t) => t.id === id)?.fields ?? [])
            .filter((f) => f.default !== undefined)
            .map((f) => [f.key, f.default]),
        );
  const [id] = useDraftField('id', () => original?.id ?? crypto.randomUUID());
  const initial = original ?? duplicateOf;
  const [typeId, setTypeId] = useDraftField('typeId', initial?.typeId ?? types[0]?.id ?? '');
  const [title, setTitle] = useDraftField('title', initial?.title ?? '');
  const [description, setDescription] = useDraftField('description', initial?.description ?? '');
  const [category, setCategory] = useDraftField('category', initial?.category ?? '');
  const [hasDefaults, setHasDefaults] = useDraftField(
    'hasDefaults',
    initial?.defaults !== undefined,
  );
  const [defaultWhen, setDefaultWhen] = useDraftField<Keybinding['when']>('defaultWhen', () =>
    structuredClone(initial?.defaults?.when ?? { scope: 'app', appletIds: [] }),
  );
  const defaultDraft = useConditionProcesses(defaultWhen);
  const draftDefaults = hasDefaults
    ? {
        when: {
          ...conditionExclusions(defaultWhen, defaultDraft),
          ...(defaultWhen.scope === 'exe' ? { processes: defaultDraft.processes } : {}),
        },
      }
    : undefined;
  let commandDefaults = draftDefaults;
  let validDefaults = true;
  if (draftDefaults) {
    try {
      commandDefaults = parseCommandDefaults(draftDefaults);
      validDefaults = !defaultDraft.processError && !defaultDraft.excludedProcessError;
    } catch {
      validDefaults = false;
    }
  }
  const [config, setConfig] = useDraftField<Record<string, unknown>>(
    'config',
    () => initial?.config ?? defaults(typeId),
  );
  const [documentText, setDocumentText] = useDraftField('document', '');
  const [migrate, setMigrate] = useDraftField('migrate', false);
  const [invalidFields, setInvalidFields] = useDraftField<Record<string, boolean>>(
    'invalidFields',
    {},
  );
  const [section, setSection] = useDraftField<EditorTab>('tab', 'basic');
  const tabId = useId();
  const rules = customCommandInputRules();
  const documentInput = useRef<HTMLTextAreaElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (duplicateOf && nameInput.current === document.activeElement) nameInput.current?.select();
  }, [duplicateOf]);
  const type = types.find((t) => t.id === typeId);
  const oldVersion = !!original && original.configVersion !== type?.configVersion;
  const editableConfig = !!type && (!oldVersion || migrate);
  const requiredKeys = type ? requiredConfigKeys(type.configSchema) : [];
  const formConfig = () => {
    const value = { ...config };
    for (const field of type?.fields ?? []) {
      if (
        field.type === 'boolean' &&
        requiredKeys.includes(field.key) &&
        !Object.hasOwn(value, field.key)
      )
        value[field.key] = false;
    }
    return value;
  };
  const setConfigField = (key: string, value: unknown) => {
    const next = { ...config };
    if (value === undefined) delete next[key];
    else next[key] = value;
    setConfig(next);
  };
  const jsonOnly = !type?.fields?.length && typeId !== 'appdock.process.start';
  const retained = useContext(GroupedDraft);
  const clearActionDraft = () => {
    for (const key of retained?.keys() ?? []) if (key.startsWith('action.')) retained?.delete(key);
  };
  const panel = useRef<HTMLDivElement>(null);
  const definitionFromForm = (): CustomCommandDefinition => ({
    id,
    typeId,
    owner: original?.owner ?? type?.owner ?? { kind: 'host' },
    configVersion: original && !migrate ? original.configVersion : (type?.configVersion ?? 1),
    title,
    description,
    ...(category || initial?.category !== undefined ? { category } : {}),
    ...(commandDefaults ? { defaults: commandDefaults } : {}),
    config: editableConfig ? formConfig() : config,
    enabled: true,
    automation: true,
  });
  const readDocument = (text: string) =>
    readCommandDocument(text, definitionFromForm(), types, !!original, editableConfig);
  const documentRule = {
    check(text: string) {
      try {
        readDocument(text);
      } catch (reason) {
        return (reason as Error).message;
      }
    },
  };
  const showDocument = (item: CustomCommandDefinition) => {
    setDocumentText(formatCommandDocument(item));
    setSection('json');
  };
  const selectTab = (next: EditorTab) => {
    if (next === section) return true;
    if (next === 'json') {
      if (!validateInputScope(panel.current, '[data-json-draft]')) return false;
      const invalidProcessText =
        hasDefaults && (defaultDraft.processError || defaultDraft.excludedProcessError);
      if (invalidProcessText || Object.values(invalidFields).some(Boolean)) {
        setSection(invalidProcessText ? 'conditions' : 'basic');
        return false;
      }
      showDocument(definitionFromForm());
      return true;
    }
    if (section === 'json') {
      const text = documentInput.current?.value ?? documentText;
      // The form may still have an incomplete condition. Viewing its JSON does not change the draft.
      if (text === formatCommandDocument(definitionFromForm())) {
        setSection(next);
        return true;
      }
      if (!validateInputControl(documentInput.current)) return false;
      const item = readDocument(text);
      clearActionDraft();
      setInvalidFields({});
      setTypeId(item.typeId);
      setTitle(item.title);
      setDescription(item.description);
      setCategory(item.category ?? '');
      setConfig(item.config);
      setHasDefaults(!!item.defaults);
      const when = item.defaults?.when ?? { scope: 'app', appletIds: [] };
      setDefaultWhen(when);
      defaultDraft.setProcessText((when.processes ?? []).join(', '));
      defaultDraft.setExcludedProcessText((when.excludedProcesses ?? []).join(', '));
    }
    setSection(next);
    return true;
  };
  const declaredFields = (tab: EditorTab) => {
    if (!type?.fields) return;
    // A conditional schema can make different fields necessary for different commands.
    const conditional = [
      '$ref',
      'if',
      'allOf',
      'anyOf',
      'oneOf',
      'not',
      'minProperties',
      'const',
      'enum',
    ].some((key) => Object.hasOwn(type.configSchema, key));
    return type.fields
      .filter((field) => (conditional || requiredKeys.includes(field.key)) === (tab === 'basic'))
      .map((field) => {
        const stored = config[field.key];
        const fieldKey = 'config.' + field.key;
        const validation = customFieldRule(type, field, stored);
        const required = !!validation.required;
        const hasBlankChoice = field.options?.some((option) => !option.value.trim());
        const encodeChoice = (value: string) => (hasBlankChoice ? '=' + value : value);
        return (
          <SettingsField key={typeId + ':' + field.key} title={field.title}>
            {field.type === 'boolean' ? (
              <input
                aria-label={field.title}
                type="checkbox"
                checked={config[field.key] === true}
                onChange={(e) => setConfig({ ...config, [field.key]: e.target.checked })}
              />
            ) : field.type === 'select' ? (
              <SettingsSelect
                aria-label={field.title}
                required={required}
                validation={validation}
                onValidationReveal={() => setSection(tab)}
                validationKey={fieldKey}
                value={typeof stored === 'string' ? encodeChoice(stored) : ''}
                onChange={(e) =>
                  setConfigField(field.key, field.options?.[e.target.selectedIndex - 1]?.value)
                }
              >
                <option value="">{translate('settings.customCommandsSettings.select')}</option>
                {field.options?.map((o) => (
                  <option key={o.value} value={encodeChoice(o.value)}>
                    {o.label}
                  </option>
                ))}
              </SettingsSelect>
            ) : field.type === 'json' ? (
              <JsonField
                label={field.title}
                fieldKey={fieldKey}
                required={required}
                onReveal={() => setSection(tab)}
                value={config[field.key]}
                onChange={(value) => setConfigField(field.key, value)}
              />
            ) : (
              <SettingsInput
                aria-label={field.title}
                required={required}
                validation={validation}
                onValidationReveal={() => setSection(tab)}
                validationKey={fieldKey}
                data-json-draft={
                  field.type === 'number' && config[field.key] !== undefined ? true : undefined
                }
                type={field.type === 'number' ? 'number' : 'text'}
                value={String(config[field.key] ?? '')}
                onChange={(e) =>
                  setConfigField(
                    field.key,
                    e.target.value === ''
                      ? undefined
                      : field.type === 'number'
                        ? Number(e.target.value)
                        : e.target.value,
                  )
                }
              />
            )}
          </SettingsField>
        );
      });
  };
  return (
    <SettingsMcpScope>
      <div ref={panel} className="custom-editor-surface">
        <SettingsDialog
          externalPending={saving}
          inline
          className="custom-command-inline"
          title={
            original
              ? translate('settings.customCommandsSettings.edit')
              : translate('settings.customCommandsSettings.add')
          }
          onClose={onClose}
          valid={
            (!!original || !!type) &&
            (section === 'json' || (validDefaults && !Object.values(invalidFields).some(Boolean)))
          }
          onApply={async () => {
            const fromJson = section === 'json';
            const item = fromJson
              ? readDocument(documentInput.current?.value ?? documentText)
              : definitionFromForm();
            const descriptor = types.find((entry) => entry.id === item.typeId);
            const rawConfigIssue = (message: string) => {
              if (!fromJson && !jsonOnly) showDocument(item);
              return new OperationIssueError({
                kind: 'validation',
                field: fromJson || !jsonOnly ? 'document' : 'config',
                message,
              });
            };
            if (fromJson) {
              const titleIssue = inputValidationMessage(item.title, rules.title);
              if (titleIssue)
                throw new OperationIssueError({
                  kind: 'validation',
                  field: 'document',
                  message: translate('settings.customCommandsSettings.requiredField', {
                    field: translate('settings.customCommandsSettings.name'),
                  }),
                });
            }
            if (editableConfig && descriptor) {
              const missing = requiredConfigKeys(descriptor.configSchema).find(
                (key) => !Object.hasOwn(item.config, key),
              );
              if (missing)
                throw rawConfigIssue(
                  translate('settings.customCommandsSettings.requiredField', { field: missing }),
                );
            }
            const value = {
              title: item.title.trim(),
              description: item.description,
              ...(item.category !== undefined || original?.category !== undefined
                ? { category: item.category?.trim() ?? '' }
                : {}),
              ...(item.defaults ? { defaults: item.defaults } : {}),
              configVersion: item.configVersion,
              config: item.config,
            };
            try {
              if (!original)
                return await onApply({
                  op: 'add',
                  expectedTypeRevision: descriptor?.typeRevision,
                  item: { id, typeId: item.typeId, ...value },
                });
              const changes: Record<string, unknown> = Object.fromEntries(
                Object.entries(value).filter(
                  ([key, v]) => !sameCommandValue(v, original[key as keyof typeof original]),
                ),
              );
              if (!item.defaults && original.defaults) changes.defaults = null;
              if ('configVersion' in changes) changes.config = item.config;
              if (Object.keys(changes).length)
                return await onApply({
                  op: 'update',
                  id,
                  changes,
                  expectedTypeRevision: descriptor?.typeRevision,
                });
            } catch (reason) {
              if (reason instanceof OperationIssueError && reason.issue.kind === 'validation') {
                if (reason.issue.field === 'config') throw rawConfigIssue(reason.message);
                if (fromJson && reason.issue.field)
                  throw new OperationIssueError({ ...reason.issue, field: 'document' });
              }
              throw reason;
            }
          }}
        >
          {(ready, setError) => (
            <>
              <SettingsTabs<EditorTab>
                id={tabId}
                tabs={editorTabs}
                value={section}
                change={selectTab}
                className="custom-command-section-switch"
                ariaLabel={translate('settings.customCommandsSettings.edit')}
                label={(tab) => translate(`settings.customCommandsSettings.${tab}`)}
              />
              <div className="custom-command-editor" data-testid="custom-command-editor">
                <EditorPanel id={tabId} tab="basic" active={section}>
                  <SettingsField
                    settingKey="title"
                    title={translate('settings.customCommandsSettings.name')}
                  >
                    <SettingsInput
                      ref={nameInput}
                      aria-label={translate('settings.customCommandsSettings.name')}
                      required
                      validation={rules.title}
                      validationKey="title"
                      onValidationReveal={() => setSection('basic')}
                      data-initial-focus={section === 'basic' || undefined}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                  </SettingsField>
                  <SettingsField
                    settingKey="category"
                    title={translate('commands.category.label')}
                    hint={translate('commands.category.example')}
                  >
                    <SettingsCombobox
                      label={translate('commands.category.label')}
                      options={categories}
                      validation={rules.category}
                      validationKey="category"
                      onValidationReveal={() => setSection('basic')}
                      value={category}
                      onChange={setCategory}
                    />
                  </SettingsField>
                  <SettingsField
                    settingKey="typeId"
                    title={translate('settings.customCommandsSettings.kind')}
                  >
                    <div className="custom-command-select">
                      <select
                        data-testid="custom-command-kind"
                        aria-label={translate('settings.customCommandsSettings.kind')}
                        value={typeId}
                        disabled={!!original}
                        onChange={(e) => {
                          const value = e.target.value;
                          clearActionDraft();
                          setTypeId(value);
                          const next = defaults(value);
                          setConfig(next);
                          setInvalidFields({});
                        }}
                      >
                        {!type && (
                          <option value={typeId}>
                            {typeId || translate('settings.customCommandsSettings.noType')}
                          </option>
                        )}
                        {types.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                      </select>
                      <SettingsDescriptionIcon
                        title={translate('settings.customCommandsSettings.kind')}
                        description={type?.description}
                        testId="custom-command-kind-info"
                      />
                    </div>
                  </SettingsField>
                  {oldVersion && type && (
                    <SettingsChoice
                      label={translate('settings.customCommandsSettings.upgradeConfig', {
                        configVersion: type.configVersion,
                      })}
                      checked={migrate}
                      onChange={(checked) => {
                        clearActionDraft();
                        setMigrate(checked);
                        const next = checked ? defaults(typeId) : original!.config;
                        setConfig(next);
                        setInvalidFields({});
                      }}
                    />
                  )}
                  <SettingsMcpScope
                    itemId={settingsItemId('custom-commands', 'config:' + typeId)}
                    fieldKey="config"
                  >
                    {!editableConfig || jsonOnly ? (
                      <SettingsField
                        settingKey="config"
                        title={translate('settings.customCommandsSettings.configJson')}
                      >
                        <JsonField
                          key={typeId + ':' + migrate}
                          label={translate('settings.customCommandsSettings.configJson')}
                          fieldKey="config"
                          objectOnly
                          required
                          readOnly={!editableConfig}
                          value={config}
                          onReveal={() => setSection('basic')}
                          onChange={(value) => setConfig(value as Record<string, unknown>)}
                        />
                      </SettingsField>
                    ) : typeId === 'appdock.input.sendKeys' ? (
                      <ShortcutCaptureField
                        mode="send"
                        showDescription={false}
                        label={translate('settings.customCommandsSettings.inputKeys')}
                        value={typeof config.keys === 'string' ? config.keys : ''}
                        validation={{ required: true }}
                        validationKey="config.keys"
                        onValidationReveal={() => setSection('basic')}
                        onChange={(keys) => setConfig({ ...config, keys })}
                        recordingReady={ready}
                        setError={setError}
                      />
                    ) : typeId === 'appdock.process.start' ? (
                      <ProcessCommandFields
                        config={config}
                        onChange={setConfig}
                        onReveal={() => setSection('basic')}
                      />
                    ) : (
                      declaredFields('basic')
                    )}
                  </SettingsMcpScope>
                </EditorPanel>
                <EditorPanel id={tabId} tab="conditions" active={section}>
                  <SettingsMcpScope fieldKey="defaults">
                    <CommandConditionEditor
                      when={defaultWhen}
                      onChange={(when) => {
                        setHasDefaults(true);
                        setDefaultWhen(when);
                      }}
                      applets={applets}
                      draft={defaultDraft}
                      inherit={{
                        label: translate('settings.customCommandsSettings.defaultScope'),
                        selected: !hasDefaults,
                        onSelect: () => setHasDefaults(false),
                      }}
                    />
                  </SettingsMcpScope>
                </EditorPanel>
                <EditorPanel id={tabId} tab="options" active={section}>
                  <SettingsField
                    settingKey="description"
                    title={translate('settings.customCommandsSettings.description')}
                  >
                    <SettingsTextarea
                      aria-label={translate('settings.customCommandsSettings.description')}
                      data-initial-focus={section === 'options' || undefined}
                      validation={rules.description}
                      validationKey="description"
                      onValidationReveal={() => setSection('options')}
                      value={description}
                      rows={3}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </SettingsField>
                  {editableConfig && !jsonOnly && (
                    <SettingsMcpScope
                      itemId={settingsItemId('custom-commands', 'config:' + typeId)}
                      fieldKey="config"
                    >
                      {declaredFields('options')}
                    </SettingsMcpScope>
                  )}
                </EditorPanel>
                <EditorPanel id={tabId} tab="json" active={section}>
                  <SettingsTextarea
                    ref={documentInput}
                    className="custom-command-document"
                    aria-label={translate('settings.customCommandsSettings.document')}
                    value={documentText}
                    validation={documentRule}
                    validationKey="document"
                    data-initial-focus
                    spellCheck={false}
                    onChange={(e) => setDocumentText(e.target.value)}
                  />
                  {type && (
                    <details className="custom-command-schema">
                      <summary>{translate('settings.customCommandsSettings.schema')}</summary>
                      <SettingsTextarea
                        aria-label={translate('settings.customCommandsSettings.schema')}
                        rows={6}
                        readOnly
                        spellCheck={false}
                        value={JSON.stringify(type.configSchema, null, 2)}
                      />
                    </details>
                  )}
                </EditorPanel>
              </div>
            </>
          )}
        </SettingsDialog>
      </div>
    </SettingsMcpScope>
  );
}
function JsonField({
  label,
  fieldKey,
  required,
  readOnly,
  objectOnly,
  onReveal,
  value,
  onChange,
}: {
  label: string;
  fieldKey: string;
  required: boolean;
  readOnly?: boolean;
  objectOnly?: boolean;
  onReveal(): void;
  value: unknown;
  onChange(value: unknown): void;
}) {
  const [text, setText] = useDraftField(
    'action.json.' + fieldKey,
    JSON.stringify(value, null, 2) ?? '',
  );
  const rules = customCommandInputRules()[objectOnly ? 'config' : 'json'];
  return (
    <>
      <SettingsTextarea
        aria-label={label}
        required={required}
        readOnly={readOnly}
        validation={{ required, check: (input) => (input.trim() ? rules.check(input) : undefined) }}
        validationKey={fieldKey}
        data-json-draft={objectOnly || text.trim() ? true : undefined}
        onValidationReveal={onReveal}
        value={text}
        rows={5}
        onChange={(e) => {
          setText(e.target.value);
          if (!e.target.value.trim()) {
            if (!objectOnly) onChange(undefined);
          } else if (!inputValidationMessage(e.target.value, rules))
            onChange(JSON.parse(e.target.value));
        }}
      />
    </>
  );
}
