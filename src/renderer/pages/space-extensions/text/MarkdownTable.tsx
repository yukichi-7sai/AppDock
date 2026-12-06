import type { ReactNode, RefObject } from 'react';
import { VirtualTableBody } from '../../../settings-ui/VirtualTableBody';
import type { MarkdownCell, MarkdownTableModel } from './markdown-table-model';

interface Props {
  id: number;
  table: MarkdownTableModel;
  viewport: RefObject<HTMLElement | null>;
  renderCell(cell: MarkdownCell): ReactNode;
}

export default function MarkdownTable({ id, table, viewport, renderCell }: Props) {
  const total = table.widths.reduce((sum, width) => sum + width, 0);
  // Reserve room for short values before distributing space for wrapping text.
  const minimums = table.widths.map((width) => Math.min(width, 10));
  const minimumTotal = minimums.reduce((sum, width) => sum + width, 0);
  function columnWidth(width: number, column: number) {
    const minimum = minimums[column];
    if (width === minimum) return `${minimum}ch`;
    const share = (width - minimum) / (total - minimumTotal);
    return `calc(${100 * share}% + ${minimum - minimumTotal * share}ch)`;
  }
  function cells(row: MarkdownCell[], Tag: 'th' | 'td') {
    return row.map((cell, i) => (
      <Tag key={i} scope={Tag === 'th' ? 'col' : undefined} style={{ textAlign: table.aligns[i] }}>
        {renderCell(cell)}
      </Tag>
    ));
  }
  return (
    <table
      data-markdown-table={id}
      aria-rowcount={table.rows.length + 1}
      style={{
        tableLayout: 'fixed',
        width: `min(100%, ${total}ch)`,
        minWidth: `${minimumTotal}ch`,
      }}
    >
      <colgroup>
        {table.widths.map((width, i) => (
          <col key={i} style={{ width: columnWidth(width, i) }} />
        ))}
      </colgroup>
      <thead>
        <tr aria-rowindex={1}>{cells(table.head, 'th')}</tr>
      </thead>
      <VirtualTableBody
        enabled
        count={table.rows.length}
        columns={table.head.length}
        scrollContainer={viewport}
        estimatedRowHeight={30}
        preserveTextSelection
        tabRows={table.tabRows}
      >
        {(index) => <tr>{cells(table.rows[index], 'td')}</tr>}
      </VirtualTableBody>
    </table>
  );
}
