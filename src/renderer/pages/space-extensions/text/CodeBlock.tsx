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
function WindowedCode({
  source,
  lines,
  colors,
  numbered,
  style,
}: Rows & {
  source: string;
  numbered: boolean;
  style?: CSSProperties;
}) {
  const raw = useRef<HTMLPreElement>(null);
  const [window, setWindow] = useState({ first: 0, end: 0, offset: 0 });
  useLayoutEffect(() => {
    const pre = raw.current!;
    const scroller = pre.closest('.space-text-preview');
    if (!scroller) return;
    function measure() {
      const rect = pre.getBoundingClientRect();
      const viewport = scroller!.getBoundingClientRect();
      const css = getComputedStyle(pre);
      const top = parseFloat(css.paddingTop);
      const height = (rect.height - top - parseFloat(css.paddingBottom)) / lines.length;
      if (height <= 0) return;
      const clamp = (n: number) => Math.max(0, Math.min(lines.length, n));
      const first = clamp(Math.floor((viewport.top - rect.top - top) / height) - overscan);
      const end = clamp(Math.ceil((viewport.bottom - rect.top - top) / height) + overscan);
      const offset = first * height;
      setWindow((old) =>
        old.first === first && old.end === end && old.offset === offset
          ? old
          : { first, end, offset },
      );
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    observer.observe(pre);
    // Wrapping prose above a fenced block may move it when the document resizes.
    const article = pre.closest('article');
    if (article) observer.observe(article);
    scroller.addEventListener('scroll', measure, { passive: true });
    return () => {
      observer.disconnect();
      scroller.removeEventListener('scroll', measure);
    };
  }, [lines]);
  return (
    <div className="space-code-horizontal" style={style}>
      <div className="space-code-surface" data-numbered={numbered || undefined}>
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
  block = 0,
}: {
  source: string;
  language?: SpaceCodeLanguage;
  numbered?: boolean;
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
  if (lines.length > 80)
    return (
      <WindowedCode
        source={normalized}
        lines={lines}
        colors={colors}
        numbered={numbered}
        style={style}
      />
    );
  return (
    <pre className="space-code-block" data-numbered={numbered || undefined} style={style}>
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
}

export default memo(CodeBlock);
