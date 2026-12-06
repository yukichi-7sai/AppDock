import { app, shell } from 'electron';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  htmlExternalResourcesSetting,
  spaceExtensionCatalog,
} from '../../../shared/core-plugins/space-extensions';
import { sameSpaceLocation, spacePreviewVisible, validSpaceLocation, type SpaceEntry } from '../../../shared/space';
import { isSpaceHtmlName } from '../../../shared/space-extensions';
import { spaceHtmlSources } from '../../core/space-html-source';
import type { ExtensionDefinition } from './registry';

export const htmlPreview: ExtensionDefinition = {
  ...spaceExtensionCatalog['html-preview'],
  create(ctx, active) {
    let resume: { entry: SpaceEntry; relativeUrl: string } | undefined;
    let current:
      | {
          token: string;
          entry: SpaceEntry;
          source?: ReturnType<typeof spaceHtmlSources.open>;
        }
      | undefined;
    const selected = (entry: Pick<SpaceEntry, 'rootId' | 'key' | 'generation'>) =>
      ctx
        .selected()
        .find((item) => sameSpaceLocation(item, entry) && item.generation === entry.generation);
    const visible = () => spacePreviewVisible(ctx.view.presentation());
    const close = () => {
      current?.source?.close();
      current = undefined;
      resume = undefined;
    };
    return {
      passiveAction: ({ operation }) => operation === 'read' || operation === 'close',
      dialogAction: ({ operation }) => operation === 'close',
      leaveFolder: close,
      dispose: close,
      async act(call) {
        if (call.operation === 'open-in-browser') {
          if (ctx.busy() || ctx.dialogOpen() || !validSpaceLocation(call.entry)) return { ok: false };
          const entry = selected(call.entry);
          if (!entry || entry.directory || !isSpaceHtmlName(entry.name)) return { ok: false };
          // The HTML file association can point to an editor independently of the HTTPS handler.
          const browser = await app.getApplicationInfoForProtocol('https://example.invalid/');
          await ctx.files.resolve(entry);
          const file = await ctx.files.verify(entry);
          if (!active() || !selected(entry) || ctx.busy() || ctx.dialogOpen()) return { ok: false };
          await new Promise<void>((resolve, reject) => {
            const child = spawn(browser.path, [pathToFileURL(file).href], {
              detached: true, stdio: 'ignore', shell: false,
            });
            child.once('error', reject);
            child.once('spawn', () => { child.unref(); resolve(); });
          });
          return;
        }
        if (call.operation === 'read') {
          if (!validSpaceLocation(call.entry) || !visible() || typeof call.token !== 'string')
            return { ok: false };
          const entry = selected(call.entry);
          if (!entry || entry.directory || !isSpaceHtmlName(entry.name)) return { ok: false };
          const relativeUrl = resume && sameSpaceLocation(resume.entry, entry) &&
            resume.entry.generation === entry.generation ? resume.relativeUrl : undefined;
          close();
          const preview: NonNullable<typeof current> = { token: call.token, entry };
          current = preview;
          const valid = () => active() && current === preview && visible() && !!selected(entry);
          try {
            await ctx.files.verify(entry);
            await ctx.files.resolve(entry);
            if (!valid()) return { ok: false };
            preview.source = spaceHtmlSources.open({
              files: ctx.files,
              entry,
              active: valid,
              folder: ctx.view.selectedWorkView().displayFolder,
              allowExternalResources: () =>
                ctx.view.extensionSettingValue(htmlPreview.id, htmlExternalResourcesSetting),
            });
            if (relativeUrl) {
              const restored = await preview.source.navigate(preview.source.baseUrl + relativeUrl)
                .catch(() => undefined);
              if (!valid()) return { ok: false };
              if (restored) return { source: restored };
            }
            return { source: preview.source.url };
          } finally {
            if (current === preview && !preview.source) close();
          }
        }
        const preview = current;
        if (!preview || preview.token !== call.token) return { ok: false };
        if (call.operation === 'close') {
          const source = preview.source;
          close();
          if (source && ctx.dialogOpen() && typeof call.input === 'string' &&
            call.input !== source.url && call.input.startsWith(source.baseUrl)) {
            resume = { entry: preview.entry, relativeUrl: call.input.slice(source.baseUrl.length) };
          }
          return;
        }
        if (
          !preview.source ||
          !visible() ||
          !selected(preview.entry) ||
          typeof call.input !== 'string'
        )
          return { ok: false };
        if (call.operation === 'navigate') {
          const source = await preview.source.navigate(call.input);
          if (source) return { source };
        }
        if (call.operation === 'open-external') {
          const url = URL.parse(call.input);
          if (
            url &&
            (url.protocol === 'http:' || url.protocol === 'https:') &&
            !url.username &&
            !url.password
          ) {
            await shell.openExternal(url.href);
            return;
          }
        }
        return { ok: false };
      },
    };
  },
};
