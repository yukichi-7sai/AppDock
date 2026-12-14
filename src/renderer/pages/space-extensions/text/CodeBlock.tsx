import './text-preview.css';
import {
  Fragment,
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import type { SpaceCodeHighlight } from '../../../../shared/space-code-highlight';
import type { SpaceCodeLanguage } from '../../../../shared/space-text-formats';
import { CodeTokens } from '../../../ui/code-editor/CodeTokens';
import { lineAtOffset } from '../../../ui/code-editor/line-position';
import { HighlightContext } from './highlight-context';

type Rows = { lines: string[]; colors?: SpaceCodeHighlight };
function CodeLine({
  line,
  runs,
  palette,
  index,
}: {
  line: string;
  runs?: number[];
  palette?: SpaceCodeHighlight['palette'];
  index: number;
}) {
  return (
    <span className="space-code-line" data-line={index + 1}>
      <CodeTokens line={line} runs={runs} palette={palette} />
    </span>
  );
}

const overscan = 5;

// The native selection layer already lays out the entire text. Measure just the
// line starts needed for a binary search, without creating a node for every line.
function wrappedLineTops(pre: HTMLPreElement, lines: string[]) {
  const text = pre.querySelector('code')!.firstChild!;
  const range = pre.ownerDocument.createRange();
  let offset = 0;
  const starts = lines.map((line) => {
    const start = offset;
    offset += line.length + 1;
    return start;
  });
  function y(index: number) {
    // A collapsed range has no rectangle on an empty line. Include its newline.
    range.setStart(text, starts[index]);
    range.setEnd(text, starts[index] + 1);
    return range.getBoundingClientRect().top;
  }
  const tops = new Map<number, number>();
  return {
    reset: () => tops.clear(),
    top(index: number) {
      if (!index) return 0;
      let top = tops.get(index);
      if (top === undefined) {
        top = index === lines.length - 1 && !lines[index]
          ? pre.querySelector('i')!.getBoundingClientRect().top -
            pre.getBoundingClientRect().top - parseFloat(getComputedStyle(pre).paddingTop)
          : y(index) - y(0);
        tops.set(index, top);
      }
      return top;
    },
  };
}

function CodeRows({
  source,
  lines,
  colors,
  numbered,
  wrap,
  style,
}: Rows & {
  source: string;
  numbered: boolean;
  wrap: boolean;
  style?: CSSProperties;
}) {
  const windowed = wrap || lines.length > 80;
  const raw = useRef<HTMLPreElement>(null);
  const anchor = useRef<{ lines: string[]; line: number; within: number }>(undefined);
  const [window, setWindow] = useState({ first: 0, end: 0, offset: 0 });
  useLayoutEffect(() => {
    const pre = raw.current!;
    const scroller = pre.closest<HTMLElement>('.space-text-preview');
    if (!scroller || (!numbered && !windowed)) return;
    const layout = wrap ? wrappedLineTops(pre, lines) : undefined;
    const measure = (restore = false) => {
      const rect = pre.getBoundingClientRect();
      const viewport = scroller.getBoundingClientRect();
      const css = getComputedStyle(pre);
      const top = parseFloat(css.paddingTop);
      const height = (rect.height - top - parseFloat(css.paddingBottom)) / lines.length;
      if (height <= 0) return;
      const lineTop = layout?.top ?? ((i: number) => i * height);
      const lineAt = layout
        ? (y: number) => lineAtOffset(lines.length, lineTop, y)
        : (y: number) => Math.floor(y / height);
      if (restore && anchor.current?.lines === lines) {
        const { line, within } = anchor.current;
        scroller.scrollTop = lineTop(line) + within;
      }
      const start = numbered ? scroller.scrollTop : viewport.top - rect.top;
      if (numbered) {
        const line = Math.min(lines.length - 1, lineAt(start));
        anchor.current = { lines, line, within: (start - lineTop(line)) % parseFloat(css.lineHeight) };
      }
      if (!windowed) return;
      const clamp = (n: number) => Math.max(0, Math.min(lines.length, n));
      const first = clamp(lineAt(start - top) - overscan);
      const end = clamp(lineAt(start + viewport.height - top) + 1 + overscan);
      const offset = lineTop(first);
      setWindow((old) =>
        old.first === first && old.end === end && old.offset === offset
          ? old
          : { first, end, offset },
      );
    };
    measure(true);
    const refresh = () => measure();
    const observer = new ResizeObserver(() => {
      layout?.reset();
      measure();
    });
    observer.observe(scroller);
    observer.observe(pre);
    // Wrapping prose above a fenced block may move it when the document resizes.
    const article = pre.closest('article');
    if (article) observer.observe(article);
    scroller.addEventListener('scroll', refresh, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', refresh);
    };
  }, [lines, numbered, wrap, windowed]);
  if (!windowed)
    return (
      <pre ref={raw} className="space-code-block" data-numbered={numbered || undefined} style={style}>
        <code>
          {lines.map((line, i) => (
            <Fragment key={i}>
              <CodeLine index={i} line={line} runs={colors?.lines[i]} palette={colors?.palette} />
              {i + 1 < lines.length ? '\n' : ''}
            </Fragment>
          ))}
        </code>
      </pre>
    );
  return (
    <div className="space-code-horizontal" style={style}>
      <div
        className="space-code-surface"
        data-numbered={numbered || undefined}
        data-wrap={wrap || undefined}
      >
        <pre className="space-code-block space-code-source" ref={raw}>
          <code>
            {source}
            <i aria-hidden="true" />
          </code>
        </pre>
        <pre
          className="space-code-block space-code-paint"
          aria-hidden="true"
          inert
          data-numbered={numbered || undefined}
          style={{ transform: `translateY(${window.offset}px)` }}
        >
          <code>
            {lines.slice(window.first, window.end).map((line, n) => {
              const i = window.first + n;
              return (
                <CodeLine
                  key={i}
                  index={i}
                  line={line}
                  runs={colors?.lines[i]}
                  palette={colors?.palette}
                />
              );
            })}
          </code>
        </pre>
      </div>
    </div>
  );
}

function CodeBlock({
  source,
  language,
  numbered = false,
  wrap = false,
  block = 0,
}: {
  source: string;
  language?: SpaceCodeLanguage;
  numbered?: boolean;
  wrap?: boolean;
  block?: number;
}) {
  const load = useContext(HighlightContext);
  const normalized = useMemo(() => source.replace(/\r\n?/g, '\n'), [source]);
  const lines = useMemo(() => normalized.split('\n'), [normalized]);
  const [result, setResult] = useState<{
    lines: string[];
    language: SpaceCodeLanguage;
    value: SpaceCodeHighlight;
  }>();
  useEffect(() => {
    if (!language || !load) return;
    const controller = new AbortController();
    void load(normalized, language, block, lines, controller.signal)
      .then((value) => {
        if (value && !controller.signal.aborted) setResult({ lines, language, value });
      })
      .catch(() => {
        /* Keep the readable source if highlighting is unavailable. */
      });
    return () => controller.abort();
  }, [normalized, language, block, lines, load]);
  const colors = result?.lines === lines && result.language === language ? result.value : undefined;
  const style = numbered
    ? ({ '--space-line-number-width': String(lines.length).length + 'ch' } as CSSProperties)
    : undefined;
  return (
    <CodeRows
      source={normalized}
      lines={lines}
      colors={colors}
      numbered={numbered}
      wrap={wrap}
      style={style}
    />
  );
}

export default memo(CodeBlock);
