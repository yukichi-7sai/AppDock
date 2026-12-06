import { useId, useRef, useState } from 'react';
import {
  type FolderSource,
  type FolderSourceAccess,
  type FolderSourceSnapshot,
} from '../../shared/folder-sources';
import {
  folderSourceNameValidation,
  folderSourcePathValidation,
} from '../../shared/folder-source-validation';
import { inputValidationMessage } from '../../shared/input-validation';
import { standardSpaceRoot } from '../../shared/space';
import { folderColumns, type FolderColumn } from '../../shared/space-management';
import { useHostTranslation } from '../HostTranslation';
import { DirectorySettingInput } from '../settings-ui/DirectorySettingInput';
import { SettingsInput } from '../settings-ui/SettingsInput';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { SettingsChoice, SettingsField } from '../settings-ui/SettingsSections';
import { useManagementDraftGuard } from '../ui/management-list/useManagementDraftGuard';
import { SpaceManagementForm } from './SpaceManagementForm';
import {
  SpaceManagementList,
  useSpaceManagementEditor,
  type SectionProps,
} from './SpaceManagementList';

function draftFor(source?: FolderSource) {
  const expected = source && {
    id: source.id,
    name: source.name,
    path: source.path,
    access: source.access,
    showInTree: source.showInTree,
  };
  return {
    expected,
    name: expected?.name ?? '',
    path: expected?.path ?? '',
    access: expected?.access ?? 'read-only',
    showInTree: expected?.showInTree ?? true,
  };
}
type Draft = ReturnType<typeof draftFor>;
type Removal = {
  source: FolderSource;
  opener?: HTMLElement;
  viewport?: HTMLElement;
};

