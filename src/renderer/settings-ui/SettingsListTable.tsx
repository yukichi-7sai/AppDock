import { useHostTranslation } from '../HostTranslation';
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
  type ReactNode,
} from 'react';
import { SettingsTableOrder, type SettingsTableOrderDraft } from './SettingsTableOrder';
import { VirtualTableBody } from './VirtualTableBody';
import { SettingsListFilters } from './SettingsListFilters';
import { CommandListSummary, CommandListToolbar, useCommandListScroll } from './CommandListScroll';
import type { SettingDefinition, SettingOption } from '../../shared/contracts';
import { objectFieldValue } from '../../shared/object-list';
import './settings-list.css';
import { SettingImagePreview } from './SettingImageInput';
import { AdaptiveToolbar, AdaptiveToolbarLabel } from '../ui/page/AdaptiveToolbar';
import { Icon, type IconName } from '../Icon';
import { SettingsTable, SettingsTableFrame } from './SettingsTable';
import { SettingsListCount } from './SettingsListCount';
import { buttonGroupProps } from '../ui/item-navigation/ButtonGroupNavigation';

const EMPTY_OPTIONS: Record<string, SettingOption[]> = {};
const EMPTY_LIST_FRAME: {
  description?: ReactNode;
  headingActions?: ReactNode;
  addAction?: { title: string; icon?: IconName };
  orderTitle?: string;
} = {};

export function settingsListText(
  definition: SettingDefinition,
  entry: Record<string, unknown>,
  key: string,
  options: Record<string, SettingOption[]> = {},
) {
  const field = definition.fields!.find((field) => field.key === key)!;
  const value = objectFieldValue(entry, field);
  return (
    (options[key] ?? field.options)?.find((option) => option.value === value)?.label ??
    (Array.isArray(value) ? value.join('、') : String(value ?? ''))
  );
}

export function ListIcon({
  kind,
}: {
  kind: 'edit' | 'pencil' | 'delete' | 'clear' | 'order' | 'open' | 'copy';
}) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {kind === 'edit' ? (
        <>
          <path d="M19.65 9.66 21.90 10.61 21.90 13.39 19.65 14.34 19.06 15.76 19.99 18.02 18.02 19.99 15.76 19.06 14.34 19.65 13.39 21.90 10.61 21.90 9.66 19.65 8.24 19.06 5.98 19.99 4.01 18.02 4.94 15.76 4.35 14.34 2.10 13.39 2.10 10.61 4.35 9.66 4.94 8.24 4.01 5.98 5.98 4.01 8.24 4.94 9.66 4.35 10.61 2.10 13.39 2.10 14.34 4.35 15.76 4.94 18.02 4.01 19.99 5.98 19.06 8.24Z" />
          <circle cx="12" cy="12" r="3" />
        </>
      ) : kind === 'pencil' ? (
        <path d="m16 3 5 5L9 20l-6 1 1-6L16 3Zm-2 2 5 5M4 15l5 5" />
      ) : kind === 'copy' ? (
        <>
          <rect x="8" y="8" width="12" height="13" rx="2" />
          <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3" />
        </>
      ) : kind === 'delete' ? (
        <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" />
      ) : kind === 'clear' ? (
        <path d="m14 3 7 7-10 10H6l-4-4L14 3Zm-7 8 7 7M11 20h10" />
      ) : kind === 'order' ? (
        <path d="M8 4v16m-4-4 4 4 4-4M16 20V4m-4 4 4-4 4 4" />
      ) : (
        <path d="M14 3h7v7M21 3 10 14M10 3H3v18h18v-7" />
      )}
    </svg>
  );
}
/** Shared filters, list actions and a single result count above a settings table. */
export function SettingsListToolbar({
  controls,
  filter,
  actions,
  trailingActions,
  children,
}: {
  controls?: ReactNode;
  filter?: ReactNode;
  actions: ReactNode;
  trailingActions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      {controls}
      {filter && <div className="settings-list-toolbar-filters">{filter}</div>}
      <CommandListSummary
        className="settings-list-toolbar"
        leading={actions}
        actions={trailingActions}
      >
        {children}
      </CommandListSummary>
    </>
  );
}

/** Search and actions share the panel above the table. Only the actions scroll horizontally. */
export function SettingsTableControls({
  title,
  filters,
  actions,
  end,
}: {
  title: string;
  filters?: ReactNode;
  actions: ReactNode;
  end?: ReactNode;
}) {
  return (
    <div className="settings-list-control-panel">
      {filters}
      <AdaptiveToolbar className="settings-list-control-actions" aria-label={title} end={end}>
        {actions}
      </AdaptiveToolbar>
    </div>
  );
}

