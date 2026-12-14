import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { spaceLocationId, type SpaceEntry } from '../../../shared/space';
import type { SpaceCodeLanguage } from '../../../shared/space-text-formats';
import { createOperationFeedback } from '../../operation-feedback/operation-feedback';
import { CodeEditor, codeEditorLines } from '../../ui/code-editor/CodeEditor';
import { SpacePaneToolbarButton } from '../SpacePaneToolbar';
import { reference, type ModuleContext } from './types';

export interface TextDocument {
  text: string;
  token?: string;
  editToken?: string;
}

export async function readTextDocument(ctx: ModuleContext, entry: SpaceEntry) {
  const result = await ctx
    .call({ operation: 'read', entry: reference(entry) }, true)
    .catch(() => undefined);
  return typeof result?.text === 'string'
    ? { text: result.text, token: result.token, editToken: result.editToken }
    : null;
}

interface DraftDocument {
  original: string;
  text: string;
  editToken: string;
}

interface EditorState {
  preview?: TextDocument | null;
  document?: DraftDocument;
  editing?: boolean;
  saving?: boolean;
  conflict?: boolean;
  error?: string;
}

export const isDraftDirty = (document?: DraftDocument) =>
  !!document && document.text !== document.original;

function startDraft(preview?: TextDocument | null): DraftDocument | undefined {
  if (!preview?.editToken) return;
  const text = preview.text.replace(/\r\n?/g, '\n');
  return { original: text, text, editToken: preview.editToken };
}

class TextEditorDraft {
  private state: EditorState = {};
  private listeners = new Set<() => void>();
  private supersededGeneration?: string;
  private focusPreview = false;
  private scroll = { top: 0, left: 0 };

  constructor(private release: () => void) {}

  get = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      this.releaseWhenUnused();
    };
  };

  rememberScroll(element: HTMLElement) {
    this.scroll = { top: element.scrollTop, left: element.scrollLeft };
  }

  showPreview(element: HTMLElement) {
    element.scrollTo(this.scroll);
    if (this.focusPreview) {
      this.focusPreview = false;
      element.focus({ preventScroll: true });
    }
  }

  focusInput(input: HTMLTextAreaElement) {
    const row = codeEditorLines(input).lineAt(this.scroll.top);
    const offset = input.value
      .split('\n')
      .slice(0, row)
      .reduce((start, line) => start + line.length + 1, 0);
    input.focus({ preventScroll: true });
    input.setSelectionRange(offset, offset);
    input.scrollTo(this.scroll);
  }

  private releaseWhenUnused() {
    if (this.listeners.size) return;
    queueMicrotask(() => {
      if (this.listeners.size) return;
      if (!isDraftDirty(this.state.document) && !this.state.saving) this.release();
      else if (this.state.editing) this.state = { ...this.state, editing: false };
    });
  }

  private set(state: EditorState) {
    this.state = state;
    for (const listener of this.listeners) listener();
    this.releaseWhenUnused();
  }

  async load(ctx: ModuleContext, entry: SpaceEntry, signal: AbortSignal) {
    if (this.state.saving || this.supersededGeneration === entry.generation) return;
    this.supersededGeneration = undefined;
    const preview = await readTextDocument(ctx, entry);
    if (signal.aborted || this.state.saving) return;

    const previous = this.state;
    const document = isDraftDirty(previous.document)
      ? previous.document
      : previous.editing
        ? startDraft(preview)
        : undefined;
    const conflict = !!(document && preview?.editToken && document.editToken !== preview.editToken);
    const error = document
      ? conflict
        ? ctx.t('space.textEditor.conflict')
        : !preview?.editToken
          ? ctx.t(preview ? 'space.textEditor.readOnly' : 'space.textEditor.readFailed')
          : previous.conflict
            ? undefined
            : previous.error
      : undefined;
    this.set({ preview, document, editing: previous.editing && !!document, conflict, error });
  }

  edit() {
    if (this.state.saving) return;
    const document = this.state.document ?? startDraft(this.state.preview);
    if (document) this.set({ ...this.state, document, editing: true });
  }

  change(text: string) {
    const { document, preview, saving, conflict } = this.state;
    if (!document || !preview?.editToken || saving) return;
    this.set({
      ...this.state,
      document: { ...document, text },
      error: conflict ? this.state.error : undefined,
    });
  }

  private finish(preview: TextDocument | null | undefined, source: HTMLElement) {
    this.focusPreview =
      source instanceof HTMLTextAreaElement && source === source.ownerDocument.activeElement;
    this.set({ preview });
  }

  actionDisabled(busy: boolean) {
    const { preview, document, editing, saving, conflict } = this.state;
    if (saving || busy) return true;
    return editing
      ? isDraftDirty(document) && (!preview?.editToken || !!conflict)
      : !preview?.editToken && !document;
  }

  async finishEditing(ctx: ModuleContext, entry: SpaceEntry, source: HTMLElement) {
    const { document, editing, preview } = this.state;
    if (!editing || !document || this.actionDisabled(ctx.model.content.busy)) return;
    if (!isDraftDirty(document)) {
      this.finish(preview, source);
      return;
    }
    const feedback = pageFeedback(ctx).capture({ anchor: source });
    this.set({ ...this.state, saving: true, error: undefined });
    const result = await ctx
      .call(
        {
          operation: 'save',
          entry: reference(entry),
          token: document.editToken,
          input: document.text,
        },
        true,
        source,
      )
      .catch(() => undefined);
    if (!result?.ok || typeof result.editToken !== 'string') {
      this.set({
        ...this.state,
        saving: false,
        conflict: result?.conflict === true,
        error: result?.error ?? ctx.t('space.textEditor.saveFailed'),
      });
      return;
    }

    this.supersededGeneration = entry.generation;
    this.finish({ text: document.text, editToken: result.editToken }, source);
    feedback({ message: ctx.t('space.textEditor.saved') });
  }
}

