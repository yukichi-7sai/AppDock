import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useHostTranslation } from '../../HostTranslation';
import { Icon } from '../../Icon';
import { ActionButton } from '../controls/ActionButton';
import { buttonGroupProps } from '../item-navigation/ButtonGroupNavigation';
import './page-ui.css';

const expandedPages = new Map<string, boolean>();

/** Only presentation is shared; callers retain search, selection and filter semantics. */
export function PageFilterBar({
  pageKey,
  search,
  summary,
  actions,
  activeLabels = [],
  label,
  children,
  toolbar,
}: {
  pageKey: string;
  search: ReactNode;
  summary?: ReactNode;
  actions?: ReactNode;
  activeLabels?: string[];
  label?: string;
  children?: ReactNode;
  toolbar?: ReactNode;
}) {
  const { t } = useHostTranslation();
  const root = useRef<HTMLDivElement>(null);
  const detailsId = useId();
  const [state, setState] = useState({ pageKey, expanded: expandedPages.get(pageKey) });
  if (state.pageKey !== pageKey) setState({ pageKey, expanded: expandedPages.get(pageKey) });
  useLayoutEffect(() => {
    if (expandedPages.has(pageKey)) return;
    const node = root.current!;
    const initialize = () => {
      if (!node.clientWidth || expandedPages.has(pageKey)) return;
      // Below this width search, two filters and selection actions need multiple rows.
      const expanded = node.clientWidth >= 560;
      expandedPages.set(pageKey, expanded);
      setState({ pageKey, expanded });
    };
    initialize();
    const observer = new ResizeObserver(initialize);
    observer.observe(node);
    return () => observer.disconnect();
  }, [pageKey]);
  const expanded = state.pageKey === pageKey && !!state.expanded;
  return (
    <div className="page-filter-bar" ref={root} data-navigation-ignore="">
      <div className="page-filter-primary" {...buttonGroupProps()}>
        {search}
        {summary && <div className="page-filter-summary">{summary}</div>}
        {children && (
          <ActionButton
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={() => {
              expandedPages.set(pageKey, !expanded);
              setState({ pageKey, expanded: !expanded });
            }}
          >
            <Icon name="settings" size={15} />
            {label ?? t('pageUi.filters')}
            {activeLabels.length ? ` · ${activeLabels.length}` : ''}
            <span style={{ transform: expanded ? 'rotate(180deg)' : undefined }}>
              <Icon name="chevron-down" size={12} />
            </span>
          </ActionButton>
        )}
        {actions}
      </div>
      {children && (
        <div
          id={detailsId}
          className="page-filter-details"
          hidden={!expanded}
          {...buttonGroupProps()}
        >
          {children}
        </div>
      )}
      {!expanded && activeLabels.length > 0 && (
        <div className="page-filter-active" aria-live="polite">
          {activeLabels.join(' / ')}
        </div>
      )}
      {toolbar && (
        <div className="page-toolbar" {...buttonGroupProps()}>
          {toolbar}
        </div>
      )}
    </div>
  );
}
