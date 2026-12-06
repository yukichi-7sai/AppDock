import type { AriaAttributes, CSSProperties, ReactNode } from 'react';
import { Icon } from '../../../shared/ui-icons';
import { useItemNavigation } from '../item-navigation/useItemNavigation';
import './tree-view.css';

export interface TreeViewAction {
  id: string;
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  hasPopup?: AriaAttributes['aria-haspopup'];
  expanded?: boolean;
  run(opener: HTMLButtonElement): void;
}

export type TreeViewContextMenu = (opener: HTMLElement, point?: { x: number; y: number }) => void;

export interface TreeViewItem {
  /** Unique and stable across updates, including collapsed descendants. */
  id: string;
  label: string;
  title?: string;
  icon?: ReactNode;
  content?: ReactNode;
  /** Noninteractive information following the label. */
  status?: ReactNode;
  /** The caller selects the target before showing its contextual operations. */
  contextMenu?: TreeViewContextMenu;
  commands?: readonly { key: string; ctrl?: boolean; run(opener: HTMLElement): void }[];
  /** Overrides the default parent expansion; selection and keyboard activation stay separate. */
  onDoubleClick?(opener: HTMLElement): void;
  children?: readonly TreeViewItem[];
  expanded?: boolean;
  /** Allows an empty container to retain its expansion control. */
  expandable?: boolean;
  /** Nonselectable containers toggle expansion on row click or Enter. */
  selectable?: boolean;
  disabled?: boolean;
  /** Blocks selection and expansion while keeping resource-management menus available. */
  activationDisabled?: boolean;
  actions?: readonly TreeViewAction[];
  contentAttributes?: Pick<AriaAttributes, 'aria-current'> & {
    [name: `data-${string}`]: string;
  };
}

interface VisibleItem {
  id: string;
  item: TreeViewItem;
  parentId?: string;
  level: number;
  position: number;
  size: number;
}

