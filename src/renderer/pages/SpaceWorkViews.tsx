import { useRef, useState } from 'react';
import {
  allSpaceWorkView,
  defaultSpaceWorkViewOptions,
  isBuiltInSpaceWorkView,
  normalizeSpaceWorkViewExtensions,
  spaceBuiltInWorkViews,
  spaceWorkViewName,
  spaceWorkViewGroups,
  type SpaceWorkViewDefinition,
} from '../../shared/space';
import type { WorkViewReset } from '../../shared/space-work-view-values';
import { SpaceWorkViewFolderPicker } from './SpaceWorkViewFolderPicker';
import { ActionButton } from '../ui/controls/ActionButton';
import { SpaceWorkViewValuesPanel } from './SpaceWorkViewValuesPanel';
import { workViewColumns, type WorkViewColumn } from '../../shared/space-management';
import { useHostTranslation } from '../HostTranslation';
import { SettingsInput, SettingsTextarea } from '../settings-ui/SettingsInput';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { SettingsField } from '../settings-ui/SettingsSections';
import { Toggle } from '../settings-ui/Toggle';
import { useManagementDraftGuard } from '../ui/management-list/useManagementDraftGuard';
import { SpaceManagementForm } from './SpaceManagementForm';
import {
  SpaceManagementList,
  useSpaceManagementEditor,
  useSpaceManagementLayoutValue,
  useSpaceManagementPaneWidth,
  type SectionProps,
} from './SpaceManagementList';

const draftFor = (expected?: SpaceWorkViewDefinition) => ({
  expected,
  displayFolder: expected?.displayFolder?.key ? expected.displayFolder : undefined,
  rootIds: expected?.displayRootIds ?? (expected?.displayFolder?.key === '' ? [expected.displayFolder.rootId] : []),
  allExtensions: expected?.allExtensions ?? false,
  rememberWindowBounds: expected?.rememberWindowBounds ?? false,
  name: expected?.name ?? '',
  extensions: expected?.extensions.map((ext) => '.' + ext).join(', ') ?? '',
  save: expected?.save ?? defaultSpaceWorkViewOptions,
  resets: [] as WorkViewReset[],
});
type Draft = ReturnType<typeof draftFor> & { copyFrom?: SpaceWorkViewDefinition };

function inputForDraft(form: Draft, extensions: string[]) {
  const name = form.name.trim();
  return {
    ...(name && { name }),
    extensions,
    save: form.save,
    ...(form.displayFolder && { displayFolder: form.displayFolder }),
    ...(form.rootIds.length > 0 && { displayRootIds: [...form.rootIds].sort() }),
    ...(form.allExtensions && { allExtensions: true }),
    ...(form.rememberWindowBounds && { rememberWindowBounds: true }),
  };
}

