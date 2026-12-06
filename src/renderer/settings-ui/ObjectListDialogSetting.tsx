import { useHostTranslation } from '../HostTranslation';
import { CommandText } from './CommandText';
import { useRef, useState } from 'react';
import type { SettingDefinition } from '../../shared/contracts';
import {
  normalizeObject,
  objectFieldValue,
  isObjectFieldEnabled,
  readObjectList,
  setObjectField,
} from '../../shared/object-list';
import {
  settingInputValidation,
  settingListFieldKey,
  validateSettingListInput,
} from '../../shared/setting-input-validation';
import { SettingsDialog } from './SettingsModal';
import { SettingsField, SettingsSection } from './SettingsSections';
import { SettingsInput, SettingsUrlInput, SettingsTextarea, numberInput } from './SettingsInput';
import { SettingsListTable, ListIcon } from './SettingsListTable';
import { DirectoryListInput } from './DirectoryListInput';
import { SettingImageInput } from './SettingImageInput';
import { useSettingsFeedback } from './SettingsStatus';

export function ObjectListDialogSetting({
  testId,
  definition,
  listFrame,
  value,
  deleteDetail,
  onCommit,
  onOpen,
}: {
  testId?: string;
  listFrame?: React.ComponentProps<typeof SettingsListTable>['listFrame'];
  definition: SettingDefinition;
  value: unknown;
  deleteDetail?: string;
  onCommit(value: Record<string, unknown>[], before: Record<string, unknown>[]): Promise<unknown>;
  onOpen?(entry: Record<string, unknown>): Promise<unknown>;
}) {
  const { t: translate } = useHostTranslation();
  let entries: Record<string, unknown>[] = [],
    loadError = '';
  try {
    entries = readObjectList(value ?? definition.default ?? []);
    for (const entry of entries)
      for (const field of definition.fields ?? []) objectFieldValue(entry, field);
  } catch {
    loadError = translate('settings.objectListDialogSetting.unreadable');
  }
  const view = definition.list!,
    fields = definition.fields ?? [];
  const [dialog, setDialog] = useState<{
    kind: 'edit' | 'delete';
    index: number;
    before: Record<string, unknown>[];
    draft: Record<string, unknown>;
  } | null>(null);
  const [pending, setPending] = useState(false),
    [error, setError] = useState('');
  const running = useRef(false);
  const fieldKey = (key: string) =>
    settingListFieldKey(dialog!.index < 0 ? dialog!.before.length : dialog!.index, key);
  const commit = async (next: Record<string, unknown>[], before: Record<string, unknown>[]) => {
    if (running.current) throw Error(translate('settings.objectListDialogSetting.pending'));
    running.current = true;
    setPending(true);
    setError('');
    try {
      validateSettingListInput(definition, next, before);
      await onCommit(next, before);
    } finally {
      running.current = false;
      setPending(false);
    }
  };
  const immediate = (next: Record<string, unknown>[]) =>
    void commit(next, entries).catch((e) => setError(String(e.message ?? e)));
  const open = (kind: 'edit' | 'delete', index = -1) => {
    const draft = structuredClone(normalizeObject(index < 0 ? {} : entries[index], fields));
    if (index < 0 && view.idKey) draft[view.idKey] = crypto.randomUUID();
    setDialog({
      kind,
      index,
      before: structuredClone(entries),
      draft,
    });
  };
  const update = (field: SettingDefinition, next: unknown) => {
    setDialog((current) => {
      if (!current || current.kind !== 'edit' || !isObjectFieldEnabled(current.draft, field, fields))
        return current;
      const draft = { ...current.draft };
      setObjectField(draft, field, next);
      return { ...current, draft };
    });
  };
  useSettingsFeedback({ error: loadError || error, busy: pending, target: definition.title });
  if (loadError)
    return listFrame ? (
      <SettingsSection
        title={definition.title}
        description={listFrame.description}
        headingActions={listFrame.headingActions}
      >
        <p>{loadError}</p>
      </SettingsSection>
    ) : null;
  return (
    <>
      <SettingsListTable
        virtualize
        wrapCells={false}
        testId={testId}
        actionsAlign="start"
        definition={definition}
        listFrame={listFrame}
        entries={entries}
        busy={pending}
        extra={
          onOpen
            ? (entry) => (
                <button
                  type="button"
                  className="settings-list-icon"
                  title={translate('settings.objectListDialogSetting.open')}
                  aria-label={translate('settings.objectListDialogSetting.openItem', {
                    value: String(entry[view.titleKey]),
                  })}
                  disabled={!entry.enabled || pending}
                  onClick={() =>
                    void onOpen(entry).catch((error) => setError(String(error.message ?? error)))
                  }
                >
                  <ListIcon kind="open" />
                </button>
              )
            : undefined
        }
        onAdd={() => open('edit')}
        onEdit={(i) => open('edit', i)}
        order={{
          allEntries: () => structuredClone(entries),
          id: (_, index) => String(index),
          apply: (ordered, _original, before) =>
            commit(
              ordered.map((id) => before[Number(id)]),
              before,
            ),
        }}
        onDelete={(i) =>
          view.confirmDelete ? open('delete', i) : immediate(entries.filter((_, n) => n !== i))
        }
        onToggle={(i) =>
          immediate(
            entries.map((entry, n) =>
              n === i ? { ...entry, [view.enabledKey!]: !entry[view.enabledKey!] } : entry,
            ),
          )
        }
      />
      {dialog && (
        <SettingsDialog
          title={translate(
            dialog.kind === 'delete'
              ? 'settings.objectListDialogSetting.deleteTitle'
              : dialog.index < 0
                ? 'settings.objectListDialogSetting.addTitle'
                : 'settings.objectListDialogSetting.editTitle',
            {
              item: definition.itemTitle ?? translate('settings.objectListDialogSetting.item'),
              index: view.showIndex && dialog.index >= 0 ? dialog.index + 1 : '',
            },
          )}
          onClose={() => setDialog(null)}
          applyAppearance={dialog.kind === 'delete' ? 'destructive' : 'primary'}
          message={dialog.kind === 'delete' ? deleteDetail : undefined}
          applyLabel={
            dialog.kind === 'delete' ? translate('settings.objectListDialogSetting.delete') : 'OK'
          }
          onApply={async () => {
            const next =
              dialog.kind === 'delete'
                ? dialog.before.filter((_, i) => i !== dialog.index)
                : dialog.index < 0
                  ? [...dialog.before, dialog.draft]
                  : dialog.before.map((entry, i) => (i === dialog.index ? dialog.draft : entry));
            await commit(next, dialog.before);
          }}
        >
          {dialog.kind === 'delete' ? (
            <p>
              {translate('settings.objectListDialogSetting.deleteConfirm', {
                name: String(dialog.draft[view.titleKey]),
              })}
            </p>
          ) : (
            fields
              .filter((field) => field.key !== view.idKey)
              .map((field) => {
                const current = objectFieldValue(dialog.draft, field),
                  choices = field.options ?? [];
                return (
                  <SettingsField
                    key={field.key}
                    settingKey={field.key}
                    disabled={!isObjectFieldEnabled(dialog.draft, field, fields)}
                    title={field.title}
                    description={field.description && <CommandText text={field.description} />}
                  >
                    {field.type === 'boolean' ? (
                      <input
                        data-testid={testId ? `${testId}/${field.key}:input` : undefined}
                        type="checkbox"
                        aria-label={field.title}
                        checked={Boolean(current)}
                        onChange={(e) => update(field, e.target.checked)}
                      />
                    ) : field.type === 'select' ? (
                      <select
                        data-testid={testId ? `${testId}/${field.key}:select` : undefined}
                        aria-label={field.title}
                        value={String(current ?? '')}
                        onChange={(e) => update(field, e.target.value)}
                      >
                        {!choices.some((choice) => choice.value === current) && (
                          <option value={String(current ?? '')}>
                            {current
                              ? translate('settings.objectListDialogSetting.currentValue', {
                                  current: String(current),
                                })
                              : translate('settings.objectListDialogSetting.select')}
                          </option>
                        )}
                        {choices.map((choice) => (
                          <option key={choice.value} value={choice.value}>
                            {choice.label}
                          </option>
                        ))}
                      </select>
                    ) : field.type === 'string-list' && field.format === 'directory' ? (
                      <DirectoryListInput
                        label={field.title}
                        value={(current as string[]) ?? []}
                        onChange={(next) => update(field, next)}
                      />
                    ) : field.type === 'string-list' ? (
                      <SettingsTextarea
                        data-testid={testId ? `${testId}/${field.key}:textarea` : undefined}
                        aria-label={field.title}
                        value={((current as string[]) ?? []).join('\n')}
                        onChange={(e) => update(field, e.target.value.split('\n').filter(Boolean))}
                      />
                    ) : field.type === 'registered-image' ? (
                      <SettingImageInput
                        testId={testId ? `${testId}/${field.key}:image` : undefined}
                        value={current}
                        label={field.title}
                        onChange={(next) => update(field, next)}
                      />
                    ) : field.format === 'url' ? (
                      <SettingsUrlInput
                        data-testid={testId ? `${testId}/${field.key}:input` : undefined}
                        aria-label={field.title}
                        value={String(current ?? '')}
                        validation={settingInputValidation(field)}
                        validationKey={fieldKey(field.key)}
                        onChange={(e) => update(field, e.target.value.trim())}
                      />
                    ) : (
                      <SettingsInput
                        data-testid={testId ? `${testId}/${field.key}:input` : undefined}
                        aria-label={field.title}
                        type={field.type === 'number' ? 'number' : 'text'}
                        validation={settingInputValidation(field)}
                        validationKey={fieldKey(field.key)}
                        min={field.minimum}
                        max={field.maximum}
                        step={field.step ?? 'any'}
                        value={String(current ?? '')}
                        onChange={(e) =>
                          update(
                            field,
                            field.type === 'number' ? numberInput(e.target.value) : e.target.value,
                          )
                        }
                      />
                    )}
                  </SettingsField>
                );
              })
          )}
        </SettingsDialog>
      )}
    </>
  );
}