const TableOrderStart = createContext<(() => void) | undefined>(undefined);

export function SettingsListToolbarActions({
  testId,
  addLabel,
  addDisabled = false,
  onAdd,
  addIcon,
  adaptive = false,
  orderLabel,
  orderDisabled = false,
}: {
  testId?: string;
  addLabel: string;
  addIcon?: IconName;
  adaptive?: boolean;
  addDisabled?: boolean;
  onAdd(): void;
  orderLabel?: string;
  orderDisabled?: boolean;
}) {
  const { t: translate } = useHostTranslation();
  const start = useContext(TableOrderStart);
  return (
    <>
      <button
        type="button"
        className="primary accent-action settings-list-toolbar-button"
        data-testid={testId ? `${testId}:add` : undefined}
        data-dialog-focus-fallback
        aria-label={addLabel}
        title={addLabel}
        disabled={addDisabled}
        onClick={onAdd}
      >
        {addIcon ? <Icon name={addIcon} size={16} /> : <span aria-hidden="true">＋</span>}
        {adaptive ? (
          <AdaptiveToolbarLabel priority={1}>
            {addIcon ? addLabel : translate('settings.settingsListTable.addAction')}
          </AdaptiveToolbarLabel>
        ) : (
          translate('settings.settingsListTable.addAction')
        )}
      </button>
      {start && (
        <button
          type="button"
          className="secondary settings-list-toolbar-button"
          data-testid={testId ? `${testId}:list:order` : undefined}
          aria-label={orderLabel ?? translate('settings.settingsListTable.order')}
          title={orderLabel ?? translate('settings.settingsListTable.order')}
          disabled={orderDisabled}
          data-table-order-start
          onClick={start}
        >
          <ListIcon kind="order" />
          {adaptive ? (
            <AdaptiveToolbarLabel priority={2}>{orderLabel}</AdaptiveToolbarLabel>
          ) : (
            translate('settings.settingsListTable.order')
          )}
        </button>
      )}
    </>
  );
}

/** Shared table frame for declared lists and lists with inline controls. */
type ListLayoutProps = {
  title: string;
  toolbar: ReactNode;
  frame?: { count?: ReactNode; description?: ReactNode; actions?: ReactNode };
  commandListScroll?: boolean;
  actionsAlign?: 'start' | 'end';
  tableClassName?: string;
  rowCount?: number;
  children: ReactNode;
};

export function SettingsListLayout({
  startOrder,
  orderBusy = false,
  ...props
}: ListLayoutProps & { startOrder?(): SettingsTableOrderDraft; orderBusy?: boolean }) {
  const [draft, setDraft] = useState<SettingsTableOrderDraft>();
  const host = useRef<HTMLDivElement>(null);
  const returnFocus = useRef(false);
  const { t } = useHostTranslation();
  const framed = Boolean(props.frame);
  useLayoutEffect(() => {
    if (!draft && returnFocus.current) {
      returnFocus.current = false;
      host.current
        ?.querySelector<HTMLButtonElement>('[data-table-order-start]')
        ?.focus({ preventScroll: !framed });
    }
  }, [draft, framed]);
  return (
    <div ref={host} className="settings-list" data-actions-align={props.actionsAlign ?? 'end'}>
      {draft ? (
        <SettingsTableOrder
          draft={draft}
          blocked={orderBusy}
          onClose={() => {
            returnFocus.current = true;
            setDraft(undefined);
          }}
        >
          {(actions, table) => (
            <SettingsListSurface
              {...props}
              ordering
              tableClassName="settings-inline-order-table"
              rowCount={draft.ids.length + 1}
              frame={
                props.frame && {
                  count: (
                    <span role="status">
                      {t('settings.settingsOrderDialog.itemCount', { count: draft.ids.length })}
                    </span>
                  ),
                }
              }
              toolbar={<SettingsTableControls title={props.title} actions={actions} />}
            >
              {table}
            </SettingsListSurface>
          )}
        </SettingsTableOrder>
      ) : (
        <TableOrderStart.Provider value={startOrder ? () => setDraft(startOrder()) : undefined}>
          <SettingsListSurface {...props} />
        </TableOrderStart.Provider>
      )}
    </div>
  );
}

