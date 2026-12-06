import { useId, useState } from 'react';
import { useHostTranslation } from '../../HostTranslation';
import { Icon } from '../../Icon';
import { ContextMenu } from '../context-menu/ContextMenu';

/** A single-choice condition owned by the page that supplies the rows. */
export interface DataGridFilter {
  label: string;
  description?: string;
  value: string;
  /** Value for no restriction. Defaults to 'all'. */
  allValue?: string;
  options: readonly { value: string; label: string }[];
  onChange(value: string): void;
}

export function DataGridFilterButton({
  column,
  filters,
  disabled,
  tabIndex,
  compact,
}: {
  column?: string;
  filters: readonly DataGridFilter[];
  disabled?: boolean;
  tabIndex?: number;
  compact?: boolean;
}) {
  const { t } = useHostTranslation();
  const id = useId();
  const [opener, setOpener] = useState<HTMLButtonElement>();
  if (disabled && opener) setOpener(undefined);
  const activeFilters = filters.filter((filter) => filter.value !== (filter.allValue ?? 'all'));
  const values = activeFilters
    .map((filter) => filter.options.find((option) => option.value === filter.value)?.label)
    .filter(Boolean)
    .join(' / ');
  const label =
    column === undefined ? t('dataGrid.filters') : t('dataGrid.filterColumn', { column });
  const description = values ? t('dataGrid.filterActive', { values }) : undefined;
  return (
    <>
      <button
        type="button"
        className="data-grid-filter-button"
        data-filter-active={activeFilters.length > 0}
        data-navigation-ignore=""
        disabled={disabled}
        tabIndex={tabIndex}
        aria-label={label}
        aria-description={description}
        aria-haspopup="menu"
        aria-expanded={!!opener}
        aria-controls={opener ? id : undefined}
        title={description ? label + ' · ' + description : label}
        onPointerDown={(event) => {
          if (opener) event.preventDefault();
        }}
        onClick={(event) => {
          if (opener) {
            setOpener(undefined);
            event.currentTarget.focus({ preventScroll: true });
          } else {
            setOpener(event.currentTarget);
          }
        }}
      >
        <Icon name="filter" size={14} />
        {column === undefined && !compact && label}
      </button>
      {opener && !disabled && (
        <ContextMenu
          id={id}
          title={label}
          opener={opener}
          close={() => setOpener(undefined)}
          radioGroups={filters.map((filter) => ({
            label: filter.label,
            description: filter.description,
            items: filter.options.map((option) => ({
              label: option.label,
              checked: filter.value === option.value,
              run: () => {
                if (filter.value !== option.value) filter.onChange(option.value);
              },
            })),
          }))}
        />
      )}
    </>
  );
}
