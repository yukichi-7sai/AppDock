import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { spaceLocationId, type SpaceEntry } from '../../../shared/space';
import { spaceFileSuffix } from '../../../shared/space-extensions';
import { spaceCodeLanguage } from '../../../shared/space-text-formats';
import { SpacePreviewPreparing } from '../SpacePreviewStatus';
import { CodeHighlightWorker, highlightBuild } from '../../ui/code-editor/highlight-client';
import { HighlightContext, type LoadHighlight } from './text/highlight-context';
import {
  draftFor,
  EditorInput,
  EditorToolbar,
  isDraftDirty,
  readTextDocument,
  type TextDocument,
} from './text-editor';
import { reference, type ModuleContext, type SpaceModuleUI } from './types';

const CodeBlock = lazy(() => import('./text/CodeBlock'));
const MarkdownDocument = lazy(() => import('./text/MarkdownDocument'));

interface TextPaneProps {
  ctx: ModuleContext;
  entry: SpaceEntry;
  panelId: string;
  worker: CodeHighlightWorker;
}

function TextView({
  ctx,
  entry,
  panelId,
  worker,
  document,
  draft,
}: TextPaneProps & {
  document?: TextDocument | null;
  draft?: ReturnType<typeof draftFor>;
}) {
  const current = useRef(ctx);
  const viewport = useRef<HTMLElement>(null);
  current.current = ctx;
  const ready = !!document;
  useLayoutEffect(() => {
    if (ready && viewport.current) draft?.showPreview(viewport.current);
  }, [draft, ready]);
  const token = document?.token;
  const loadHighlight = useCallback<LoadHighlight>(
    async (source, language, block, lines, signal) => {
      const request = { token, entry: reference(entry) };
      const input = { build: highlightBuild, language, block };
      if (token) {
        const cached = await current.current
          .call({ ...request, operation: 'highlight-get', input }, true)
          .catch(() => undefined);
        const value = cached?.highlight;
        if (
          value?.lines.length === lines.length &&
          value.lines.every((runs, index) => (runs.at(-2) ?? 0) === lines[index].length)
        )
          return value;
      }
      if (signal.aborted) return;
      const value = await worker.run(source, language, signal);
      if (value && token && !signal.aborted) {
        void current.current
          .call({ ...request, operation: 'highlight-store', input: { ...input, value } }, true)
          .catch(() => undefined);
      }
      return value;
    },
    [worker, token, entry.rootId, entry.key, entry.generation],
  );
  const openLink = useCallback(
    (url: string) => {
      void current.current.call({
        operation: 'open-external',
        entry: reference(entry),
        input: url,
      });
    },
    [entry.rootId, entry.key, entry.generation],
  );
  if (document === undefined) return <SpacePreviewPreparing />;
  if (document === null) return <span role="status">{ctx.t('space.error.preview')}</span>;
  return (
    <section
      className={draft ? 'space-text-preview space-code-view' : 'space-text-preview'}
      ref={viewport}
      id={panelId}
      tabIndex={0}
      aria-label={entry.name}
      data-appdock-selectable-text=""
      onScroll={draft && ((event) => draft.rememberScroll(event.currentTarget))}
      onKeyDown={(event) => {
        if (
          !(event.ctrlKey || event.metaKey) ||
          event.altKey ||
          event.shiftKey ||
          event.key.toLowerCase() !== 'a'
        )
          return;
        const content = event.currentTarget.querySelector(
          '.space-markdown-document, .space-code-source code, .space-code-block code',
        );
        const selection = window.getSelection();
        if (!content || !selection) return;
        event.preventDefault();
        const range = content.ownerDocument.createRange();
        range.selectNodeContents(content);
        selection.removeAllRanges();
        selection.addRange(range);
      }}
    >
      <HighlightContext.Provider value={loadHighlight}>
        <Suspense fallback={<SpacePreviewPreparing />}>
          {ctx.module.id === 'markdown-preview' ? (
            <MarkdownDocument source={document.text} openLink={openLink} viewport={viewport} />
          ) : (
            <CodeBlock
              source={document.text}
              language={spaceCodeLanguage(spaceFileSuffix(entry.name))}
              wrap={ctx.model.content.view.codePreviewWrap}
              numbered
            />
          )}
        </Suspense>
      </HighlightContext.Provider>
    </section>
  );
}

function MarkdownPane(props: TextPaneProps) {
  const { ctx, entry } = props;
  const current = useRef({ ctx, entry });
  current.current = { ctx, entry };
  const [document, setDocument] = useState<TextDocument | null>();
  useEffect(() => {
    let selected = true;
    void readTextDocument(current.current.ctx, current.current.entry).then((document) => {
      if (selected) setDocument(document);
    });
    return () => {
      selected = false;
    };
  }, [entry.generation, ctx.module.lease]);
  return <TextView {...props} document={document} />;
}

function CodePane(props: TextPaneProps) {
  const { ctx, entry, panelId } = props;
  const draft = draftFor(ctx, entry);
  const state = useSyncExternalStore(draft.subscribe, draft.get);
  const current = useRef({ ctx, entry });
  current.current = { ctx, entry };
  useEffect(() => {
    const controller = new AbortController();
    void draft.load(current.current.ctx, current.current.entry, controller.signal);
    return () => controller.abort();
  }, [draft, entry.generation, ctx.module.lease, state.saving]);
  const { document } = state;
  const status =
    state.error ?? (isDraftDirty(document) ? ctx.t('space.textEditor.dirty') : undefined);
  const statusId = panelId + '-text-editor-status';
  return (
    <div className="space-code-workspace">
      {state.editing && document ? (
        <EditorInput
          ctx={ctx}
          entry={entry}
          draft={draft}
          document={document}
          language={spaceCodeLanguage(spaceFileSuffix(entry.name))}
          readOnly={!!state.saving || !state.preview?.editToken}
          statusId={statusId}
          panelId={panelId}
        />
      ) : (
        <TextView {...props} document={state.preview} draft={draft} />
      )}
      <span className="space-text-editor-status" id={statusId} role="status">
        {status}
      </span>
    </div>
  );
}

function textUI(id: 'markdown-preview' | 'code-preview'): SpaceModuleUI {
  const code = id === 'code-preview';
  const Pane = code ? CodePane : MarkdownPane;
  return {
    id,
    resizeBottom: true,
    previewToolbar: code ? (ctx, entry) => <EditorToolbar ctx={ctx} entry={entry} /> : undefined,
    bottom: function TextPreview({ ctx, entry, panelId }) {
      const [worker] = useState(() => new CodeHighlightWorker());
      useEffect(() => () => worker.dispose(), [worker]);
      return (
        entry && (
          <Pane
            key={
              code
                ? spaceLocationId(entry)
                : JSON.stringify([spaceLocationId(entry), entry.generation])
            }
            ctx={ctx}
            entry={entry}
            panelId={panelId}
            worker={worker}
          />
        )
      );
    },
  };
}
export const markdownUI = textUI('markdown-preview');
export const codeUI = textUI('code-preview');