function SettingsListSurface({
  title,
  toolbar,
  frame,
  ordering = false,
  commandListScroll = false,
  tableClassName,
  rowCount,
  children,
}: ListLayoutProps & { ordering?: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useCommandListScroll(scrollRef, commandListScroll);
  const table = (
    <div className="settings-list-scroll" ref={scrollRef}>
      <SettingsTable className={tableClassName} aria-label={title} aria-rowcount={rowCount}>
        {children}
      </SettingsTable>
    </div>
  );
  if (frame) {
    return (
      <SettingsTableFrame
        title={title}
        {...frame}
        toolbar={toolbar}
        stickyToolbar={commandListScroll || ordering}
      >
        {table}
      </SettingsTableFrame>
    );
  }
  return (
    <>
      {commandListScroll ? <CommandListToolbar>{toolbar}</CommandListToolbar> : toolbar}
      {table}
    </>
  );
}

export function SettingsListTable({
  testId,
  definition,
  entries,
  options = EMPTY_OPTIONS,
  busy = false,
  onAdd,
  onEdit,
  canEdit,
  onDelete,
  onToggle,
  canToggle,
  order,
  extra,
  titleExtra,
  navigation,
  maxItems,
  canAdd = true,
  commandListScroll = false,
  listFrame = EMPTY_LIST_FRAME,
  toolbarFilter,
  toolbarControls,
  toolbarActions,
  totalCount,
  emptyMessage,
  actionsAlign = 'end',
  tableClassName,
  hideActionsHeading = false,
  editIcon = 'pencil',
  renderCell,
  virtualize = false,
  estimatedRowHeight = 41,
  searchable = virtualize,
  wrapCells = virtualize,
}: {
  testId?: string;
  definition: SettingDefinition;
  entries: Record<string, unknown>[];
  options?: Record<string, SettingOption[]>;
  busy?: boolean;
  onAdd(): void;
  onEdit(index: number): void;
  canEdit?(entry: Record<string, unknown>, index: number): boolean;
  onDelete?(index: number): void;
  onToggle?(index: number): void;
  canToggle?(entry: Record<string, unknown>, index: number): boolean;
  order?: {
    confirmation?: SettingsTableOrderDraft['confirmation'];
    identityColumnsOnly?: boolean;
    allEntries?(): Record<string, unknown>[];
    id?(entry: Record<string, unknown>, index: number): string;
    total?: number;
    disabled?: boolean;
    apply(
      ordered: string[],
      original: string[],
      entries: Record<string, unknown>[],
    ): Promise<unknown>;
  };
  extra?(entry: Record<string, unknown>, index: number): ReactNode;
  titleExtra?(entry: Record<string, unknown>): ReactNode;
  navigation?(entry: Record<string, unknown>): ReactNode;
  maxItems?: number;
  canAdd?: boolean;
  commandListScroll?: boolean;
  listFrame?: {
    description?: ReactNode;
    headingActions?: ReactNode;
    addAction?: { title: string; icon?: IconName };
    orderTitle?: string;
  };
  toolbarFilter?: ReactNode;
  toolbarControls?: ReactNode;
  toolbarActions?: ReactNode;
  totalCount?: number;
  emptyMessage?: ReactNode;
  actionsAlign?: 'start' | 'end';
  tableClassName?: string;
  hideActionsHeading?: boolean;
  editIcon?: 'edit' | 'pencil';
  renderCell?(entry: Record<string, unknown>, key: string, index: number): ReactNode;
  virtualize?: boolean;
  estimatedRowHeight?: number;
  searchable?: boolean;
  wrapCells?: boolean;
}) {
  const { t: translate } = useHostTranslation();
  const view = definition.list!;
  const fields = definition.fields ?? [];
  const [query, setQuery] = useState('');
  const display = (entry: Record<string, unknown>, key: string) =>
    settingsListText(definition, entry, key, options);
  const dataCells = (
    entry: Record<string, unknown>,
    index: number,
    position: number,
    columns = view.columns,
    showIndex = view.showIndex,
  ) => {
    return (
      <>
        {showIndex && <td className="settings-list-index">{position + 1}</td>}
        {columns.map((key) => (
          <td
            key={key}
            className={
              [
                key === view.titleKey ? 'settings-list-primary' : '',
                wrapCells ? 'settings-list-wrap' : '',
              ]
                .filter(Boolean)
                .join(' ') || undefined
            }
          >
            {key === view.titleKey ? (
              <div className="settings-list-title">
                {view.imageKey && <SettingImagePreview value={entry[view.imageKey]} />}
                <div>
                  <strong className="command-title">
                    {display(entry, key) || translate('settings.settingsListTable.unset')}
                    {titleExtra?.(entry)}
                  </strong>
                  {view.descriptionKey && display(entry, view.descriptionKey) && (
                    <small>{display(entry, view.descriptionKey)}</small>
                  )}
                </div>
              </div>
            ) : (
              (renderCell?.(entry, key, index) ?? display(entry, key))
            )}
          </td>
        ))}
      </>
    );
  };
  const indices = useMemo(() => {
    const needle = searchable ? query.trim().toLocaleLowerCase() : '';
    return entries.flatMap((entry, index) =>
      !needle ||
      view.columns.some((key) =>
        settingsListText(definition, entry, key, options).toLocaleLowerCase().includes(needle),
      )
        ? [index]
        : [],
    );
  }, [entries, query, searchable, definition, options, view.columns]);
  const rowKeys = useMemo(
    () => indices.map((index) => String(view.idKey ? entries[index][view.idKey] : index)),
    [indices, entries, view.idKey],
  );
  const windowed = virtualize && indices.length > 200;
  const count =
    totalCount !== undefined || query ? (
      <SettingsListCount visible={indices.length} total={totalCount ?? entries.length} />
    ) : (
      <span role="status">
        {translate(
          maxItems === undefined
            ? 'settings.settingsListTable.unlimitedCount'
            : 'settings.settingsListTable.entryCount',
          {
            count: entries.length,
            ...(maxItems === undefined ? {} : { limit: maxItems }),
          },
        )}
      </span>
    );
  const showSearch = searchable;
  const filter =
    showSearch || toolbarFilter ? (
      <>
        {showSearch && (
          <SettingsListFilters
            search={query}
            onSearch={setQuery}
            searchLabel={translate('settings.settingsListTable.search', {
              title: definition.title,
            })}
            searchPlaceholder={translate('settings.settingsListTable.searchPlaceholder')}
          />
        )}
        {toolbarFilter}
      </>
    ) : undefined;
  const actions = (
    <SettingsListToolbarActions
      testId={testId}
      adaptive
      addIcon={listFrame?.addAction?.icon}
      addLabel={
        listFrame?.addAction?.title ??
        translate('settings.settingsListTable.add', {
          value: definition.itemTitle ?? translate('settings.settingsListTable.item'),
        })
      }
      addDisabled={busy || !canAdd || (maxItems !== undefined && entries.length >= maxItems)}
      onAdd={onAdd}
      orderLabel={
        listFrame?.orderTitle ??
        translate('settings.settingsListTable.orderLabel', {
          title: definition.title,
        })
      }
      orderDisabled={busy || order?.disabled || (order?.total ?? entries.length) < 2}
    />
  );
  return (
    <SettingsListLayout
      orderBusy={busy || order?.disabled}
      startOrder={
        order &&
        (() => {
          const all = order.allEntries?.() ?? entries;
          const columns = order.identityColumnsOnly ? [view.titleKey] : view.columns;
          const showIndex = order.identityColumnsOnly || view.showIndex;
          const itemTitle = definition.itemTitle ?? translate('settings.settingsListTable.item');
          return {
            confirmation: order.confirmation,
            ids: all.map(
              (entry, index) =>
                order.id?.(entry, index) ?? String(view.idKey ? entry[view.idKey] : index),
            ),
            headings: [
              ...(showIndex
                ? [
                    order.identityColumnsOnly
                      ? translate('settings.settingsListTable.position')
                      : itemTitle,
                  ]
                : []),
              ...columns.map((key) => fields.find((field) => field.key === key)!.title),
              ...(view.enabledKey ? [translate('settings.settingsListTable.enabled')] : []),
            ],
            label: (i) => (view.showIndex ? itemTitle + (i + 1) : display(all[i], view.titleKey)),
            cells: (i, position) => (
              <>
                {dataCells(all[i], i, position, columns, showIndex)}
                {view.enabledKey && (
                  <td>
                    {all[i][view.enabledKey]
                      ? translate('settings.settingsListTable.enabled')
                      : translate('settings.settingsListTable.disabled')}
                  </td>
                )}
              </>
            ),
            apply: (ordered, original) => order.apply(ordered, original, all),
          };
        })
      }
      title={definition.title}
      commandListScroll={commandListScroll}
      actionsAlign={actionsAlign}
      tableClassName={tableClassName}
      rowCount={windowed ? indices.length + 1 : undefined}
      frame={{ count, description: listFrame.description, actions: listFrame.headingActions }}
      toolbar={
        <SettingsTableControls
          title={definition.title}
          filters={
            toolbarControls || filter ? (
              <div className="settings-list-control-filters">
                {toolbarControls}
                {filter}
              </div>
            ) : undefined
          }
          actions={actions}
          end={toolbarActions}
        />
      }
    >
      <thead>
        <tr>
          {view.showIndex && (
            <th scope="col">
              {definition.itemTitle ?? translate('settings.settingsListTable.item')}
            </th>
          )}
          {view.columns.map((key) => (
            <th key={key} scope="col">
              {fields.find((field) => field.key === key)!.title}
            </th>
          ))}
          {view.enabledKey && (
            <th className="settings-list-state">
              {translate('settings.settingsListTable.enabled')}
            </th>
          )}
          <th
            className="settings-list-actions-heading"
            aria-label={
              hideActionsHeading ? translate('settings.settingsListTable.actions') : undefined
            }
          >
            {!hideActionsHeading && translate('settings.settingsListTable.actions')}
          </th>
          {navigation && (
            <th className="command-settings-heading">
              {translate('settings.settingsListTable.navigation')}
            </th>
          )}
        </tr>
      </thead>
      <VirtualTableBody
        count={indices.length}
        rowKeys={rowKeys}
        columns={
          view.columns.length +
          (view.enabledKey ? 2 : 1) +
          (view.showIndex ? 1 : 0) +
          (navigation ? 1 : 0)
        }
        enabled={windowed}
        estimatedRowHeight={estimatedRowHeight}
        empty={
          <tr>
            <td
              colSpan={
                view.columns.length +
                (view.enabledKey ? 2 : 1) +
                (view.showIndex ? 1 : 0) +
                (navigation ? 1 : 0)
              }
              className="settings-list-empty"
            >
              {emptyMessage ??
                (query
                  ? translate('settings.settingsListTable.noMatches')
                  : translate('settings.settingsListTable.emptyButton', {
                      value: definition.itemTitle ?? translate('settings.settingsListTable.item'),
                    }))}
            </td>
          </tr>
        }
      >
        {(position) => {
          const index = indices[position];
          const entry = entries[index];
          const name = view.showIndex
            ? `${definition.itemTitle ?? translate('settings.settingsListTable.item')}${index + 1}`
            : display(entry, view.titleKey);
          return (
            <tr
              key={view.idKey ? String(entry[view.idKey]) : index}
              data-list-index={index}
              data-testid={
                testId
                  ? `${testId}:list:row:${view.idKey ? String(entry[view.idKey]) : index}`
                  : undefined
              }
            >
              {dataCells(entry, index, index)}
              {view.enabledKey && (
                <td>
                  <button
                    type="button"
                    className="toggle settings-list-toggle"
                    data-testid={
                      testId
                        ? `${testId}:list:toggle:${view.idKey ? String(entry[view.idKey]) : index}`
                        : undefined
                    }
                    role="switch"
                    aria-label={translate('settings.settingsListTable.enable', { name: name })}
                    aria-checked={Boolean(entry[view.enabledKey])}
                    disabled={busy || canToggle?.(entry, index) === false}
                    onClick={() => onToggle?.(index)}
                  >
                    <span />
                  </button>
                </td>
              )}
              <td className="settings-list-actions-cell">
                <div className="settings-list-actions" {...buttonGroupProps()}>
                  {extra?.(entry, index)}
                  {canEdit?.(entry, index) !== false && (
                    <button
                      type="button"
                      className="settings-list-icon"
                      data-testid={
                        testId
                          ? `${testId}:list:edit:${view.idKey ? String(entry[view.idKey]) : index}`
                          : undefined
                      }
                      title={translate('settings.settingsListTable.edit')}
                      aria-label={translate('settings.settingsListTable.editLabel', {
                        name: name,
                      })}
                      disabled={busy}
                      onClick={() => onEdit(index)}
                    >
                      <ListIcon kind={editIcon} />
                    </button>
                  )}
                  {onDelete && (
                    <button
                      type="button"
                      className="settings-list-icon settings-list-delete"
                      data-testid={
                        testId
                          ? `${testId}:list:delete:${view.idKey ? String(entry[view.idKey]) : index}`
                          : undefined
                      }
                      title={translate('settings.settingsListTable.delete')}
                      aria-label={translate('settings.settingsListTable.deleteLabel', {
                        name: name,
                      })}
                      disabled={busy}
                      onClick={() => onDelete(index)}
                    >
                      <ListIcon kind="delete" />
                    </button>
                  )}
                </div>
              </td>
              {navigation && <td className="command-settings-cell">{navigation(entry)}</td>}
            </tr>
          );
        }}
      </VirtualTableBody>
    </SettingsListLayout>
  );
}
