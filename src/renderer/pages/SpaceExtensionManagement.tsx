import { Fragment, useMemo, useState } from 'react';
import { SplitScrollContainer } from '../ui/split-scroll/SplitScrollContainer';
import { DataGrid } from '../ui/data-grid/DataGrid';
import {
  associationEnabled,
  associationSuffixes,
  disabledAssociationSuffixes,
  type SpaceAssociationKind,
  type SpaceExtensionRow,
} from '../../shared/core-plugins/space-extensions';
import {
  associationColumns,
  extensionColumns,
  type AssociationColumn,
  type SpaceExtensionColumn,
} from '../../shared/space-management';
import { useHostTranslation } from '../HostTranslation';
import { PagePaneHeading } from '../page-panes/PagePaneLayout';
import { LayoutVisibilityCheck } from '../settings-ui/LayoutVisibilityCheck';
import { Toggle } from '../settings-ui/Toggle';
import {
  SpaceManagementList,
  useSpaceGridLayout,
  useSpaceManagementEditor,
  useSpaceManagementLayoutValue,
  useSpaceManagementPaneWidth,
  type SectionProps,
} from './SpaceManagementList';

const initialAssociationWidths: Record<AssociationColumn, number> = {
  suffix: 94,
  use: 80,
  first: 104,
  others: 106,
};

const kindLabels = {
  panel: 'spaceExtensions.panelKind',
  file: 'space.type.file',
  folder: 'space.folder',
  thumbnail: 'spaceExtensions.thumbnailKind',
} as const;

type Row = SpaceExtensionRow & { name: string; description: string; kind: string };

function matches(row: Row, query: string) {
  const text = query.toLocaleLowerCase();
  return [row.name, row.description, row.kind].some((value) =>
    value.toLocaleLowerCase().includes(text),
  );
}

