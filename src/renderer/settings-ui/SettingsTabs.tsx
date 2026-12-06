import type { DragEvent, ReactNode } from 'react';

export interface SettingsTabsProps<T extends string | number> {
  id: string;
  tabs: readonly T[];
  value: T;
  change(tab: T): void | boolean;
  label(tab: T): ReactNode;
  itemId?(tab: T): string;
  onTabDragOver?(tab: T, event: DragEvent<HTMLButtonElement>): void;
  ariaLabel: string;
  className: string;
}

export function SettingsTabs<T extends string | number>({
  id,
  tabs,
  value,
  change,
  label,
  itemId,
  onTabDragOver,
  ariaLabel,
  className,
}: SettingsTabsProps<T>) {
  return (
    <div className={className} role="tablist" aria-label={ariaLabel}>
      {tabs.map((tab, index) => (
        <button
          key={tab}
          type="button"
          role="tab"
          data-setting-item={itemId?.(tab)}
          id={id + '-tab-' + tab}
          aria-controls={id + '-panel-' + tab}
          aria-selected={value === tab}
          tabIndex={value === tab ? 0 : -1}
          className={value === tab ? 'selected' : ''}
          onClick={() => change(tab)}
          onDragOver={onTabDragOver && ((event) => onTabDragOver(tab, event))}
          onKeyDown={(event) => {
            if (
              event.defaultPrevented ||
              event.nativeEvent.isComposing ||
              event.keyCode === 229 ||
              event.altKey ||
              event.ctrlKey ||
              event.metaKey ||
              event.shiftKey
            ) return;
            const positions: Record<string, number> = {
              ArrowRight: (index + 1) % tabs.length,
              ArrowLeft: (index + tabs.length - 1) % tabs.length,
              Home: 0,
              End: tabs.length - 1,
            };
            if (!Object.hasOwn(positions, event.key)) return;
            event.preventDefault();
            const next = tabs[positions[event.key]];
            if (change(next) === false) return;
            document.getElementById(id + '-tab-' + next)?.focus();
          }}
        >
          {label(tab)}
        </button>
      ))}
    </div>
  );
}