export function SpaceFolders(props: SectionProps) {
  const { manager } = props;
  const { t } = useHostTranslation();
  const target = manager.target.section === 'folder-sources' ? manager.target : undefined;
  const rows = manager.sources ?? [];
  const initialId = target?.sourceId ?? manager.layout.selectedFolderId;
  const initial = rows.find((row) => row.id === initialId);
  const editor = useSpaceManagementEditor(
    props,
    initial?.id ?? (target?.sourceId ? undefined : rows[0]?.id),
    target?.sourceId && !initial ? t('folderSources.missing') : '',
  );
  const [draft, setDraft] = useState<Draft | undefined>(() =>
    !editor.visit.entered && target?.intent === 'add' ? draftFor() : undefined,
  );
  const [removal, setRemoval] = useState<Removal | undefined>(() =>
    !editor.visit.entered && target?.intent === 'remove' && initial
      ? { source: initial }
      : undefined,
  );
  const focusAfterRemoval = useRef<{ id?: string }>(undefined);
  const [invalid, setInvalid] = useState<{ field: string; message: string }>();
  const errorId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const accessName = (access: FolderSourceAccess) =>
    t(access === 'read-only' ? 'folderSources.readOnlyLabel' : 'folderSources.readWriteLabel');
  const stateName = (row: FolderSourceSnapshot) => t(`folderSources.${row.state}`);
  const matches = (row: FolderSourceSnapshot, query: string) =>
    [row.name, row.path, stateName(row), accessName(row.access)].some((text) =>
      text.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    );
  const current = rows.find((row) => row.id === editor.selected && matches(row, editor.query));
  const form = draft ?? draftFor(current);
  const creating = !!draft && !draft.expected;
  const base = draftFor(form.expected);
  const dirty =
    !!draft &&
    (form.name !== base.name ||
      form.path !== base.path ||
      form.access !== base.access ||
      form.showInTree !== base.showInTree);
  const pathError = creating && inputValidationMessage(form.path, folderSourcePathValidation());
  const nameError = inputValidationMessage(form.name, folderSourceNameValidation(creating));
  const input = { name: form.name.trim(), access: form.access, showInTree: form.showInTree };
  const select = (id?: string) => {
    setDraft(undefined);
    setInvalid(undefined);
    editor.select(id);
  };
  const discard = () => {
    setDraft(undefined);
    setInvalid(undefined);
    editor.setError('');
  };
  const update = (patch: Partial<Omit<Draft, 'expected'>>) => {
    setDraft({ ...form, ...patch });
    setInvalid(undefined);
    editor.setError('');
  };
  const showInvalid = (field: string, message: string) => {
    setInvalid({ field, message });
    formRef.current?.querySelector<HTMLInputElement>('[data-field="' + field + '"] input')?.focus();
  };
  const save = async () => {
    if (!draft) return false;
    if (pathError || nameError) {
      showInvalid(pathError ? 'sourcePath' : 'sourceName', pathError || nameError!);
      return false;
    }
    const result = await editor.mutate(
      draft.expected
        ? { command: 'folder-edit', expected: draft.expected, input }
        : { command: 'folder-add', input: { ...input, path: form.path.trim() } },
    );
    if (!result?.ok) {
      if (result?.field && result.error) {
        editor.setError('');
        showInvalid(result.field, result.error);
      }
      return false;
    }
    if (creating) editor.setQuery('');
    select(result.editedId ?? draft.expected?.id);
    return true;
  };
  const guard = useManagementDraftGuard({
    dirty,
    valid: !pathError && !nameError,
    busy: editor.busy,
    save,
    discard,
    error: editor.error || invalid?.message,
  });
  const labels = {
    name: t('folderSources.editName'),
    path: t('folderSources.path'),
    state: t('folderSources.connection'),
    access: t('folderSources.access'),
  };
  const addLabel = t('folderSources.add');
  const editLabel = t('folderSources.edit');
  const removeLabel = t('folderSources.remove');
  const rightTitle = creating ? addLabel : form.expected?.name;
  const editableSource = form.expected;
  const requestRemoval = (row: FolderSource) => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const viewport = opener
      ?.closest('.space-management')
      ?.querySelector<HTMLElement>('.management-grid-viewport') ?? undefined;
    guard.leave({
      proceed: (saved) => {
        focusAfterRemoval.current = undefined;
        const source = saved && draft?.expected?.id === row.id ? { ...row, ...input } : row;
        setRemoval({ source, opener, viewport });
      },
    });
  };
  const removalDialog = removal && (
    <SettingsDialog
      title={removeLabel}
      description={t('folderSources.removeConfirm', { name: removal.source.name })}
      applyAppearance="destructive"
      applyLabel={removeLabel}
      focusCancel
      resolveReturnFocus={removal.opener && (() => {
        const focus = focusAfterRemoval.current;
        if (!focus && removal.opener?.isConnected) return removal.opener;
        const { viewport } = removal;
        const next = focus?.id
          ? viewport?.querySelector<HTMLElement>(
              '[data-management-row="' + CSS.escape(focus.id) + '"]',
            )
          : undefined;
        return next ?? viewport ?? null;
      })}
      onClose={() => setRemoval(undefined)}
      onApply={async () => {
        const expected = removal.source;
        const result = await editor.mutate({ command: 'folder-remove', expected });
        if (!result?.ok) throw Error(result?.error || t('common.saveFailed'));
        const visible = rows.filter((row) => matches(row, editor.query));
        const index = visible.findIndex((row) => row.id === expected.id);
        const next =
          current && current.id !== expected.id
            ? current.id
            : (visible[index + 1] ?? visible[index - 1])?.id;
        focusAfterRemoval.current = { id: next };
        select(next);
      }}
    >
      <p>{removal.source.path}</p>
    </SettingsDialog>
  );
  return (
    <SpaceManagementList
      editor={editor}
      guard={guard}
      rows={rows}
      matches={matches}
      current={current}
      creating={creating}
      focusEditor
      onSelect={select}
      add={{
        label: addLabel,
        run() {
          discard();
          setDraft(draftFor());
        },
      }}
      rowActions={(row) =>
        row.id === standardSpaceRoot
          ? []
          : [{ label: removeLabel, icon: 'close', danger: true, separator: true, run: () => requestRemoval(row) }]
      }
      searchLabel={t('folderSources.search')}
      empty={t(rows.length ? 'folderSources.noMatches' : 'folderSources.empty')}
      labels={labels}
      columns={(Object.keys(labels) as FolderColumn[]).map((id) => ({
        id,
        label: labels[id],
        rowHeader: id === 'name',
        minWidth: folderColumns[id],
        width: id === 'path' ? 260 : 125,
        grow: id === 'path' ? 2 : undefined,
      }))}
      columnLayout={manager.layout.folders}
      saveColumns={(folders) => editor.saveLayout({ folders })}
      renderCell={(row, column) =>
        column === 'state'
          ? stateName(row)
          : column === 'access'
            ? accessName(row.access)
            : row.path
      }
      rightTitle={rightTitle}
      modal={removalDialog}
    >
      <SpaceManagementForm
        title={rightTitle ?? ''}
        label={creating ? addLabel : editLabel}
        formRef={formRef}
        busy={editor.busy}
        canSave={dirty || creating}
        canCancel={!!draft}
        onSave={save}
        onCancel={discard}
        remove={
          editableSource && editableSource.id !== standardSpaceRoot
            ? { label: removeLabel, disabled: dirty, run: () => requestRemoval(editableSource) }
            : undefined
        }
      >
        <SettingsField title={labels.path}>
          <div data-field="sourcePath">
            {creating ? (
              <DirectorySettingInput
                label={labels.path}
                value={form.path}
                editable
                invalid={invalid?.field === 'sourcePath'}
                describedBy={invalid?.field === 'sourcePath' ? errorId : undefined}
                onChange={(path) => update({ path })}
              />
            ) : (
              <SettingsInput
                aria-label={labels.path}
                name="path"
                title={form.path}
                readOnly
                value={form.path}
              />
            )}
          </div>
        </SettingsField>
        <SettingsField title={creating ? t('folderSources.name') : labels.name}>
          <div data-field="sourceName">
            <SettingsInput
              aria-label={creating ? t('folderSources.name') : labels.name}
              commitOn="input"
              value={form.name}
              aria-invalid={invalid?.field === 'sourceName' || undefined}
              aria-describedby={invalid?.field === 'sourceName' ? errorId : undefined}
              onChange={(event) => update({ name: event.currentTarget.value })}
            />
          </div>
        </SettingsField>
        <SettingsField title={labels.access} description={t('folderSources.accessHint')}>
          <select
            aria-label={labels.access}
            value={form.access}
            onChange={(event) =>
              update({ access: event.currentTarget.value as FolderSourceAccess })
            }
          >
            <option value="read-only">{accessName('read-only')}</option>
            <option value="read-write">{accessName('read-write')}</option>
          </select>
        </SettingsField>
        <SettingsChoice
          label={t('folderSources.showInTree')}
          checked={form.showInTree}
          onChange={(showInTree) => update({ showInTree })}
        />
        {invalid && (
          <p role="alert" id={errorId}>
            {invalid.message}
          </p>
        )}
      </SpaceManagementForm>
    </SpaceManagementList>
  );
}