// The toolbar and the file body share the draft. Only changed files keep a draft when left.
const drafts = new WeakMap<ModuleContext['root'], Map<string, TextEditorDraft>>();
export function draftFor(ctx: ModuleContext, entry: SpaceEntry) {
  let page = drafts.get(ctx.root);
  if (!page) {
    page = new Map();
    drafts.set(ctx.root, page);
  }
  const key = JSON.stringify([ctx.model.id, spaceLocationId(entry)]);
  const existing = page.get(key);
  if (existing) return existing;
  const draft = new TextEditorDraft(() => page.delete(key));
  page.set(key, draft);
  return draft;
}

const receipts = new WeakMap<ModuleContext['root'], ReturnType<typeof createOperationFeedback>>();
function pageFeedback(ctx: ModuleContext) {
  const existing = receipts.get(ctx.root);
  if (existing) return existing;
  const feedback = createOperationFeedback(() => {
    const element = ctx.root.current;
    if (element) return { element, key: ctx.model.id };
  });
  receipts.set(ctx.root, feedback);
  return feedback;
}

export function EditorToolbar({ ctx, entry }: { ctx: ModuleContext; entry: SpaceEntry }) {
  const draft = draftFor(ctx, entry);
  const { editing, document } = useSyncExternalStore(draft.subscribe, draft.get);
  const wrap = !!ctx.model.content.view.codePreviewWrap;
  const label = editing
    ? isDraftDirty(document)
      ? 'space.textEditor.saveReturn'
      : 'space.textEditor.return'
    : 'space.textEditor.edit';
  return (
    <>
      <SpacePaneToolbarButton
        icon={editing ? 'save' : 'edit'}
        label={ctx.t(label)}
        aria-keyshortcuts={editing ? 'Control+S' : undefined}
        aria-disabled={draft.actionDisabled(ctx.model.content.busy)}
        onClick={(event) => {
          if (draft.actionDisabled(ctx.model.content.busy)) return;
          if (editing) void draft.finishEditing(ctx, entry, event.currentTarget);
          else draft.edit();
        }}
      />
      <SpacePaneToolbarButton
        icon="wrap-text"
        label={ctx.t('space.textEditor.wrap')}
        aria-pressed={wrap}
        disabled={ctx.model.content.busy}
        onClick={() => void ctx.view({ codePreviewWrap: !wrap })}
      />
    </>
  );
}

export function EditorInput({
  ctx,
  entry,
  draft,
  document,
  language,
  readOnly,
  statusId,
  panelId,
}: {
  ctx: ModuleContext;
  entry: SpaceEntry;
  draft: TextEditorDraft;
  document: DraftDocument;
  language?: SpaceCodeLanguage;
  readOnly: boolean;
  statusId: string;
  panelId: string;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const wrap = !!ctx.model.content.view.codePreviewWrap;
  const anchor = useRef<{ line: number; within: number }>(undefined);
  useLayoutEffect(() => {
    if (input.current) draft.focusInput(input.current);
  }, [draft]);
  useLayoutEffect(() => {
    if (!input.current || !anchor.current) return;
    const { line, within } = anchor.current;
    input.current.scrollTop = codeEditorLines(input.current).top(line) + within;
  }, [wrap]);

  return (
    <CodeEditor
      id={panelId}
      inputRef={input}
      value={document.text}
      language={language}
      wrap={wrap ? 'soft' : 'off'}
      aria-label={ctx.t('space.textEditor.body', { name: entry.name })}
      aria-describedby={statusId}
      readOnly={readOnly}
      onScroll={({ currentTarget }) => {
        draft.rememberScroll(currentTarget);
        const rows = codeEditorLines(currentTarget);
        const line = rows.lineAt(currentTarget.scrollTop);
        const height = parseFloat(getComputedStyle(currentTarget).lineHeight);
        anchor.current = { line, within: (currentTarget.scrollTop - rows.top(line)) % height };
      }}
      onChange={(event) => draft.change(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          !event.shiftKey &&
          !event.nativeEvent.isComposing &&
          event.nativeEvent.keyCode !== 229 &&
          event.key.toLowerCase() === 's'
        ) {
          event.preventDefault();
          event.stopPropagation();
          void draft.finishEditing(ctx, entry, event.currentTarget);
        }
      }}
    />
  );
}
