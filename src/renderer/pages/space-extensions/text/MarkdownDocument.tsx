import MarkdownIt, { type Token } from 'markdown-it';
import {
  createElement,
  Fragment,
  useEffect,
  useMemo,
  useRef,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { spaceCodeLanguage } from '../../../../shared/space-text-formats';
import CodeBlock from './CodeBlock';
import MarkdownTable from './MarkdownTable';
import {
  markdownWebLink,
  readLargeMarkdownTable,
  type MarkdownTableModel,
} from './markdown-table-model';
import { copyMarkdownTables } from './markdown-table-copy';

const parser = new MarkdownIt({ html: false });
// Clipboard rows use the same image and external link policy as the displayed cells.
parser.renderer.rules.image = (tokens, i) => parser.utils.escapeHtml(tokens[i].content);
parser.renderer.rules.link_open = (tokens, i) => {
  const token = tokens[i];
  const url = markdownWebLink(token);
  if (!url) return '<a>';
  const title = token.attrGet('title');
  const attribute = title ? ` title="${parser.utils.escapeHtml(String(title))}"` : '';
  return `<a href="${parser.utils.escapeHtml(url.href)}"${attribute}>`;
};
const documentTags = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'strong',
  'em',
  's',
]);
type OpenLink = (url: string) => void;

function container(token: Token, children: ReactNode[], key: number, openLink: OpenLink) {
  if (token.hidden) return <Fragment key={key}>{children}</Fragment>;
  if (token.type === 'link_open') {
    const url = markdownWebLink(token);
    if (!url) return <Fragment key={key}>{children}</Fragment>;
    const activate = (event: MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
      if (event.isTrusted && (event.button === 0 || event.button === 1)) openLink(url.href);
    };
    return (
      <a
        key={key}
        href={url.href}
        title={token.attrGet('title')?.toString()}
        onClick={activate}
        onAuxClick={activate}
      >
        {children}
      </a>
    );
  }
  if (!documentTags.has(token.tag)) return <Fragment key={key}>{children}</Fragment>;
  const props: { key: number; start?: number; style?: { textAlign: 'left' | 'center' | 'right' } } =
    { key };
  if (token.tag === 'ol' && token.attrGet('start') !== null)
    props.start = Number(token.attrGet('start'));
  if (token.tag === 'td' || token.tag === 'th') {
    const align = String(token.attrGet('style')).replace('text-align:', '');
    if (align === 'left' || align === 'center' || align === 'right')
      props.style = { textAlign: align };
  }
  return createElement(token.tag, props, children);
}

function renderTokens(
  tokens: Token[],
  openLink: OpenLink,
  document?: {
    tables: Map<number, MarkdownTableModel>;
    viewport: RefObject<HTMLElement | null>;
  },
): ReactNode[] {
  const root: ReactNode[] = [];
  const stack: { token: Token; children: ReactNode[]; key: number }[] = [];
  for (let key = 0; key < tokens.length; key++) {
    const token = tokens[key];
    if (document && token.type === 'table_open') {
      const table = readLargeMarkdownTable(tokens, key);
      if (table) {
        document.tables.set(key, table);
        (stack.at(-1)?.children ?? root).push(
          <MarkdownTable
            key={key}
            id={key}
            table={table}
            viewport={document.viewport}
            renderCell={(cell) => renderTokens(cell.tokens, openLink)}
          />,
        );
        key = table.end;
        continue;
      }
    }
    if (token.nesting === 1) {
      stack.push({ token, children: [], key });
      continue;
    }
    if (token.nesting === -1) {
      const frame = stack.pop();
      if (frame)
        (stack.at(-1)?.children ?? root).push(
          container(frame.token, frame.children, frame.key, openLink),
        );
      continue;
    }
    const children = stack.at(-1)?.children ?? root;
    switch (token.type) {
      case 'inline':
        children.push(
          <Fragment key={key}>{renderTokens(token.children ?? [], openLink)}</Fragment>,
        );
        break;
      case 'text':
        children.push(token.content);
        break;
      case 'code_inline':
        children.push(<code key={key}>{token.content}</code>);
        break;
      case 'code_block':
      case 'fence':
        children.push(
          <CodeBlock
            key={key}
            block={token.map?.[0] ?? key}
            source={token.content.replace(/\n$/, '')}
            language={spaceCodeLanguage(token.info.trim().split(/\s+/)[0])}
          />,
        );
        break;
      case 'hardbreak':
        children.push(<br key={key} />);
        break;
      case 'softbreak':
        children.push('\n');
        break;
      case 'hr':
        children.push(<hr key={key} />);
        break;
      case 'image':
        children.push(token.content);
        break;
      default:
        children.push(token.content);
    }
  }
  return root;
}

export default function MarkdownDocument({
  source,
  openLink,
  viewport,
}: {
  source: string;
  openLink: OpenLink;
  viewport: RefObject<HTMLElement | null>;
}) {
  const article = useRef<HTMLElement>(null);
  const { content, tables } = useMemo(() => {
    const tables = new Map<number, MarkdownTableModel>();
    const content = renderTokens(parser.parse(source, {}), openLink, { tables, viewport });
    return { content, tables };
  }, [source, openLink, viewport]);
  useEffect(() => {
    const element = article.current;
    if (!element || !tables.size) return;
    const copy = (event: ClipboardEvent) => copyMarkdownTables(event, element, tables, parser);
    element.ownerDocument.addEventListener('copy', copy);
    return () => element.ownerDocument.removeEventListener('copy', copy);
  }, [tables]);
  return (
    <article ref={article} className="space-markdown-document">
      {content}
    </article>
  );
}
