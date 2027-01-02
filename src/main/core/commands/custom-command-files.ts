import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  customCommandVersion,
  customItems,
  customUuid,
  jsonObject,
  parseCustomCommands,
  type CustomCommandDefinition,
  type CustomCommandFileIssue,
} from '../../../shared/custom-commands';
import { hostText } from '../../../shared/i18n';
import { atomicReplaceSync, atomicWriteFileSync } from '../storage/atomic-replace';
import { SettingsConflictError } from '../settings/settings';

type CustomCommandWrite = {
  previousRelative?: undefined;
  before: string | null;
  after: string | null;
};
type CustomCommandCaseRename = {
  previousRelative: string;
  before: string;
  after: string;
};
type CustomCommandFileTarget = {
  scope: 'custom-command';
  relative: string;
};
export type CustomCommandFileChange = CustomCommandFileTarget &
  (CustomCommandWrite | CustomCommandCaseRename);
interface Document {
  stamp: string;
  bytes: Buffer;
  definition?: CustomCommandDefinition;
  id?: string;
}
const invalid = () => Error(hostText('services.customCommandFiles.invalid'));
const forbidden = /[<>:"\\|?*/\x00-\x1f]/;
const deviceName = /^(?:con|prn|aux|nul|conin\$|conout\$|com[1-9¹²³]|lpt[1-9¹²³])(?: *\.| *$)/i;
const validPart = (name: string) =>
  name.length > 0 &&
  name.length <= 255 &&
  !forbidden.test(name) &&
  !/[. ]$/.test(name) &&
  !deviceName.test(name);

function decode(bytes: Buffer, stamp: string): Document {
  let id: string | undefined;
  try {
    const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!jsonObject(raw)) throw invalid();
    id = customUuid(raw.id) ? raw.id : undefined;
    const { version, ...item } = raw;
    if (version !== 1) throw invalid();
    const [definition] = customItems(
      parseCustomCommands({
        version: customCommandVersion,
        items: [{ enabled: true, automation: true, ...item }],
      }),
    );
    if (!definition) throw invalid();
    return { bytes, stamp, definition, id };
  } catch {
    return { bytes, stamp, id };
  }
}

export class CustomCommandFiles {
  readonly root: string;
  private documents = new Map<string, Document>();
  private active = new Map<string, string>();
  private occupiedIds = new Set<string>();
  issues: CustomCommandFileIssue[] = [];
  items: CustomCommandDefinition[] = [];

  get filesById(): Record<string, string> {
    return Object.fromEntries(this.active);
  }

  constructor(data: string) {
    this.root = path.join(data, 'custom-commands');
  }
  private checkDirectory(directory: string) {
    const stat = fs.lstatSync(directory, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) throw invalid();
    return !!stat;
  }
  ensureDirectory() {
    if (!this.checkDirectory(this.root)) fs.mkdirSync(this.root, { recursive: true });
  }
  /** Journal paths are relative, and each existing component must be an ordinary directory/file. */
  file(relative: string) {
    if (typeof relative !== 'string' || !relative.toLowerCase().endsWith('.json')) throw invalid();
    const parts = relative.split('/');
    if (!parts.every(validPart)) throw invalid();
    let location = this.root;
    for (const part of parts) {
      this.checkDirectory(location);
      location = path.join(location, part);
    }
    const stat = fs.lstatSync(location, { throwIfNoEntry: false });
    if (stat && !stat.isFile()) throw invalid();
    return location;
  }

  transactionFile(change: CustomCommandFileChange) {
    const { relative, previousRelative } = change;
    const target = this.file(relative);
    if (previousRelative !== undefined) {
      if (
        typeof previousRelative !== 'string' ||
        previousRelative === relative ||
        previousRelative.toLowerCase() !== relative.toLowerCase() ||
        path.posix.dirname(previousRelative) !== path.posix.dirname(relative) ||
        typeof change.before !== 'string' ||
        typeof change.after !== 'string'
      )
        throw invalid();
      this.file(previousRelative);
    }
    return target;
  }