export function TreeViewLabel({
  children,
  title,
  className = '',
}: {
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  return (
    <span>
      <span className={`ad-tree-label ${className}`} title={title}>
        {children}
      </span>
    </span>
  );
}

/** Secondary count, with the same presentation in every navigation tree. */
export function TreeViewCount({ children }: { children: ReactNode }) {
  return <small className="ad-tree-count">{children}</small>;
}

function visibleItems(items: readonly TreeViewItem[]) {
  const result: VisibleItem[] = [];
  const stack: VisibleItem[] = [];
  const push = (children: readonly TreeViewItem[], level: number, parentId?: string) => {
    for (let i = children.length - 1; i >= 0; i--)
      stack.push({
        id: children[i].id,
        item: children[i],
        parentId,
        level,
        position: i + 1,
        size: children.length,
      });
  };
  push(items, 1);
  while (stack.length) {
    const entry = stack.pop()!;
    result.push(entry);
    if (entry.item.expanded && entry.item.children)
      push(entry.item.children, entry.level + 1, entry.item.id);
  }
  return result;
}

/** Single selection is controlled by the caller; keyboard focus is local to the tree. */
export function TreeView({
  label,
  items,
  selectedId,
  disabled,
  onSelect,
  onNavigate,
  filterMatch,
  onExpandedChange,
  expansionLabel,
}: {
  label: string;
  items: readonly TreeViewItem[];
  selectedId?: string;
  disabled?: boolean;
  onSelect(id: string): void;
  onNavigate?(id: string): void;
  filterMatch?(item: TreeViewItem): boolean;
  onExpandedChange(id: string, expanded: boolean): void;
  expansionLabel(item: TreeViewItem, expanded: boolean): string;
}) {
  const visible = visibleItems(items);
  const activateItem = (item: TreeViewItem) => {
    if (disabled || item.disabled || item.activationDisabled) return;
    if (item.selectable !== false) onSelect(item.id);
    else if (item.expandable || item.children?.length) onExpandedChange(item.id, !item.expanded);
  };

  const { rootProps, itemProps, activeId, focusItem } = useItemNavigation({
    items: visible,
    selectedId,
    filterMatch: filterMatch && (({ item }) => filterMatch(item)),
    onActivate: ({ item }) => {
      if (disabled || item.disabled || item.activationDisabled) return;
      activateItem(item);
    },
    onNavigate: onNavigate && (({ item }, event) => {
      if (!disabled && !item.disabled && !item.activationDisabled &&
          event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') onNavigate(item.id);
    }),
    onPointerSelect: ({ item }) => activateItem(item),
    deferPointerSelection: ({ item }) => item.selectable === false,
    acceptPointerClick: ({ item }, event) =>
      !(item.onDoubleClick && event.detail > 1) &&
      (!(item.expandable || item.children?.length) || event.detail === 0 || event.detail % 2 !== 0),
    onHorizontalMove: ({ item, parentId }, direction) => {
      if (item.activationDisabled) return undefined;
      const expandable = item.expandable || !!item.children?.length;
      if (direction === 'right') {
        if (expandable && !item.expanded) {
          if (!disabled && !item.disabled) onExpandedChange(item.id, true);
        } else if (item.expanded && item.children?.length) return item.children[0].id;
      } else if (expandable && item.expanded) {
        if (!disabled && !item.disabled) onExpandedChange(item.id, false);
      } else return parentId;
      return undefined;
    },
  });

  return (
    <div
      {...rootProps}
      role="tree"
      aria-label={label}
      aria-disabled={disabled || undefined}
      className="ad-tree"
    >
      {visible.map(({ item, level, position, size }) => {
        const expandable = item.expandable || !!item.children?.length;
        const unavailable = disabled || item.disabled;
        return (
          <div
            key={item.id}
            {...itemProps(item.id)}
            role="treeitem"
            aria-label={item.label}
            aria-level={level}
            aria-posinset={position}
            aria-setsize={size}
            aria-expanded={expandable ? !!item.expanded : undefined}
            aria-selected={item.selectable !== false ? item.id === selectedId : undefined}
            aria-disabled={unavailable || item.activationDisabled || undefined}
            aria-haspopup={item.contextMenu ? 'menu' : undefined}
            aria-keyshortcuts={
              [
                ...(item.contextMenu ? ['Shift+F10'] : []),
                ...(item.commands?.map(
                  (command) => `${command.ctrl ? 'Control+' : ''}${command.key}`,
                ) ?? []),
              ].join(' ') || undefined
            }
            data-tree-item={item.id}
            className="ad-tree-row"
            style={
              {
                '--tree-depth': level - 1,
              } as CSSProperties
            }
            onDoubleClick={(event) => {
              if (
                (!item.onDoubleClick && !expandable) ||
                unavailable ||
                item.activationDisabled ||
                event.button !== 0 ||
                (event.target as Element).closest('[data-tree-toggle],[data-tree-actions]')
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              if (item.onDoubleClick) item.onDoubleClick(event.currentTarget);
              // Nonselectable headings already toggle on the first click of the pair.
              else if (item.selectable !== false) onExpandedChange(item.id, !item.expanded);
            }}
            onContextMenu={(event) => {
              if (!item.contextMenu || unavailable) return;
              event.preventDefault();
              event.stopPropagation();
              focusItem(item.id, false);
              item.contextMenu(
                event.currentTarget,
                event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : undefined,
              );
            }}
            onPointerDown={(event) => {
              if (event.button === 2 && item.contextMenu && !unavailable) event.preventDefault();
            }}
            onKeyDown={(event) => {
              if (
                !event.defaultPrevented &&
                !unavailable &&
                !event.nativeEvent.isComposing &&
                event.nativeEvent.keyCode !== 229 &&
                !event.altKey &&
                !event.metaKey &&
                !event.shiftKey
              ) {
                const command = item.commands?.find(
                  (entry) => entry.key === event.key && !!entry.ctrl === event.ctrlKey,
                );
                if (command) {
                  event.preventDefault();
                  event.stopPropagation();
                  if (!event.repeat) command.run(event.currentTarget);
                  return;
                }
              }
              if (
                !item.contextMenu ||
                unavailable ||
                event.nativeEvent.isComposing ||
                event.nativeEvent.keyCode === 229 ||
                event.altKey ||
                event.ctrlKey ||
                event.metaKey ||
                !(event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              if (!event.repeat && event.key !== 'ContextMenu')
                item.contextMenu(event.currentTarget);
            }}
            onKeyUp={(event) => {
              if (
                !item.contextMenu ||
                unavailable ||
                event.nativeEvent.isComposing ||
                event.nativeEvent.keyCode === 229 ||
                event.altKey ||
                event.ctrlKey ||
                event.metaKey ||
                event.key !== 'ContextMenu'
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              item.contextMenu(event.currentTarget);
            }}
          >
            {expandable ? (
              <button
                type="button"
                data-tree-toggle=""
                className="ad-tree-toggle"
                tabIndex={-1}
                aria-label={expansionLabel(item, !!item.expanded)}
                aria-expanded={!!item.expanded}
                disabled={unavailable || item.activationDisabled}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => {
                  focusItem(item.id, false);
                  onExpandedChange(item.id, !item.expanded);
                }}
              >
                <Icon name="chevron" size={12} />
              </button>
            ) : (
              <span className="ad-tree-spacer" />
            )}
            <div
              {...item.contentAttributes}
              className="ad-tree-content"
              title={item.title ?? item.label}
            >
              {item.icon}
              {item.content ?? <TreeViewLabel>{item.label}</TreeViewLabel>}
              {item.status != null && <div className="ad-tree-status">{item.status}</div>}
            </div>
            {!!item.actions?.length && (
              <div data-tree-actions="" data-navigation-ignore="" className="ad-tree-actions">
                {item.actions.map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    aria-label={action.label}
                    title={action.label}
                    aria-haspopup={action.hasPopup}
                    aria-expanded={action.expanded}
                    disabled={unavailable || action.disabled}
                    tabIndex={item.id === activeId ? 0 : -1}
                    onClick={(event) => action.run(event.currentTarget)}
                  >
                    {action.icon}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
