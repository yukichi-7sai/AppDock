export const bundledGestureHtml = {
  compact: 'builtin-compact.html',
  pill: 'builtin-pill.html',
  ring: 'builtin-ring.html',
} as const;
export const defaultGestureHtml = bundledGestureHtml.compact;
export const retiredGestureHtml = ['builtin-classic.html', 'sample-card.html'] as const;

/** Legacy style values remain readable; every presentation now resolves to HTML. */
export function resolveGestureHtml(html?: string, style = 'compact'): string {
  if (html && !retiredGestureHtml.some((id) => id === html)) return html;
  if (html) return defaultGestureHtml;
  return bundledGestureHtml[style as keyof typeof bundledGestureHtml] ?? defaultGestureHtml;
}
export function gestureHtmlStyle(html?: string, legacy = 'compact') {
  const id = resolveGestureHtml(html, legacy);
  return Object.entries(bundledGestureHtml).find(([, file]) => file === id)?.[0] ?? legacy;
}

/** Empty is accepted for legacy settings. Names are relative to the catalog directory. */
export function validIndicatorHtml(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (value === '' ||
      (!/[<>:"/\\|?*\u0000-\u001f]/.test(value) &&
        !value.startsWith('.') &&
        /\.html?$/i.test(value)))
  );
}

export interface GestureHtmlCatalog {
  revision: number;
  items: { id: string; title: string; unavailable?: boolean }[];
  unavailable?: boolean;
}
export interface GestureHtmlReader {
  list(): Promise<GestureHtmlCatalog>;
  onChanged(callback: () => void): () => void;
  report(id: string): void;
}
export interface GestureHtmlApi extends GestureHtmlReader {
  reload(): Promise<GestureHtmlCatalog>;
}
export const gestureHtmlOrigin = 'appdock://gesture-indicators';
export function gestureHtmlUrl(id: string, revision: number, bundled = false) {
  return `${gestureHtmlOrigin}/${encodeURIComponent(id)}?revision=${revision}${bundled ? '&bundled=1' : ''}`;
}
