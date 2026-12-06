import type { MarkdownIt } from 'markdown-it';
import type { MarkdownTableModel } from './markdown-table-model';

interface Gap {
  cell: HTMLTableCellElement;
  table: MarkdownTableModel;
  start: number;
  end: number;
}

function selectedGaps(article: HTMLElement, range: Range, tables: Map<number, MarkdownTableModel>) {
  const gaps: Gap[] = [];
  for (const row of article.querySelectorAll<HTMLTableRowElement>('tr[data-virtual-start]')) {
    if (!range.intersectsNode(row)) continue;
    const owner = row.closest<HTMLElement>('table[data-markdown-table]');
    const table = owner && tables.get(Number(owner.dataset.markdownTable));
    if (table)
      gaps.push({
        cell: row.cells[0],
        table,
        start: Number(row.dataset.virtualStart),
        end: Number(row.dataset.virtualEnd),
      });
  }
  return gaps;
}

function gapText({ table, start, end }: Gap) {
  return table.rows
    .slice(start, end)
    .map((row) => row.map((cell) => cell.text).join('\t'))
    .join('\n');
}

function gapHtml({ table, start, end }: Gap, parser: MarkdownIt) {
  return table.rows
    .slice(start, end)
    .map(
      (row) =>
        '<tr>' +
        row
          .map((cell, i) => {
            const align = table.aligns[i];
            const style = align ? ` style="text-align:${align}"` : '';
            return `<td${style}>${parser.renderer.renderInline(cell.tokens, parser.options, {})}</td>`;
          })
          .join('') +
        '</tr>',
    )
    .join('');
}

/** Preserve clipped native rich text and table structure when both endpoints are inside the table. */
function copyFragment(range: Range) {
  const doc = range.startContainer.ownerDocument!;
  const root = doc.createElement('div');
  let container: HTMLElement = root;
  const node = range.commonAncestorContainer;
  const common = node instanceof Element ? node : node.parentElement;
  if (common?.closest('table[data-markdown-table]')) {
    container = root.appendChild(doc.createElement('table'));
    const section = common.closest('tbody, thead');
    if (section) container = container.appendChild(doc.createElement(section.localName));
  }
  container.append(range.cloneContents());
  for (const hidden of root.querySelectorAll('[inert]')) hidden.remove();
  return root;
}

export function copyMarkdownTables(
  event: ClipboardEvent,
  article: HTMLElement,
  tables: Map<number, MarkdownTableModel>,
  parser: MarkdownIt,
) {
  const selection = article.ownerDocument.getSelection();
  if (!event.clipboardData || !selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  if (!article.contains(range.commonAncestorContainer)) return;
  const gaps = selectedGaps(article, range, tables);
  if (!gaps.length) return;

  // Let Chromium serialize the native selection, including partial inline text, blank lines and
  // cell separators. Mark each omitted interval only for this synchronous clipboard operation.
  const prefix = 'mdgap' + crypto.randomUUID() + '_';
  const markers = gaps.map((gap, i) =>
    gap.cell.appendChild(article.ownerDocument.createTextNode(prefix + i + 'x')),
  );
  try {
    const plain = selection.toString();
    const pattern = new RegExp(prefix + '(\\d+)x', 'g');
    const rich = copyFragment(range);
    for (const row of rich.querySelectorAll('tr[data-virtual-start]')) {
      row.replaceWith(article.ownerDocument.createComment(row.textContent ?? ''));
    }
    event.clipboardData.setData(
      'text/plain',
      plain.replace(pattern, (_, index: string) => gapText(gaps[Number(index)])),
    );
    const markup = new RegExp('<!--' + pattern.source + '-->', 'g');
    event.clipboardData.setData(
      'text/html',
      rich.innerHTML.replace(markup, (_, index: string) => gapHtml(gaps[Number(index)], parser)),
    );
    event.preventDefault();
  } finally {
    for (const marker of markers) marker.remove();
  }
}