export function SpaceWorkViews(
  props: SectionProps & { definitions: SpaceWorkViewDefinition[]; activeId: string },
) {
  const { manager, definitions, activeId } = props;
  const { t } = useHostTranslation();
  const viewId = manager.target.section === 'work-views' ? manager.target.viewId : undefined;
  const hasView = (id: string | undefined) => definitions.some((row) => row.id === id);
  const initialId = viewId
    ? hasView(viewId)
      ? viewId
      : undefined
    : hasView(manager.layout.selectedId)
      ? manager.layout.selectedId
      : activeId;
  const editor = useSpaceManagementEditor(
    props,
    initialId,
    viewId && !hasView(viewId) ? t('space.management.missing') : '',
    definitions.map(({ id }) => id),
  );
  const { query, selected, mutate, busy, setError, setQuery, error } = editor;
  const [draft, setDraft] = useState<Draft>();
  const [picking, setPicking] = useState(false);
  const [valuesOutlet, setValuesOutlet] = useState<HTMLDivElement | null>(null);
  const [valuesInColumn = false, setValuesInColumn] = useSpaceManagementLayoutValue(
    editor,
    'valuesInColumn',
  );
  const [valueSplit = { pinned: true }, saveValueSplit] = useSpaceManagementLayoutValue(
    editor,
    'valueSplit',
  );
  const valuesPane = useSpaceManagementPaneWidth(editor, 'valuesColumnWidth', 390);
  const [valuesMinimized = false, setValuesMinimized] = useSpaceManagementLayoutValue(
    editor,
    'valuesMinimized',
  );
  const [removal, setRemoval] = useState<{
    definition: SpaceWorkViewDefinition;
    opener: HTMLElement | null;
    viewport?: HTMLElement | null;
  }>();
  const focusAfterRemoval = useRef<{ id?: string }>(undefined);
  const rows = definitions.map((definition) => ({
    id: definition.id,
    name: spaceWorkViewName(definition, t),
    definition,
    extensions:
      definition.id === allSpaceWorkView || definition.allExtensions
        ? t('space.workViews.allExtensions')
        : definition.extensions.map((ext) => '.' + ext).join(', ') ||
          t('space.workViews.noExtensions'),
  }));
  const matches = (row: (typeof rows)[number], value: string) =>
    [row.name, row.extensions].some((text) =>
      text.toLocaleLowerCase().includes(value.toLocaleLowerCase()),
    );
  const visible = rows.filter((row) => matches(row, query));
  const current = visible.find((row) => row.id === selected);
  const creating = !!draft && !draft.expected;
  const form = draft ?? draftFor(current?.definition);
  const base = draftFor(form.expected);
  const sources = manager.sources ?? [];
  const choices = sources.filter((root) => root.showInTree || form.rootIds.includes(root.id)).map((root) => {
    const status = !root.showInTree ? t('space.workViews.hidden') :
      root.state !== 'ready' ? t(`folderSources.${root.state}`) : '';
    return { id: root.id, name: root.name, description: [root.path, status].filter(Boolean).join(' · '),
      available: root.showInTree && root.state === 'ready' };
  });
  for (const id of form.rootIds) {
    if (!sources.some((root) => root.id === id))
      choices.push({ id, name: id, description: t('space.workViews.unregisteredRoot'), available: false });
  }
  const folderSummary = form.displayFolder
    ? [sources.find((root) => root.id === form.displayFolder?.rootId)?.name ?? form.displayFolder.rootId, form.displayFolder.key].join(' / ')
    : choices.filter((root) => form.rootIds.includes(root.id)).map((root) => root.name).join('、');
  const dirty =
    !!draft &&
    (form.resets.length > 0 ||
      form.name !== base.name ||
      form.displayFolder?.rootId !== base.displayFolder?.rootId || form.displayFolder?.key !== base.displayFolder?.key ||
      form.rootIds.length !== base.rootIds.length || form.rootIds.some((id) => !base.rootIds.includes(id)) ||
      form.allExtensions !== base.allExtensions ||
      form.rememberWindowBounds !== base.rememberWindowBounds ||
      form.extensions !== base.extensions ||
      spaceWorkViewGroups.some((group) => form.save[group] !== base.save[group]));
  const builtIn = spaceBuiltInWorkViews.find((id) => id === form.expected?.id);
  const parsed = normalizeSpaceWorkViewExtensions(
    form.extensions
      .split(/[,、\n]/)
      .map((part) => part.trim())
      .filter(Boolean),
  );
  const valid = !!parsed && !!(form.name.trim() || builtIn);
  const select = (id?: string) => {
    setDraft(undefined);
    return editor.select(id);
  };
  const save = async () => {
    if (!valid || !parsed || !draft) return false;
    const input = inputForDraft(form, parsed);
    const result = await mutate(
      draft.copyFrom
        ? { command: 'work-view-duplicate', input, expected: draft.copyFrom }
        : {
            command: 'work-view-edit',
            input,
            expected: draft.expected,
            resets: draft.resets.length ? draft.resets : undefined,
          },
    );
    if (!result?.ok) return false;
    if (result.editedId) {
      if (creating) setQuery('');
      void select(result.editedId);
    } else setDraft(undefined);
    return true;
  };
  const discard = () => {
    setDraft(undefined);
    setError('');
  };
  const guard = useManagementDraftGuard({ dirty, valid, busy, save, discard, error });
  const labels = {
    name: t('space.workViews.name'),
    extensions: t('space.workViews.extensions'),
    visible: t('space.workViews.toolbar'),
  };
  const toggle = async (definition: SpaceWorkViewDefinition, value: boolean) => {
    const result = await mutate({
      command: 'work-view-visibility',
      viewId: definition.id,
      visible: value,
      expectedVisible: definition.visible,
    });
    if (result?.ok)
      setDraft((d) =>
        d?.expected?.id === definition.id && d.expected.visible === definition.visible
          ? { ...d, expected: { ...d.expected, visible: value } }
          : d,
      );
  };

  // A pending menu action follows the same row after the user saves its draft.
  const afterDraftDecision = (definition: SpaceWorkViewDefinition, saved: boolean) => {
    if (!saved || draft?.expected?.id !== definition.id || !parsed) return definition;
    return { id: definition.id, visible: definition.visible, ...inputForDraft(form, parsed) };
  };
  const requestRemoval = (definition: SpaceWorkViewDefinition) => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const viewport = opener
      ?.closest('.space-management')
      ?.querySelector<HTMLElement>('.management-grid-viewport');
    guard.leave({
      proceed: (saved) => {
        focusAfterRemoval.current = undefined;
        setRemoval({ definition: afterDraftDecision(definition, saved), opener, viewport });
      },
    });
  };
  const removalDialog = removal && (
    <SettingsDialog
      title={t('space.workViews.delete')}
      description={t('space.workViews.deleteConfirm', {
        name: spaceWorkViewName(removal.definition, t),
      })}
      applyAppearance="destructive"
      applyLabel={t('common.delete')}
      focusCancel
      resolveReturnFocus={() => {
        const focus = focusAfterRemoval.current;
        if (!focus) return removal.opener;
        const { viewport } = removal;
        return focus.id
          ? (viewport?.querySelector<HTMLElement>(
              '[data-management-row="' + CSS.escape(focus.id) + '"]',
            ) ??
              viewport ??
              null)
          : (viewport ?? null);
      }}
      onClose={() => setRemoval(undefined)}
      onApply={async () => {
        const expected = removal.definition;
        const result = await mutate({ command: 'work-view-delete', expected });
        if (!result?.ok) throw Error(result?.error || t('common.saveFailed'));
        const index = visible.findIndex((row) => row.id === expected.id);
        const next =
          selected && selected !== expected.id
            ? selected
            : (visible[index + 1] ?? visible[index - 1])?.id;
        focusAfterRemoval.current = { id: next };
        await select(next);
      }}
    >
      {null}
    </SettingsDialog>
  );

  const rightTitle = creating ? t('space.workViews.add') : current?.name;
  const withValues = (fields: React.ReactNode) => (
    <SpaceWorkViewValuesPanel
      key={current?.id}
      values={manager.values?.id === current?.id ? manager.values : undefined}
      title={rightTitle ?? ''}
      layout={manager.layout}
      saveLayout={editor.saveLayout}
      split={valueSplit}
      minimized={valuesMinimized}
      onMinimizedChange={setValuesMinimized}
      onSplitChange={(patch) => void saveValueSplit({ ...valueSplit, ...patch })}
      column={{
        open: valuesInColumn,
        outlet: valuesOutlet,
        splitLabel: t('management.splitLeft'),
        joinLabel: t('management.joinColumns'),
        onToggle: () => void setValuesInColumn(!valuesInColumn),
      }}
      options={form.save}
      resets={form.resets}
      onReset={(resets) => setDraft({ ...form, resets: [...form.resets, ...resets] })}
      readOnly={current?.id === allSpaceWorkView}
      busy={busy || guard.pending || !!removal}
    >
      {fields}
    </SpaceWorkViewValuesPanel>
  );
  return (
    <SpaceManagementList
      editor={editor}
      guard={guard}
      rows={rows}
      matches={matches}
      current={current}
      creating={creating}
      onSelect={select}
      add={{
        label: t('space.workViews.add'),
        run() {
          setDraft(draftFor());
          setError('');
        },
      }}
      rowActions={(row, openEditor) => [
        ...(row.id === allSpaceWorkView
          ? []
          : [
              {
                label: t('space.workViews.duplicate'),
                icon: 'copy' as const,
                run: () =>
                  openEditor((saved) => {
                    const source = afterDraftDecision(row.definition, saved);
                    setDraft({
                      ...draftFor(source),
                      expected: undefined,
                      copyFrom: source,
                      name: t('space.workViews.copyName', { name: spaceWorkViewName(source, t) }),
                    });
                    setError('');
                  }),
              },
            ]),
        ...(isBuiltInSpaceWorkView(row.id)
          ? []
          : [
              {
                label: t('common.delete'),
                icon: 'trash' as const,
                danger: true,
                separator: true,
                run: () => requestRemoval(row.definition),
              },
            ]),
      ]}
      searchLabel={t('space.management.search')}
      empty={t('space.management.empty')}
      labels={labels}
      columnLayout={manager.layout.workViews}
      saveColumns={(workViews) => editor.saveLayout({ workViews })}
      columns={(Object.keys(labels) as WorkViewColumn[]).map((id) => ({
        id,
        label: labels[id],
        rowHeader: id === 'name',
        width: id === 'extensions' ? 210 : 130,
        minWidth: workViewColumns[id],
        grow: id === 'extensions' ? 2 : undefined,
      }))}
      renderCell={(row, column) => {
        if (column === 'extensions') return row.extensions;
        return row.id === allSpaceWorkView ? (
          t('space.workViews.visible')
        ) : (
          <Toggle
            checked={row.definition.visible}
            disabled={busy}
            onChange={(value) => void toggle(row.definition, value)}
            label={t(row.definition.visible ? 'space.workViews.hide' : 'space.workViews.show', {
              name: row.name,
            })}
          />
        );
      }}
      rightTitle={rightTitle}
      additionalRight={
        valuesInColumn && !creating && current
          ? [
              {
                id: 'work-view-values',
                open: true,
                showHeader: false,
                closable: false,
                title: t('space.workViews.values.title'),
                minWidth: 230,
                widthLabel: t('space.workViews.values.columnPaneWidth'),
                ...valuesPane,
                bodyRef: setValuesOutlet,
                children: null,
              },
            ]
          : undefined
      }
      modal={picking ? <SpaceWorkViewFolderPicker choices={choices} initial={form.rootIds}
        replacingSubfolder={!!form.displayFolder} close={() => setPicking(false)}
        choose={(rootIds) => setDraft({ ...form, displayFolder: undefined, rootIds })} /> : removalDialog}
    >
      <SpaceManagementForm
        title={rightTitle ?? ''}
        label={t(creating ? 'space.workViews.add' : 'space.workViews.edit')}
        busy={busy}
        canSave={dirty && valid}
        canCancel={!!draft}
        renderBody={creating ? undefined : withValues}
        onSave={save}
        onCancel={discard}
        remove={
          current && !creating && !isBuiltInSpaceWorkView(current.id)
            ? {
                label: t('common.delete'),
                disabled: false,
                run: () => requestRemoval(current.definition),
              }
            : undefined
        }
      >
        {!creating && current?.id === allSpaceWorkView ? (
          <p className="space-management-fixed">{t('space.management.fixed')}</p>
        ) : <>
          <SettingsField title={labels.name}>
            <SettingsInput
              aria-label={labels.name}
              commitOn="input"
              value={form.name}
              placeholder={builtIn ? t(`space.mode.${builtIn}`) : undefined}
              onChange={(event) => setDraft({ ...form, name: event.currentTarget.value })}
            />
          </SettingsField>
          <SettingsField title={t('space.workViews.displayFolder')}>
            <span>{folderSummary || t('space.workViews.noDisplayFolder')}</span>
            <ActionButton onClick={() => setPicking(true)}>{t('space.workViews.chooseFolder')}</ActionButton>
          </SettingsField>
          <SettingsField title={labels.extensions} description={t('space.workViews.extensionHelp')}>
            <label className="space-work-view-option"><input type="checkbox" checked={form.allExtensions}
              onChange={(event) => setDraft({ ...form, allExtensions: event.currentTarget.checked })} />
              {t('space.workViews.allExtensions')}
            </label>
            <SettingsTextarea disabled={form.allExtensions}
              aria-label={labels.extensions}
              commitOn="input"
              rows={3}
              value={form.extensions}
              aria-invalid={!parsed || undefined}
              onChange={(event) => setDraft({ ...form, extensions: event.currentTarget.value })}
            />
            {!parsed && <p role="alert">{t('space.workViews.invalidExtensions')}</p>}
          </SettingsField>
          {spaceWorkViewGroups.map((group) => (
            <label className="space-work-view-option" key={group}>
              <input
                type="checkbox"
                checked={form.save[group]}
                onChange={(event) =>
                  setDraft({
                    ...form,
                    save: { ...form.save, [group]: event.currentTarget.checked },
                  })
                }
              />
              {t(`space.workViews.save.${group}`)}
            </label>
          ))}
        </>}
        <label className="space-work-view-option">
          <input type="checkbox" checked={form.rememberWindowBounds}
            onChange={(event) => setDraft({ ...form, rememberWindowBounds: event.currentTarget.checked })} />
          {t('space.workViews.rememberWindowBounds')}
        </label>
      </SpaceManagementForm>
    </SpaceManagementList>
  );
}
