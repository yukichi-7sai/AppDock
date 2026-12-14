import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
  type TextareaHTMLAttributes,
} from 'react';
import type { SpaceCodeHighlight } from '../../../shared/space-code-highlight';
import type { SpaceCodeLanguage } from '../../../shared/space-text-formats';
import { CodeHighlightWorker } from './highlight-client';
import { CodeTokens } from './CodeTokens';
import { lineAtOffset } from './line-position';
import './code-editor.css';

function useCodeColors(source: string, language?: SpaceCodeLanguage) {
  const [worker] = useState(() => new CodeHighlightWorker());
  const running = useRef<Promise<SpaceCodeHighlight | undefined>>(undefined);
  const [result, setResult] = useState<{
    source: string;
    language: SpaceCodeLanguage;
    colors: SpaceCodeHighlight;
  }>();
  useEffect(() => () => worker.dispose(), [worker]);
  useEffect(() => {
    if (!language) return;
    let current = true;
    // Keep the grammar warm. While one revision is being parsed, only the latest
    // waiting edit should start another job.
    async function paint(lang: SpaceCodeLanguage) {
      await running.current;
      if (!current) return;
      const job = worker.run(source, lang).catch(() => undefined);
      running.current = job;
      const colors = await job;
      running.current = undefined;
      if (current && colors) setResult({ source, language: lang, colors });
    }
    void paint(language);
    return () => {
      current = false;
    };
  }, [source, language, worker]);
  return result?.source === source && result.language === language ? result.colors : undefined;
}

/** The drawing has one child per logical line, even when the input soft-wraps. */
export function codeEditorLines(input: HTMLTextAreaElement) {
  const rows = input.previousElementSibling!.children;
  const first = rows[0].getBoundingClientRect().top;
  const top = (i: number) => rows[i].getBoundingClientRect().top - first;
  return {
    lineAt: (y: number) => lineAtOffset(rows.length, top, y),
    top: (line: number) => top(Math.min(line, rows.length - 1)),
  };
}

type EditorProps = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'value' | 'defaultValue' | 'wrap'
> & {
  value: string;
  language?: SpaceCodeLanguage;
  wrap?: 'soft' | 'off';
  inputRef?: Ref<HTMLTextAreaElement>;
};

/** The caller owns the text and its save policy. Only the native input handles editing. */
export function CodeEditor({
  value,
  language,
  wrap = 'soft',
  inputRef,
  onScroll,
  onCompositionStart,
  onCompositionEnd,
  ...props
}: EditorProps) {
  const source = useMemo(() => value.replace(/\r\n?/g, '\n'), [value]);
  const colors = useCodeColors(source, language);
  const lines = useMemo(() => source.split('\n'), [source]);
  const [composing, setComposing] = useState(false);
  const drawing = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(inputRef, () => input.current!, []);
  function syncScroll() {
    if (!drawing.current || !input.current) return;
    drawing.current.scrollTop = input.current.scrollTop;
    drawing.current.scrollLeft = input.current.scrollLeft;
  }
  useLayoutEffect(syncScroll, [lines, colors, wrap]);
  return (
    <div
      className="code-editor"
      data-nowrap={wrap === 'off' || undefined}
      data-painted={(!!colors && !composing) || undefined}
      style={{ '--code-editor-digits': String(lines.length).length + 'ch' } as CSSProperties}
    >
      <div className="code-editor-drawing" aria-hidden="true" inert ref={drawing}>
        {lines.map((line, i) => (
          <div className="code-editor-line" key={i} data-line={i + 1}>
            <CodeTokens line={line} runs={colors?.lines[i]} palette={colors?.palette} />
          </div>
        ))}
      </div>
      <textarea
        {...props}
        ref={input}
        value={source}
        wrap={wrap}
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        onScroll={(event) => {
          syncScroll();
          onScroll?.(event);
        }}
        onCompositionStart={(event) => {
          setComposing(true);
          onCompositionStart?.(event);
        }}
        onCompositionEnd={(event) => {
          setComposing(false);
          onCompositionEnd?.(event);
        }}
      />
    </div>
  );
}
