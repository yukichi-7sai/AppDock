import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { hostText } from '../../../shared/i18n';
import { parseKeybindings } from '../../../shared/keybindings';
import { parseGestureBindings } from '../../../shared/gestures';
import { touchpadId } from '../../../shared/touchpad-gestures';
import {
  normalizeStackInput,
  parseStoredTriggerStacks,
  triggerStackKey,
  type TriggerStack,
  type TriggerStackKind,
  type GestureFileIssue,
} from '../../../shared/trigger-stacks';
import { watchDataFolder } from '../../core/storage/watch-data-folder';
import { readObservedFile } from '../../core/storage/file-reader';
import type { FileWatchAssistance } from '../../core/storage/file-watch-assistance';

const directories = {
  shortcuts: 'keyboard',
  gestures: 'mouse',
  'touchpad-gestures': 'touchpad',
} as const;
type Trigger = Pick<TriggerStack, 'kind' | 'input'>;
export type GestureFileChange = Trigger & {
  scope: 'gesture';
  before: string | null;
  after: string | null;
};
interface Document {
  bytes: Buffer;
  stack: TriggerStack;
}
const invalid = () => Error(hostText('settings.commandStacks.invalid'));
const filename = (input: string) =>
  input.replace(/[%"<>:|?*/\\]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()) +
  '.json';

function readTrigger(kind: TriggerStackKind, name: string): Trigger | undefined {
  if (!name.toLowerCase().endsWith('.json')) return;
  try {
    const input = normalizeStackInput(kind, decodeURIComponent(name.slice(0, -5)));
    if (filename(input).toLowerCase() === name.toLowerCase()) return { kind, input };
  } catch {
    // Explorer copies, sync conflict copies and backup names are not active triggers.
  }
}
function parseDocument(trigger: Trigger, bytes: Buffer, paste = false): Document {
  const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (
    !raw ||
    raw.version !== 1 ||
    (raw.blockOriginalInput !== undefined &&
      (typeof raw.blockOriginalInput !== 'boolean' || (!paste && trigger.kind !== 'shortcuts'))) ||
    Object.keys(raw).some(
      (k) => !['version', 'executionMode', 'entries', 'blockOriginalInput', 'enabled'].includes(k),
    )
  )
    throw invalid();
  const [stack] = parseStoredTriggerStacks({
    version: 1,
    items: [
      {
        kind: trigger.kind,
        input: trigger.input,
        executionMode: raw.executionMode,
        entries: raw.entries,
        enabled: raw.enabled,
        ...(trigger.kind === 'shortcuts' && raw.blockOriginalInput === false
          ? { blockOriginalInput: false }
          : {}),
      },
    ],
  });
  if (trigger.kind === 'shortcuts')
    stack.entries = parseKeybindings(
      stack.entries.map((row) => ({ ...row, key: trigger.input })),
    ).map(({ key: _key, ...row }) => row);
  else
    stack.entries = parseGestureBindings(
      stack.entries.map((row) => ({
        ...row,
        gesture: trigger.input,
        when: { ...row.when, processes: row.when.processes ?? [] },
      })),
      trigger.kind === 'touchpad-gestures' ? touchpadId : undefined,
    ).map(({ gesture: _gesture, ...row }) => row);
  return { bytes, stack };
}

/** Import only the contents. The destination filename always owns the trigger. */
export function gesturePasteContents(trigger: Trigger, bytes: Buffer) {
  try {
    const { enabled, executionMode, entries, blockOriginalInput } = parseDocument(trigger, bytes, true).stack;
    if (!entries.length && executionMode === 'inherit') throw invalid();
    return Buffer.from(
      JSON.stringify({ version: 1, enabled, executionMode, blockOriginalInput, entries }, null, 2) + '\n',
    );
  } catch {
    throw Error(hostText('gestureAssignments.invalidClipboardFile'));
  }
}

/** The filename owns the input. The flat input APIs still need distinct runtime row IDs. */
export class GestureFiles {
  readonly root: string;
  private documents = new Map<string, Document>();
  private observed?: Map<string, string>;
  private invalidFiles = new Map<string, GestureFileIssue>();
  private aliases = new Map<string, string>();
  stacks: TriggerStack[] = [];
  private cancelWatch?: () => void;

  constructor(data: string) {
    this.root = path.join(data, 'gestures');
  }
  createDirectories() {
    for (const kind of Object.keys(directories) as TriggerStackKind[]) this.directory(kind, true);
  }
  directory(kind: TriggerStackKind | 'all', create = false) {
    if (kind !== 'all' && !Object.hasOwn(directories, kind)) throw invalid();
    const directory = kind === 'all' ? this.root : path.join(this.root, directories[kind]);
    for (const dir of kind === 'all' ? [this.root] : [this.root, directory]) {
      const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
      if (stat && !stat.isDirectory()) throw invalid();
      if (!stat && create) fs.mkdirSync(dir, { recursive: true });
    }
    return directory;
  }
  file(trigger: Trigger) {
    const directory = this.directory(trigger.kind);
    if (normalizeStackInput(trigger.kind, trigger.input) !== trigger.input) throw invalid();
    const file = path.join(directory, filename(trigger.input));
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stat && !stat.isFile()) throw invalid();
    return file;
  }
  /** Keep a previous valid file while an external editor is writing invalid/incomplete JSON. */
  scan() {
    const next = new Map<string, Document>();
    const lastObserved = this.observed;
    const observed = new Map<string, string>();
    this.observed = undefined;
    const errors = new Map<string, GestureFileIssue>();
    const rootStat = fs.lstatSync(this.root, { throwIfNoEntry: false });
    if (rootStat && !rootStat.isDirectory()) throw invalid();
    for (const kind of Object.keys(directories) as TriggerStackKind[]) {
      const dir = path.join(this.root, directories[kind]);
      const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
      if (!stat) continue;
      if (!stat.isDirectory()) throw invalid();
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const trigger = readTrigger(kind, entry.name);
        if (!trigger) continue;
        const key = triggerStackKey(trigger);
        const previous = this.documents.get(key);
        let reason: GestureFileIssue['reason'] = 'unavailable';
        try {
          if (!entry.isFile()) throw invalid();
          const bytes = fs.readFileSync(this.file(trigger));
          const cached = previous?.bytes.equals(bytes) ? previous : undefined;
          const hash = cached && !this.invalidFiles.has(key) ? lastObserved?.get(key) : undefined;
          observed.set(key, hash ?? createHash('sha256').update(bytes).digest('hex'));
          reason = 'invalid';
          next.set(key, cached ?? parseDocument(trigger, bytes));
        } catch {
          errors.set(key, {
            ...trigger,
            file: ['gestures', directories[kind], entry.name].join('/'),
            reason,
          });
          if (previous) next.set(key, previous);
        }
      }
    }
    // Include incomplete JSON: it may later be repaired back to the last valid bytes.
    if (![...errors.values()].some((issue) => issue.reason === 'unavailable')) this.observed = observed;
    const issuesChanged = !isDeepStrictEqual(errors, this.invalidFiles);
    this.invalidFiles = errors;
    if (
      next.size === this.documents.size &&
      [...next].every(([key, doc]) => this.documents.get(key) === doc)
    )
      return { changed: false, issuesChanged };
    this.documents = next;
    const reserved = new Set<string>();
    const repeated = new Set<string>();
    for (const { stack } of next.values()) {
      for (const row of stack.entries) {
        const key = stack.kind + ':' + row.id;
        if (reserved.has(key)) repeated.add(key);
        reserved.add(key);
      }
    }
    this.aliases.clear();
    const projected = [...next.keys()].sort().map((key) => {
      const stack = next.get(key)!.stack;
      const entries = stack.entries.map((row) => {
        if (!repeated.has(stack.kind + ':' + row.id)) return row;
        let salt = 0;
        let id: string;
        do {
          id =
            'row.' +
            createHash('sha256')
              .update(JSON.stringify([key, row.id, salt++]))
              .digest('hex');
        } while (reserved.has(stack.kind + ':' + id));
        reserved.add(stack.kind + ':' + id);
        this.aliases.set(stack.kind + ':' + id, row.id);
        return { ...row, id };
      });
      return { ...stack, entries };
    });
    const changed = !isDeepStrictEqual(projected, this.stacks);
    this.stacks = projected;
    return { changed, issuesChanged };
  }
  get issues(): GestureFileIssue[] {
    return [...this.invalidFiles.values()];
  }
  assignmentBytes(trigger: Trigger) {
    const key = triggerStackKey(trigger);
    const issue = this.invalidFiles.get(key);
    if (issue) throw Error(hostText('services.gestureFiles.cannotSave', { file: issue.file }));
    return this.documents.get(key)?.bytes.toString('base64') ?? null;
  }
  /** Restore exact file bytes, including file-local row IDs shared by different triggers. */
  resetChanges(source: string, kinds: readonly TriggerStackKind[]): GestureFileChange[] {
    const defaults = new GestureFiles(source);
    if (!fs.statSync(defaults.root).isDirectory()) throw invalid();
    defaults.scan();
    const issue = [...defaults.issues, ...this.issues].find((item) => kinds.includes(item.kind));
    if (issue) throw Error(hostText('services.gestureFiles.cannotSave', { file: issue.file }));
    const changes: GestureFileChange[] = [];
    for (const key of new Set([...this.documents.keys(), ...defaults.documents.keys()])) {
      const current = this.documents.get(key);
      const original = defaults.documents.get(key);
      const { kind, input } = (original ?? current)!.stack;
      if (!kinds.includes(kind) || (current && original && current.bytes.equals(original.bytes)))
        continue;
      changes.push({
        scope: 'gesture',
        kind,
        input,
        before: current?.bytes.toString('base64') ?? null,
        after: original?.bytes.toString('base64') ?? null,
      });
    }
    return changes;
  }
  changes(stacks: TriggerStack[], seed = false): GestureFileChange[] {
    const current = new Map(this.stacks.map((stack) => [triggerStackKey(stack), stack]));
    const requested = new Map(stacks.map((stack) => [triggerStackKey(stack), stack]));
    const changes: GestureFileChange[] = [];
    for (const key of new Set([...requested.keys(), ...current.keys()])) {
      const previous = current.get(key),
        next = requested.get(key);
      if (seed && (previous || this.invalidFiles.has(key))) continue;
      if (!next && previous?.executionMode === 'inherit' && !previous.entries.length) continue;
      if (isDeepStrictEqual(previous, next)) continue;
      const issue = this.invalidFiles.get(key);
      if (issue) throw Error(hostText('services.gestureFiles.cannotSave', { file: issue.file }));
      const { kind, input } = (next ?? previous)!;
      const existing = new Set(previous?.entries.map((row) => row.id));
      const localEntries = next?.entries.map((row) => ({
        ...row,
        id: (existing.has(row.id) && this.aliases.get(kind + ':' + row.id)) || row.id,
      }));
      const bytes =
        next &&
        Buffer.from(
          JSON.stringify(
            {
              version: 1,
              ...(next.enabled === false ? { enabled: false } : {}),
              executionMode: next.executionMode,
              ...(next.blockOriginalInput === false ? { blockOriginalInput: false } : {}),
              entries: localEntries,
            },
            null,
            2,
          ) + '\n',
        );
      if (bytes) parseDocument({ kind, input }, bytes);
      changes.push({
        scope: 'gesture',
        kind,
        input,
        before: this.documents.get(key)?.bytes.toString('base64') ?? null,
        after: bytes?.toString('base64') ?? null,
      });
    }
    return changes;
  }
  /** The optional round still checks content, even if a sync tool preserved every timestamp.
   * Only a difference or failed check needs the normal transactional scan on the main thread. */
  private async needsScan(signal: AbortSignal) {
    const observed = this.observed;
    if (!observed) return true;
    const directoryExists = async (dir: string) => {
      const stat = await fs.promises.lstat(dir).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (stat && !stat.isDirectory()) throw invalid();
      return !!stat;
    };
    if (!(await directoryExists(this.root))) return observed.size !== 0;
    let count = 0;
    for (const kind of Object.keys(directories) as TriggerStackKind[]) {
      const dir = path.join(this.root, directories[kind]);
      if (signal.aborted) return false;
      if (!(await directoryExists(dir))) continue;
      for (const entry of await fs.promises.readdir(dir, { withFileTypes: true })) {
        if (signal.aborted) return false;
        const trigger = readTrigger(kind, entry.name);
        if (!trigger) continue;
        const expected = observed.get(triggerStackKey(trigger));
        if (!entry.isFile() || !expected) return true;
        const actual = await readObservedFile(path.join(dir, entry.name), 'sha256');
        if (actual !== expected) return true;
        count++;
      }
    }
    return count !== observed.size;
  }
  watch(changed: () => void, failed: (error: Error) => void, assistance?: FileWatchAssistance) {
    this.close();
    this.cancelWatch = watchDataFolder(
      this.root, 'gesture-files', changed, failed, assistance, (signal) => this.needsScan(signal),
    );
  }
  close() {
    this.cancelWatch?.();
    this.cancelWatch = undefined;
  }
}
