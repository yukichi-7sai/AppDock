import fs from 'node:fs';
import path from 'node:path';

/** Resolve an appdock://host/ renderer asset strictly within rendererRoot. */
export function resolveHostRendererFile(rendererRoot: string, requestUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'appdock:' || url.host !== 'host') return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;

  const relative = decoded.replace(/^\/+/, '') || 'index.html';
  if (
    path.isAbsolute(relative) ||
    path.win32.isAbsolute(relative) ||
    path.posix.isAbsolute(relative)
  )
    return null;

  const segments = relative.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..' || s.includes(':'))) return null;

  const root = path.resolve(rendererRoot);
  const candidate = path.resolve(root, ...segments);
  const lexical = path.relative(root, candidate);
  if (
    !lexical ||
    lexical === '..' ||
    lexical.startsWith('..' + path.sep) ||
    path.isAbsolute(lexical)
  )
    return null;

  try {
    // Use fs.realpathSync (not .native) so Electron's patched ASAR virtual filesystem resolves packaged assets.
    const realRoot = fs.realpathSync(root);
    const realFile = fs.realpathSync(candidate);
    const realRelative = path.relative(realRoot, realFile);
    if (
      !realRelative ||
      realRelative === '..' ||
      realRelative.startsWith('..' + path.sep) ||
      path.isAbsolute(realRelative)
    )
      return null;
    if (!fs.statSync(realFile).isFile()) return null;
    return realFile;
  } catch {
    return null;
  }
}
