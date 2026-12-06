import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useHostTranslation } from '../../HostTranslation';
import { Icon } from '../../Icon';
import { PageSearchField } from '../page/PageSearchField';
import { PageFilterBar } from '../page/PageFilterBar';
import { buttonGroupProps } from '../item-navigation/ButtonGroupNavigation';
import './management-display.css';

const Display = createContext<((compact: boolean) => void) | null>(null);
export const ManagementListActionsTarget = createContext<HTMLDivElement | null>(null);

export function ManagementDisplay({
  switching,
  listActionsRef,
  children,
}: {
  switching: boolean;
  listActionsRef(node: HTMLDivElement | null): void;
  children: ReactNode;
}) {
  const { t } = useHostTranslation();
  const [compact, present] = useState(false);
  return (
    <Display.Provider value={present}>
      <div className="management-display" data-compact={compact || undefined}>
        <div
          className="management-display-strip management-display-toolbar"
          role="toolbar"
          aria-label={t('management.displayToolbar')}
          inert={switching}
          ref={listActionsRef}
        />
        {children}
      </div>
    </Display.Provider>
  );
}

export function useManagementDisplay<Layout extends { compact?: boolean }>(
  active: boolean,
  layout: Layout,
  change: (next: Layout) => void,
) {
  const present = useContext(Display);
  const compact = !!layout.compact;
  useLayoutEffect(() => {
    if (active) present?.(compact);
  }, [active, present, compact]);
  return { compact, toggle: () => change({ ...layout, compact: !compact }) };
}

/** Only the displayed view has a toolbar outlet. Its own filters and visit history own the values. */
export function ManagementFilterBar({
  management,
  search,
  filtersActive = false,
  visible,
  total,
  onClear,
  clearDisabled,
  advanced,
  countScope,
  countUnavailable,
  summary,
  ...bar
}: Omit<ComponentProps<typeof PageFilterBar>, 'search'> & {
  management: { active: boolean; display: ReturnType<typeof useManagementDisplay> };
  search?: ComponentProps<typeof PageSearchField>;
  filtersActive?: boolean;
  visible?: number;
  total?: number;
  onClear(): void;
  clearDisabled?: boolean;
  countScope?: string;
  countUnavailable?: boolean;
  advanced?: ReactNode;
}) {
  const { t } = useHostTranslation();
  const target = useContext(ManagementListActionsTarget);
  const filtered = !!search?.value || filtersActive;
  const input = useRef<HTMLInputElement>(null);
  const field = search && <PageSearchField {...search} inputRef={input} />;
  if (!management.active) return <PageFilterBar {...bar} search={field} summary={summary} />;
  if (!target) return null;
  const count =
    visible === undefined || total === undefined
      ? undefined
      : filtered && total > 0
        ? t('settings.settingsListTable.filteredCount', { visible, total })
        : t('settings.settingsListTable.unlimitedCount', { count: total });
  return createPortal(
    <div
      className="management-toolbar-content"
      {...buttonGroupProps('horizontal')}
      data-navigation-ignore=""
    >
      <button
        type="button"
        aria-pressed={management.display.compact}
        onClick={management.display.toggle}
      >
        <Icon name="list" size={15} />
        {t('management.compact')}
      </button>
      <div className="management-toolbar-filters">
        <button
          type="button"
          disabled={!filtered || clearDisabled}
          onClick={() => {
            onClear();
            input.current?.focus({ preventScroll: true });
          }}
        >
          <Icon name="eraser" size={15} />
          {t('logs.clearFilters')}
        </button>
        {advanced}
        <div className="management-toolbar-search">
          {field}
          <ManagementCount key={countScope} count={count} unavailable={countUnavailable} />
        </div>
      </div>
    </div>,
    target,
  );
}

function ManagementCount({ count, unavailable }: { count?: string; unavailable?: boolean }) {
  const { t } = useHostTranslation();
  const confirmed = unavailable ? undefined : count;
  const pending = !unavailable && confirmed === undefined;
  const [previous, setPrevious] = useState(confirmed);
  // Keep the last confirmed count while the current search is pending in this scope.
  if (!pending && confirmed !== previous) setPrevious(confirmed);
  const text = unavailable
    ? t('management.countUnavailable')
    : (confirmed ?? previous ?? t('management.countPending'));
  return (
    <span
      className="management-toolbar-count"
      role="status"
      aria-busy={pending || undefined}
      title={text}
    >
      {text}
    </span>
  );
}
