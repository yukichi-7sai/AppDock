import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { buttonGroupProps } from '../ui/item-navigation/ButtonGroupNavigation';
import { SettingsSection } from './SettingsSections';
import './settings-list.css';

export function SettingsTableFrame({
  title,
  description,
  count,
  actions,
  toolbar,
  stickyToolbar = false,
  children,
}: {
  title: string;
  description?: ReactNode;
  count?: ReactNode;
  actions?: ReactNode;
  toolbar?: ReactNode;
  stickyToolbar?: boolean;
  children: ReactNode;
}) {
  const toolbarRef = useRef<HTMLDivElement>(null);
  const hasToolbar = Boolean(toolbar);
  useLayoutEffect(() => {
    const element = toolbarRef.current;
    const content = element?.parentElement;
    if (!hasToolbar || !stickyToolbar || !element || !content) return;
    const measure = () =>
      content.style.setProperty('--settings-table-toolbar-height', `${element.offsetHeight}px`);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => {
      observer.disconnect();
      content.style.removeProperty('--settings-table-toolbar-height');
    };
  }, [hasToolbar, stickyToolbar]);
  const summary = count != null && <span className="settings-table-count">{count}</span>;
  return (
    <SettingsSection
      className="settings-section-list"
      title={title}
      description={description}
      headingActions={
        actions ? (
          <>
            {summary}
            {actions}
          </>
        ) : (
          summary
        )
      }
    >
      {hasToolbar && (
        <div
          {...buttonGroupProps()}
          className="settings-table-toolbar"
          ref={toolbarRef}
          data-sticky={stickyToolbar || undefined}
        >
          {toolbar}
        </div>
      )}
      {children}
    </SettingsSection>
  );
}

/** Shared table surface; callers retain their own columns, row spans and controls. */
export function SettingsTable({
  className = '',
  framed = false,
  ...props
}: ComponentProps<'table'> & { framed?: boolean }) {
  return (
    <table
      {...props}
      className={`settings-data-table${framed ? ' settings-data-table-framed' : ''} ${className}`}
    />
  );
}

export function SettingsTableEmptyRow({
  colSpan,
  title,
  description,
  testId,
}: {
  colSpan: number;
  title: ReactNode;
  description?: ReactNode;
  testId?: string;
}) {
  return (
    <tr data-testid={testId}>
      <td colSpan={colSpan} className="settings-table-empty-cell">
        <div className="settings-table-empty">
          <strong>{title}</strong>
          {description && <p>{description}</p>}
        </div>
      </td>
    </tr>
  );
}