export function SpaceExtensionManagement(props: SectionProps) {
  const { manager } = props;
  const { t } = useHostTranslation();
  const rows = (manager.extensions ?? []).map((module) => ({
    ...module,
    name: t(module.nameKey),
    description: t(module.descriptionKey),
    kind: module.kinds.map((kind) => t(kindLabels[kind])).join(' / '),
  }));
  const initialId =
    rows.find(({ id }) => id === manager.layout.selectedExtensionId)?.id ?? rows[0]?.id;
  const editor = useSpaceManagementEditor(
    props,
    initialId,
    '',
    rows.map(({ id }) => id),
  );
  const current = rows.find((row) => row.id === editor.selected && matches(row, editor.query));
  const [outlet, setOutlet] = useState<HTMLDivElement | null>(null);
  const [scrollOwner, setScrollOwner] = useState<HTMLDivElement | null>(null);
  const viewport = useMemo(() => ({ current: scrollOwner }), [scrollOwner]);
  const [split = { pinned: true }, saveSplit] = useSpaceManagementLayoutValue(
    editor,
    'associationSplit',
  );
  const [inColumn = false, setInColumn] = useSpaceManagementLayoutValue(
    editor,
    'associationsInColumn',
  );
  const columnWidth = useSpaceManagementPaneWidth(editor, 'associationsColumnWidth', 410);
  const [minimized = false, setMinimized] = useSpaceManagementLayoutValue(
    editor,
    'associationsMinimized',
  );
  const associationLayout = useSpaceGridLayout<AssociationColumn>(
    manager.layout.associations,
    (associations) => editor.saveLayout({ associations }),
  );
  const [preferredKind, setPreferredKind] = useState<SpaceAssociationKind>('file');
  const kinds = (['file', 'thumbnail'] as const).filter((kind) =>
    current && associationSuffixes(current, kind).length > 0);
  const kind = kinds.find((item) => item === preferredKind) ?? kinds[0] ?? 'file';
  const suffixes = current ? associationSuffixes(current, kind) : [];
  const associationLabels = {
    suffix: t('spaceExtensions.suffix'),
    use: t('spaceExtensions.use'),
    first: t('spaceExtensions.first'),
    others: t('spaceExtensions.others'),
  };
  const labels = {
    kind: t('spaceExtensions.kind'),
    name: t('corePlugins.name'),
    description: t('spaceExtensions.description'),
    enabled: t('corePlugins.active'),
  };

  const details = current && (
    <>
      <PagePaneHeading title={current.name} />
      <div className="space-extension-details">
        <p>{current.description}</p>
        {current.unavailableReason && <p role="status">{t(current.unavailableReason)}</p>}
        {!current.enabled && <p>{t('spaceExtensions.moduleOff')}</p>}
        {current.settings && (
          <fieldset>
            <legend>{t(current.settings.labelKey)}</legend>
            {current.settings.fields.map((field) => {
              const checked = current.settingValues?.[field.id] ?? field.defaultValue;
              return (
                <label key={field.id} className="space-work-view-option">
                  <input
                    type="checkbox"
                    checked={checked}
                    aria-disabled={editor.busy || undefined}
                    onChange={(event) => {
                      if (!editor.busy)
                        void editor.mutate({
                          command: 'extension-setting',
                          moduleId: current.id,
                          settingId: field.id,
                          enabled: event.currentTarget.checked,
                          expectedEnabled: checked,
                        });
                    }}
                  />
                  {t(field.labelKey)}
                </label>
              );
            })}
          </fieldset>
        )}
      </div>
    </>
  );
  const associations = current && suffixes.length > 0 && (
    <div className="management-list-grid space-extension-associations">
      {kinds.length > 1 && (
        <label>
          {t('spaceExtensions.kind')}{' '}
          <select value={kind} onChange={(event) => setPreferredKind(event.target.value as SpaceAssociationKind)}>
            {kinds.map((item) => <option key={item} value={item}>{t(kindLabels[item])}</option>)}
          </select>
        </label>
      )}
      <DataGrid<AssociationColumn>
        {...associationLayout}
        label={t('spaceExtensions.associations')}
        viewport={viewport}
        columns={(Object.keys(associationColumns) as AssociationColumn[]).map((id) => ({
          id,
          label: associationLabels[id],
          width: initialAssociationWidths[id],
          minWidth: associationColumns[id],
          rowHeader: id === 'suffix',
          hideable: id === 'use' ? false : undefined,
          grow: id === 'others' ? 1 : undefined,
        }))}
        stacked="overflow"
        className="management-catalog-grid"
        rowKeys={suffixes}
        rowProps={() => ({})}
        cellProps={(_, id) => ({
          className: 'management-catalog-cell',
          'data-label': associationLabels[id],
        })}
        renderCell={(index, id) => {
          const suffix = suffixes[index];
          if (id === 'suffix') return '.' + suffix;
          if (id === 'use') {
            const checked = !disabledAssociationSuffixes(current, kind).includes(suffix);
            return (
              <LayoutVisibilityCheck
                aria-label={`${current.name} (.${suffix})`}
                checked={checked}
                aria-disabled={editor.busy || undefined}
                onChange={(event) => {
                  if (editor.busy) return;
                  void editor.mutate({
                    command: 'extension-suffix',
                    kind,
                    moduleId: current.id,
                    suffix,
                    enabled: event.currentTarget.checked,
                    expectedEnabled: checked,
                  });
                }}
              />
            );
          }
          const [first, ...others] = rows.filter((row) => associationEnabled(row, kind, suffix));
          if (id === 'first') return first?.name ?? t('spaceExtensions.noCandidate');
          if (!others.length) return '—';
          return others.map((row, index) => (
            <Fragment key={row.id}>
              {index > 0 && ' / '}
              {row.id === current.id ? <strong>{row.name}</strong> : row.name}
            </Fragment>
          ));
        }}
      />
    </div>
  );
  const associationTitle = t('spaceExtensions.associations');

  return (
    <SpaceManagementList<Row, SpaceExtensionColumn>
      editor={editor}
      rows={rows}
      matches={matches}
      current={current}
      onSelect={(id) => void editor.select(id)}
      searchLabel={t('spaceExtensions.search')}
      empty={t('spaceExtensions.noMatches')}
      labels={labels}
      columns={[
        {
          id: 'name',
          label: labels.name,
          rowHeader: true,
          width: 180,
          minWidth: extensionColumns.name,
        },
        { id: 'kind', label: labels.kind, width: 140, minWidth: extensionColumns.kind },
        {
          id: 'description',
          label: labels.description,
          width: 300,
          minWidth: extensionColumns.description,
          grow: 1,
        },
        {
          id: 'enabled',
          label: labels.enabled,
          width: 76,
          minWidth: extensionColumns.enabled,
          hideable: false,
        },
      ]}
      columnLayout={manager.layout.extensions}
      saveColumns={(extensions) => editor.saveLayout({ extensions })}
      renderCell={(row, column) =>
        column === 'description' || column === 'kind' ? (
          row[column]
        ) : (
          <Toggle
            label={row.name}
            checked={row.enabled}
            pending={editor.busy}
            onChange={(enabled) =>
              void editor.mutate({
                command: 'extension-toggle',
                moduleId: row.id,
                enabled,
                expectedEnabled: row.enabled,
              })
            }
          />
        )
      }
      rightTitle={current?.name}
      initialRightWidth={410}
      additionalRight={
        inColumn && associations
          ? [
              {
                id: 'extension-associations',
                open: true,
                title: associationTitle,
                showHeader: false,
                closable: false,
                minWidth: 210,
                widthLabel: t('spaceExtensions.associationsWidth'),
                ...columnWidth,
                bodyRef: setOutlet,
                children: null,
              },
            ]
          : undefined
      }
    >
      {current && associations ? (
        <SplitScrollContainer
          mode={split.pinned ? 'split' : 'unified'}
          ratio={split.ratio ?? 0.5}
          onModeChange={(mode) => void saveSplit({ ...split, pinned: mode === 'split' })}
          onRatioChange={(ratio) => void saveSplit({ ...split, ratio })}
          modeLabels={{ split: t('management.split'), unified: t('management.merge') }}
          resizeLabel={t('spaceExtensions.associationsRatio')}
          resizeHint={t('spaceGeneration.resizeHint')}
          secondColumn={{
            open: inColumn,
            outlet,
            splitLabel: t('management.splitLeft'),
            joinLabel: t('management.joinColumns'),
            onToggle: () => void setInColumn(!inColumn),
          }}
          paneClassName="space-extension-detail-pane"
          secondCollapse={{ minimized, onChange: setMinimized }}
          showFirstToolbar={false}
          first={{ label: current.name, children: details }}
          second={{
            label: associationTitle,
            children: associations,
            onScrollViewport: setScrollOwner,
          }}
        />
      ) : (
        details
      )}
    </SpaceManagementList>
  );
}
