import type { Token } from 'markdown-it';

export type MarkdownCell = { tokens: Token[]; text: string };
export type MarkdownTableModel = {
  head: MarkdownCell[];
  rows: MarkdownCell[][];
  aligns: ('left' | 'center' | 'right' | undefined)[];
  widths: number[];
  tabRows: number[];
  end: number;
};

export function markdownWebLink(token: Token) {
  const href = token.attrGet('href');
  const url = typeof href === 'string' && URL.parse(href);
  return url &&
    (url.protocol === 'https:' || url.protocol === 'http:') &&
    !url.username &&
    !url.password
    ? url
    : undefined;
}

function cellText(tokens: Token[]) {
  return tokens
    .map((token) =>
      token.type === 'softbreak' || token.type === 'hardbreak'
        ? ' '
        : token.nesting
          ? ''
          : token.content,
    )
    .join('')
    .replace(/[\t\n\r\f ]+/g, ' ')
    .trim();
}

const ordinaryTableRows = 100;
// The document's maximum width is 78ch. A longer cell wraps within its share.
const documentWidth = 78;
function columnWeight(text: string) {
  let width = 3; // Allow for inline padding and the collapsed border.
  for (const character of text) {
    width += character.codePointAt(0)! < 256 ? 1 : 2;
    if (width >= documentWidth) return documentWidth;
  }
  return width;
}

export function readLargeMarkdownTable(
  tokens: Token[],
  start: number,
): MarkdownTableModel | undefined {
  const span = tokens[start].map;
  if (span && span[1] - span[0] <= ordinaryTableRows + 2) return;
  const table: MarkdownTableModel = {
    head: [],
    rows: [],
    aligns: [],
    widths: [],
    tabRows: [],
    end: start,
  };
  let body = false;
  let row = table.head;
  let hasLink = false;
  for (let i = start + 1; i < tokens.length; i++) {
    const token = tokens[i];
    switch (token.type) {
      case 'tbody_open':
        body = true;
        break;
      case 'tr_open':
        row = body ? [] : table.head;
        hasLink = false;
        break;
      case 'th_open': {
        const align = token.attrGet('style')?.toString().replace('text-align:', '');
        table.aligns.push(
          align === 'center' || align === 'right' || align === 'left' ? align : undefined,
        );
        break;
      }
      case 'inline': {
        const content = token.children ?? [];
        const text = cellText(content);
        const column = row.length;
        table.widths[column] = Math.max(table.widths[column] ?? 0, columnWeight(text));
        hasLink ||= content.some((part) => part.type === 'link_open' && markdownWebLink(part));
        row.push({ tokens: content, text });
        break;
      }
      case 'tr_close':
        if (body) {
          if (hasLink) table.tabRows.push(table.rows.length);
          table.rows.push(row);
        }
        break;
      case 'table_close':
        table.end = i;
        return table.rows.length > ordinaryTableRows ? table : undefined;
    }
  }
}
