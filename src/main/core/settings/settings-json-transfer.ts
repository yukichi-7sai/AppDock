import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dialog, type BrowserWindow } from 'electron';
import type { Settings } from '../../../shared/contracts';
import { hostText } from '../../../shared/i18n';
import type { SettingsPageDefinition } from '../../../shared/settings-catalog';
import { settingsObject } from '../../../shared/settings-defaults';
import {
  settingsJsonTransferActions,
  type SettingsJsonImportChange,
  type SettingsJsonImportPreview,
} from '../../../shared/settings-json-transfer';
import { atomicWrite } from './settings';
import type { SettingsInputSession } from './settings-input-session';

const format = 'appdock-settings-page';
const filters = [{ name: 'JSON', extensions: ['json'] }];

export interface SettingsJsonPageTransfer {
  fileName?: string;
  schemaVersion?: number;
  export(value: Settings): { values: Record<string, unknown>; omittedCredentials?: boolean };
  prepare(
    current: Settings,
    values: Record<string, unknown>,
  ): { values: Record<string, unknown>; changes: SettingsJsonImportChange[] };
}

function readDocument(bytes: Buffer, pageId: string, schemaVersion: number) {
  let document: unknown;
  try {
    document = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw Error(hostText('settings.jsonTransfer.invalidFile'));
  }
  if (
    !settingsObject(document) ||
    document.format !== format ||
    document.schemaVersion !== schemaVersion ||
    !settingsObject(document.settings) ||
    Object.keys(document).length !== 4
  )
    throw Error(hostText('settings.jsonTransfer.invalidFile'));
  if (document.pageId !== pageId) throw Error(hostText('settings.jsonTransfer.wrongPage'));
  return document.settings;
}

type Scope = {
  pageId: string;
  sessionId: string;
  editRevision: number;
  revision: number;
  storage: string;
  view: number;
};

/** One instance per host settings view. A confirmation authorizes only the prepared values. */
export class SettingsJsonTransferSession {
  private view = 0;
  private previewRequest = 0;
  private choosing = false;
  private plan?: { token: string; scope: Scope; values: Record<string, unknown> };

  constructor(
    private options: {
      editor: SettingsInputSession;
      window(): BrowserWindow | null;
      storage(page: SettingsPageDefinition): { signature: string };
      assertRevision(revision: number): void;
      protectedFiles(): readonly string[];
      completed(page: SettingsPageDefinition, message: string): void;
    },
  ) {}

  release() {
    this.view++;
    this.previewRequest++;
    this.plan = undefined;
  }

  private scope(page: SettingsPageDefinition): Scope {
    const { pageId, mode, pending, sessionId, editRevision, revision } =
      this.options.editor.metadata();
    if (pageId !== page.id || mode !== 'json' || pending)
      throw Error(hostText('settings.jsonTransfer.changed'));
    return {
      pageId,
      sessionId,
      editRevision,
      revision,
      storage: this.options.storage(page).signature,
      view: this.view,
    };
  }

  private assertScope(page: SettingsPageDefinition, expected: Scope) {
    this.options.assertRevision(expected.revision);
    const current = this.scope(page);
    if (
      current.pageId !== expected.pageId ||
      current.view !== expected.view ||
      current.sessionId !== expected.sessionId ||
      current.editRevision !== expected.editRevision ||
      current.revision !== expected.revision ||
      current.storage !== expected.storage
    )
      throw Error(hostText('settings.jsonTransfer.changed'));
  }

  private async choose<T>(action: (parent: BrowserWindow) => Promise<T>) {
    const parent = this.options.window();
    if (!parent || parent.isDestroyed() || this.choosing)
      throw Error(hostText('settings.jsonTransfer.changed'));
    this.choosing = true;
    try {
      return await action(parent);
    } finally {
      this.choosing = false;
    }
  }

  private assertExportPath(file: string) {
    const canonical = (name: string) => {
      try {
        return fs.realpathSync.native(name);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        return path.resolve(name);
      }
    };
    const compare = (name: string) => {
      const resolved = canonical(name);
      return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    };
    const destination = compare(file);
    if (this.options.protectedFiles().some((name) => compare(name) === destination))
      throw Error(hostText('settings.jsonTransfer.protectedFile'));
  }

  actions(page: SettingsPageDefinition, transfer: SettingsJsonPageTransfer) {
    const { editor, completed } = this.options;
    const schemaVersion = transfer.schemaVersion ?? 1;
    return {
      [settingsJsonTransferActions.export]: async () => {
        const scope = this.scope(page);
        const selection = await this.choose((parent) =>
          dialog.showSaveDialog(parent, {
            title: hostText('settings.jsonTransfer.export'),
            defaultPath: transfer.fileName ?? `appdock-${encodeURIComponent(page.id)}.json`,
            filters,
          }),
        );
        if (selection.canceled || !selection.filePath) return;
        this.assertScope(page, scope);
        const { values, omittedCredentials } = transfer.export(editor.value);
        this.assertExportPath(selection.filePath);
        try {
          atomicWrite(
            selection.filePath,
            JSON.stringify(
              {
                format,
                schemaVersion,
                pageId: page.id,
                settings: values,
              },
              null,
              2,
            ) + '\n',
          );
        } catch {
          throw Error(hostText('settings.jsonTransfer.writeFailed'));
        }
        completed(
          page,
          hostText(
            omittedCredentials
              ? 'settings.jsonTransfer.exportedWithoutCredentials'
              : 'settings.jsonTransfer.exported',
          ),
        );
      },
      [settingsJsonTransferActions.preview]:
        async (): Promise<SettingsJsonImportPreview | null> => {
          const scope = this.scope(page);
          const request = ++this.previewRequest;
          this.plan = undefined;
          const selection = await this.choose((parent) =>
            dialog.showOpenDialog(parent, {
              title: hostText('settings.jsonTransfer.import'),
              properties: ['openFile'],
              filters,
            }),
          );
          if (selection.canceled || !selection.filePaths[0]) return null;
          this.assertScope(page, scope);
          const file = selection.filePaths[0];
          let bytes: Buffer;
          try {
            bytes = await fs.promises.readFile(file);
          } catch {
            throw Error(hostText('settings.jsonTransfer.readFailed'));
          }
          this.assertScope(page, scope);
          if (this.previewRequest !== request) return null;
          const input = readDocument(bytes, page.id, schemaVersion);
          const { values, changes } = transfer.prepare(editor.value, input);
          const token = randomUUID();
          if (changes.length) this.plan = { token, scope, values };
          return { token, changes, fileName: path.basename(file) };
        },
      [settingsJsonTransferActions.apply]: async ([token]: unknown[]) => {
        const plan = this.plan;
        if (!plan || plan.token !== token) throw Error(hostText('settings.jsonTransfer.changed'));
        this.assertScope(page, plan.scope);
        this.plan = undefined;
        await editor.apply({
          sessionId: plan.scope.sessionId,
          editRevision: plan.scope.editRevision,
          operationId: randomUUID(),
          action: {
            type: 'partial-text',
            pageId: page.id,
            storageScope: plan.scope.storage,
            before: editor.jsonProjection(),
            value: JSON.stringify(plan.values),
          },
        });
        completed(page, hostText('settings.jsonTransfer.imported'));
      },
      [settingsJsonTransferActions.cancel]: async ([token]: unknown[]) => {
        if (this.plan?.token === token) this.plan = undefined;
      },
    };
  }
}
