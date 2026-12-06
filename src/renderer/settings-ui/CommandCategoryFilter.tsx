import { useMemo } from 'react';
import {
  commandCategoryNames,
  commandCategoryTree,
  categoryFilterOptions,
  categoryPathLabel,
} from '../../shared/command-category-tree';
import type { Command } from '../../shared/contracts';
import { useHostTranslation } from '../HostTranslation';
import { FilterSelect } from '../ui/controls/FilterSelect';

export function CommandCategoryFilter({
  commands,
  value,
  onChange,
  className,
}: {
  commands: readonly Pick<Command, 'category'>[];
  value: string;
  onChange(value: string): void;
  className?: string;
}) {
  const { t } = useHostTranslation();
  const options = useMemo(
    () =>
      categoryFilterOptions(
        commandCategoryTree(['', ...commandCategoryNames(commands).filter(Boolean)]),
      ),
    [commands],
  );
  return (
    <FilterSelect
      className={className}
      aria-label={t('settings.commandSelection.category')}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
      {!options.some((option) => option.value === value) && (
        <option value={value}>{categoryPathLabel(value.slice(value.indexOf(':') + 1))}</option>
      )}
    </FilterSelect>
  );
}
