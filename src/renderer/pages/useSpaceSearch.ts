import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { SpaceSearchPane } from '../../shared/space-page';
import type { TreeViewItem } from '../ui/tree-view/TreeView';
import type { SpacePageModel } from './space-presentation';

interface QueryEdit {
  query: string;
  queryPane?: SpaceSearchPane;
  queryEditId: string;
}

const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function searchPane(target: HTMLElement): SpaceSearchPane | undefined {
  if (
    target.closest('button, a[href], thead, [role="separator"], .data-grid-stacked-filters') ||
    (target.closest('input, textarea, select, [contenteditable]') &&
      !target.matches('.ad-gallery-check'))
  )
    return;
  if (target.closest('.space-folder-scroll [role="tree"]')) return 'tree';
  if (target.closest('.space-files')) return 'files';
}

export function filterSpaceFolderRows(
  items: readonly TreeViewItem[],
  matches: (name: string) => boolean,
): TreeViewItem[] {
  const result: TreeViewItem[] = [];
  for (const item of items) {
    const children = item.children && filterSpaceFolderRows(item.children, matches);
    if (children?.length || matches(item.label))
      result.push(children ? { ...item, children } : item);
  }
  return result;
}

export function useSpaceSearch(
  model: SpacePageModel,
  send: (edit: QueryEdit) => Promise<{ ok?: boolean }>,
) {
  type Draft = QueryEdit & { page: string; folder: string };
  const pending = useRef<Draft | undefined>(undefined);
  const [draft, setDraft] = useState<Draft>();
  const { content } = model;
  const folder = content.view.folder;
  const inScope = (value?: Draft) => value?.page === model.id && value.folder === folder;
  const shown = draft && inScope(draft) ? draft : content;

  // A slower acknowledgement of "i" must not replace the local draft "in".
  useLayoutEffect(() => {
    const edit = pending.current;
    if (
      edit &&
      (edit.page !== model.id || edit.folder !== folder || edit.queryEditId === content.queryEditId)
    ) {
      pending.current = undefined;
      setDraft(undefined);
    }
  }, [model.id, folder, content.queryEditId]);

  const change = (query: string, queryPane?: SpaceSearchPane) => {
    const edit = { query, queryPane, queryEditId: crypto.randomUUID() };
    const next = { ...edit, page: model.id, folder };
    pending.current = next;
    setDraft(next);
    void send(edit).then((reply) => {
      if (!reply.ok && pending.current === next) {
        pending.current = undefined;
        setDraft(undefined);
      }
    });
  };

  const handleKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.ctrlKey || event.altKey || event.metaKey || !(event.target instanceof HTMLElement))
      return false;
    const pane = searchPane(event.target);
    if (!pane) return false;
    const edit = pending.current;
    const current = edit && inScope(edit) ? edit : content;
    const value = current.query;
    if (value && event.key === 'Escape') change('', current.queryPane);
    else if (value && event.key === 'Backspace') {
      const last = characters.segment(value).containing(value.length - 1)!;
      change(value.slice(0, last.index), current.queryPane);
    } else if (Array.from(event.key).length === 1 && (event.key !== ' ' || value)) {
      change(value + event.key, pane);
    } else return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  };
  return {
    query: shown.query,
    queryPane: shown.query ? shown.queryPane : undefined,
    change,
    handleKey,
  };
}
