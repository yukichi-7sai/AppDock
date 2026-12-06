import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gestureHtmlBridge } from '../../shared/gesture-html-bridge';
import {
  validIndicatorHtml,
  retiredGestureHtml,
  type GestureHtmlCatalog,
} from '../../shared/gesture-html';

// Packaged from the same HTML sources as configs; also works when configs is missing or damaged.
const bundled: Record<string, string> = require('../../shared/gesture-html-defaults.json');
const retiredHashes: Record<string, string> = {
  'builtin-classic.html': '01fc6a6e9843af89e81973b3062b4ee336816c00bd11639195e0dd323314e443',
  'sample-card.html': 'aa5066ad9149891e6afc3f9286c1dbb33d28b6f2f47ccf67d8eda4ea4652b889',
};

/** Remove only unmodified former distribution files; never follow a linked directory/file. */
export function removeRetiredGestureHtml(directory: string) {
  if (!fs.existsSync(directory)) return;
  if (fs.realpathSync(directory).toLowerCase() !== path.resolve(directory).toLowerCase())
    throw Error('Linked catalog');
  for (const [id, expected] of Object.entries(retiredHashes)) {
    const file = path.join(directory, id);
    if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) continue;
    const html = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    if (createHash('sha256').update(html).digest('hex') === expected) fs.unlinkSync(file);
  }
}

const policy =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; sandbox allow-scripts";
const prefix = `<!doctype html><meta charset="UTF-8"><style>html,body{margin:0;padding:0;background:transparent;overflow:hidden!important}body{display:flow-root;width:max-content;font-family:'Segoe UI','Yu Gothic UI',sans-serif;color:var(--text)}</style><script>(${gestureHtmlBridge.toString()})();</script>`;
function title(html: string, fallback: string) {
  const raw = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html)?.[1]?.trim();
  if (!raw) return fallback;
  return raw.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, key: string) => {
    if (key.startsWith('#')) {
      const code = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[
      key.toLowerCase()
    ];
  });
}

/** Catalog snapshots change only at startup or explicit reload, never on the input path. */
export class GestureHtmlFiles {
  private catalog: GestureHtmlCatalog = { revision: 0, items: [] };
  private documents = new Map<string, string>();
  private reported = new Set<string>();
  constructor(
    readonly directory: string,
    private failed: () => void = () => {},
  ) {
    this.reload();
  }
  list = () => structuredClone(this.catalog);
  reload = () => {
    const next: GestureHtmlCatalog = { revision: this.catalog.revision + 1, items: [] };
    const documents = new Map<string, string>(Object.entries(bundled));
    const items = new Map<string, GestureHtmlCatalog['items'][number]>(
      Object.entries(bundled).map(([id, html]) => [id, { id, title: title(html, id) }]),
    );
    try {
      // Do not follow links out of the configured directory, including linked parent directories.
      if (
        fs.realpathSync(this.directory).toLowerCase() !== path.resolve(this.directory).toLowerCase()
      )
        throw Error('Linked catalog');
      removeRetiredGestureHtml(this.directory);
      for (const entry of fs
        .readdirSync(this.directory, { withFileTypes: true })
        .sort((a, b) => a.name.localeCompare(b.name))) {
        if (!validIndicatorHtml(entry.name) || retiredGestureHtml.some((id) => id === entry.name))
          continue;
        const item: GestureHtmlCatalog['items'][number] = { id: entry.name, title: entry.name };
        try {
          if (!entry.isFile() || entry.isSymbolicLink()) throw Error('Not a regular file');
          const html = fs.readFileSync(path.join(this.directory, entry.name), 'utf8');
          if (!html.trim()) throw Error('Empty document');
          item.title = title(html, entry.name);
          documents.set(entry.name, html);
        } catch {
          item.unavailable = true;
        }
        items.set(item.id, item);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') next.unavailable = true;
    }
    next.items = [...items.values()].sort((a, b) => a.id.localeCompare(b.id));
    this.documents = documents;
    this.catalog = next;
    this.reported.clear();
    return this.list();
  };
  report = (id: unknown) => {
    if (!validIndicatorHtml(id) || !id || this.reported.has(id)) return;
    this.reported.add(id);
    const item = this.catalog.items.find((item) => item.id === id);
    if (item) item.unavailable = true;
    this.documents.delete(id);
    this.failed();
  };
  response = (url: string) => {
    let id = '';
    let useBundled = false;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'appdock:' || parsed.host !== 'gesture-indicators')
        return new Response('Not found', { status: 404 });
      id = decodeURIComponent(parsed.pathname.slice(1));
      useBundled = parsed.searchParams.get('bundled') === '1';
    } catch {
      return new Response('Not found', { status: 404 });
    }
    const html = validIndicatorHtml(id) && (useBundled ? bundled[id] : this.documents.get(id));
    if (!html) this.report(id);
    return new Response(
      prefix + (html || '<script>parent.postMessage({type:"gesture-html:error"},"*")</script>'),
      {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': policy,
          'Cache-Control': 'no-store',
        },
      },
    );
  };
}

export function gestureHtmlDirectory() {
  const root = path.resolve(__dirname, '../../../..');
  const profile = process.argv.find(
    (arg) => arg.startsWith('--test-profile=') || arg.startsWith('--smoke-dir='),
  );
  return profile
    ? path.resolve(profile.slice(profile.indexOf('=') + 1), 'configs/gesture-indicators')
    : path.basename(root) === 'app.asar'
      ? path.resolve(path.dirname(root), '../configs/gesture-indicators')
      : path.join(root, 'resources/configs/gesture-indicators');
}
