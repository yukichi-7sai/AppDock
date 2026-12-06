import type { CommandCategoryNode } from '../../shared/command-category-tree';
import { TreeViewCount, type TreeViewItem } from '../ui/tree-view/TreeView';

/** Count each visible command once at its leaf and each ancestor. */
export function commandCategoryItems(
  tree: readonly CommandCategoryNode[],
  matching: readonly { category: string }[],
  collapsed: readonly string[],
): TreeViewItem[] {
  const counts = new Map<string, number>();
  for (const { category } of matching) {
    const id = 'category:' + category;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  function item(node: CommandCategoryNode): TreeViewItem {
    const children = node.children?.map(item);
    const count =
      node.id === 'all'
        ? matching.length
        : node.children
          ? node.children.reduce((sum, child) => sum + (counts.get(child.id) ?? 0), 0)
          : (counts.get(node.id) ?? 0);
    counts.set(node.id, count);
    return {
      id: node.id,
      label: node.label,
      title: node.pathLabel,
      children,
      expanded: !collapsed.includes(node.id),
      status: <TreeViewCount>{count}</TreeViewCount>,
    };
  }
  return tree.map(item);
}