  private caseVariants(relative: string): string[] {
    const name = path.posix.basename(relative).toLowerCase();
    const directory = path.join(this.root, path.posix.dirname(relative));
    return this.checkDirectory(directory)
      ? fs.readdirSync(directory).filter((entry) => entry.toLowerCase() === name)
      : [];
  }

  applyCaseRename(change: CustomCommandFileTarget & CustomCommandCaseRename, restoring = false) {
    const target = this.file(change.relative);
    const previous = this.file(change.previousRelative);
    const sourcePath = restoring ? target : previous;
    const destinationPath = restoring ? previous : target;
    const sourceName = restoring ? change.relative : change.previousRelative;
    const destinationName = restoring ? change.previousRelative : change.relative;
    const matchesSpelling = (relative: string) => {
      const names = this.caseVariants(relative);
      return names.length === 1 && names[0] === path.posix.basename(relative);
    };
    const readExact = (relative: string, location: string) => {
      if (!matchesSpelling(relative)) return undefined;
      try {
        return fs.readFileSync(location).toString('base64');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        return undefined;
      }
    };
    const conflict = () => new SettingsConflictError(hostText('services.settings.pathChanged'));
    const current = readExact(sourceName, sourcePath);
    if (restoring) {
      // The save changes spelling first. Recovery can encounter either version under the new name.
      if (current !== change.before && current !== change.after) return;
      if (current !== change.before)
        atomicWriteFileSync(sourcePath, Buffer.from(change.before, 'base64'), () => {
          if (readExact(sourceName, sourcePath) !== current) throw conflict();
        });
    } else if (current !== change.before) throw conflict();

    atomicReplaceSync(sourcePath, destinationPath, () => {
      if (readExact(sourceName, sourcePath) !== change.before) throw conflict();
    });
    if (restoring) {
      if (!matchesSpelling(destinationName)) throw conflict();
    } else {
      atomicWriteFileSync(destinationPath, Buffer.from(change.after, 'base64'), () => {
        if (readExact(destinationName, destinationPath) !== change.before) throw conflict();
      });
    }
  }

