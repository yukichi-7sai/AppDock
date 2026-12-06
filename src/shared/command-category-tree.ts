import { hostText } from './i18n';

export interface CommandCategoryNode {
  id: string;
  label: string;
  pathLabel: string;
  children?: CommandCategoryNode[];
}

// Incomplete paths are ordinary category names, including those in existing files.
function partsOf(value: string): string[] {
  const parts = value.split('::');
  return parts.every((part) => part.trim()) ? parts : [value];
}

export function categoryPathLabel(value: string): string {
  return value ? partsOf(value).join(' › ') : hostText('settings.commandSelection.uncategorized');
}

export function categoryMatchesFilter(value: string, filter: string): boolean {
  if (filter === 'all') return true;
  if (filter.startsWith('category:')) return value === filter.slice('category:'.length);
  return (
    filter.startsWith('category-group:') &&
    value.startsWith(filter.slice('category-group:'.length) + '::') &&
    partsOf(value).length > 1
  );
}

export function commandCategoryNames(commands: readonly { category?: string }[]): string[] {
  return [...new Set(commands.map((command) => command.category?.trim() ?? ''))].sort((a, b) =>
    a.localeCompare(b, 'ja'),
  );
}

export function commandCategoryTree(names: readonly string[]): CommandCategoryNode[] {
  const roots: CommandCategoryNode[] = [];
  const groups = new Map<string, CommandCategoryNode>();
  const exactNames = new Set(names);
  for (const name of names) {
    const parts = partsOf(name);
    let children = roots;
    let path = '';
    for (const label of parts.slice(0, -1)) {
      path = path ? path + '::' + label : label;
      let group = groups.get(path);
      if (!group) {
        group = {
          id: 'category-group:' + path,
          label: exactNames.has(path) ? hostText('commands.category.group', { name: label }) : label,
          pathLabel: categoryPathLabel(path),
          children: [],
        };
        groups.set(path, group);
        children.push(group);
      }
      children = group.children!;
    }
    const pathLabel = categoryPathLabel(name);
    children.push({ id: 'category:' + name, label: parts.at(-1) || pathLabel, pathLabel });
  }
  const all = hostText('settings.commandSelection.allCategories');
  return [{ id: 'all', label: all, pathLabel: all }, ...roots];
}

export function categoryFilterOptions(
  nodes: readonly CommandCategoryNode[],
): { value: string; label: string }[] {
  return nodes.flatMap((node) => [
    {
      value: node.id,
      label: node.children
        ? hostText('commands.category.group', { name: node.pathLabel })
        : node.pathLabel,
    },
    ...categoryFilterOptions(node.children ?? []),
  ]);
}