  scan() {
    const documents = new Map<string, Document>();
    const issues: CustomCommandFileIssue[] = [];
    const pathsById = new Map<string, string[]>();
    const pending = [''];
    while (pending.length) {
      const directory = pending.pop()!;
      const location = path.join(this.root, directory);
      let entries: fs.Dirent[];
      try {
        if (!this.checkDirectory(location)) continue;
        entries = fs.readdirSync(location, { withFileTypes: true });
      } catch {
        issues.push({ file: directory || '.', reason: 'unavailable' });
        continue;
      }
      for (const entry of entries) {
        const relative = directory ? directory + '/' + entry.name : entry.name;
        if (entry.isDirectory()) {
          pending.push(relative);
          continue;
        }
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
        try {
          if (!validPart(entry.name)) throw invalid();
          const file = path.join(location, entry.name);
          const stat = fs.lstatSync(file, { bigint: true });
          if (!stat.isFile()) throw invalid();
          const stamp = [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
          const previous = this.documents.get(relative);
          let doc = previous;
          if (!doc || doc.stamp !== stamp) {
            const bytes = fs.readFileSync(this.file(relative));
            if (doc?.bytes.equals(bytes)) doc.stamp = stamp;
            else doc = decode(bytes, stamp);
          }
          documents.set(relative, doc);
          if (!doc.definition) issues.push({ file: relative, reason: 'invalid' });
          if (doc.id) {
            let paths = pathsById.get(doc.id);
            if (!paths) pathsById.set(doc.id, (paths = []));
            paths.push(relative);
          }
        } catch {
          issues.push({ file: relative, reason: 'unavailable' });
        }
      }
    }
    const active = new Map<string, string>();
    for (const [id, paths] of pathsById) {
      if (paths.length > 1) {
        for (const file of paths) issues.push({ file, reason: 'duplicate' });
      } else if (documents.get(paths[0])!.definition) active.set(id, paths[0]);
    }
    const changed =
      active.size !== this.active.size ||
      [...active].some(
        ([id, file]) =>
          this.active.get(id) !== file || documents.get(file) !== this.documents.get(file),
      );
    this.documents = documents;
    this.active = active;
    this.occupiedIds = new Set(pathsById.keys());
    if (changed) {
      const collator = new Intl.Collator('ja', { numeric: true });
      this.items = [...active.values()]
        .map((file) => documents.get(file)!.definition!)
        .sort((a, b) => collator.compare(a.title, b.title) || a.id.localeCompare(b.id));
    }
    issues.sort((a, b) => a.file.localeCompare(b.file) || a.reason.localeCompare(b.reason));
    const issuesChanged = !isDeepStrictEqual(issues, this.issues);
    this.issues = issues;
    return { changed, issuesChanged };
  }

  changes(items: CustomCommandDefinition[], seed = false): CustomCommandFileChange[] {
    const changes: CustomCommandFileChange[] = [];
    const requested = new Set(items.map((item) => item.id));
    const used = new Set(
      [...this.documents.keys(), ...this.issues.map((issue) => issue.file)].map((file) =>
        file.toLowerCase(),
      ),
    );
    for (const item of items) {
      const previousPath = this.active.get(item.id);
      const previous = previousPath ? this.documents.get(previousPath) : undefined;
      if ((seed && previous) || isDeepStrictEqual(previous?.definition, item)) continue;
      if (!previous && !seed && this.occupiedIds.has(item.id)) throw invalid();
      const relative =
        previousPath && previous?.definition?.title === item.title
          ? previousPath
          : this.filenameForTitle(item, used, previousPath);
      used.add(relative.toLowerCase());
      const before = previous?.bytes.toString('base64') ?? null;
      const after = Buffer.from(JSON.stringify({ version: 1, ...item }, null, 2) + '\n').toString(
        'base64',
      );
      const moved = previousPath !== undefined && relative !== previousPath;
      if (moved && before !== null && relative.toLowerCase() === previousPath.toLowerCase()) {
        changes.push({
          scope: 'custom-command',
          relative,
          previousRelative: previousPath,
          before,
          after,
        });
        continue;
      }
      changes.push({
        scope: 'custom-command',
        relative,
        before: moved ? null : before,
        after,
      });
      if (moved)
        changes.push({
          scope: 'custom-command',
          relative: previousPath,
          before,
          after: null,
        });
    }
    if (!seed) {
      for (const [id, relative] of this.active)
        if (!requested.has(id))
          changes.push({
            scope: 'custom-command',
            relative,
            before: this.documents.get(relative)!.bytes.toString('base64'),
            after: null,
          });
    }
    return changes;
  }
  private filenameForTitle(item: CustomCommandDefinition, used: Set<string>, previous?: string) {
    const title = item.title.replace(/[<>:"\\|?*/\x00-\x1f]/g, '_').replace(/[. ]+$/, '');
    const base = validPart(title + '.json') && title ? title : item.id;
    const directory = previous ? path.posix.dirname(previous) : '.';
    const currentName = previous?.toLowerCase();
    for (let index = 1; ; index++) {
      const suffix = index === 1 ? '' : '-' + index;
      const candidate = base + suffix + '.json';
      const name = validPart(candidate) ? candidate : item.id + suffix + '.json';
      const relative = path.posix.join(directory, name);
      const key = relative.toLowerCase();
      if (
        previous &&
        key === currentName &&
        this.caseVariants(relative).every((entry) => entry === path.posix.basename(previous))
      )
        return relative;
      if (!used.has(key) && !fs.lstatSync(path.join(this.root, relative), { throwIfNoEntry: false }))
        return relative;
    }
  }
}
