import { discardRetiredRibbonItems } from './retired-settings';
import { hostText } from './i18n';
import type { ExtensionManifest, Settings } from './contracts';
import { validCommandId } from './command-id';
import { type RegisteredImageRef } from './registered-images';
import { builtinRibbon, type RibbonLayout } from './ribbon';
import { parseBarLayout, ribbonSides, type BarItem } from './bar-layout';

export type PageDisplay = 'page' | 'window';
export interface AppletPageDefinition {
  image?: RegisteredImageRef | null;
  id: string;
  title: string;
  icon?: 'mail' | 'clock' | 'image' | 'folder' | 'extensions';
  source: 'local' | 'web-accounts';
  ui?: string;
  openCommand: string;
  defaultDisplay?: PageDisplay;
}
export const pageKey = (extensionId: string, pageId: string) => `page:${extensionId}:${pageId}`;
export const validPageId = (id: unknown): id is string =>
  typeof id === 'string' &&
  /^[a-z0-9][a-z0-9.-]{0,79}$/.test(id) &&
  !['constructor', 'prototype', '__proto__'].includes(id);
export const validRibbonId = (id: unknown): id is string =>
  typeof id === 'string' &&
  (id === 'extensions' ||
    id === 'home' || // Retain retired layout references without displaying a home item.
    builtinRibbon.some((item) => item.id === id) ||
    id === 'profile' ||
    /^(?:page|applet):[a-z0-9][a-z0-9.-]{0,100}:[a-z0-9][a-z0-9.-]{0,79}$/.test(id) ||
    validSeparatorId(id) ||
    validRibbonButtonId(id) ||
    validGroupId(id));
export const validRibbonButtonId = (id: unknown): id is string =>
  typeof id === 'string' && /^button:[a-z0-9][a-z0-9-]{0,79}$/.test(id);
export const validGroupId = (id: unknown): id is string =>
  typeof id === 'string' && /^group:[a-z0-9][a-z0-9-]{0,79}$/.test(id);
export const validSeparatorId = (id: unknown): id is string =>
  typeof id === 'string' && /^separator:[a-z0-9][a-z0-9-]{0,79}$/.test(id);
export const defaultRibbon = (): RibbonLayout => ({
  top: ['ribbon-display-mode', 'settings', 'space', 'system-management'].map((id) => ({
    id,
    kind: 'builtin',
  })),
  bottom: [{ id: 'theme', kind: 'builtin' }],
});

export function parseAppletPages(manifest: ExtensionManifest): AppletPageDefinition[] {
  const pages = manifest.pages;
  if (pages === undefined) return [];
  if (!Array.isArray(pages) || pages.length > 10 || !manifest.capabilities?.includes('pages'))
    throw Error(hostText('settings.applet-pages.pageLimit'));
  const ids = new Set<string>();
  let web = false;
  return pages.map((page) => {
    if (
      !page ||
      !validPageId(page.id) ||
      ids.has(page.id) ||
      typeof page.title !== 'string' ||
      !page.title.trim() ||
      page.title.length > 80 ||
      /[\x00-\x1f\x7f]/.test(page.title) ||
      !['local', 'web-accounts'].includes(page.source) ||
      (page.icon !== undefined &&
        !['mail', 'clock', 'image', 'folder', 'extensions'].includes(page.icon)) ||
      (page.defaultDisplay !== undefined && !['page', 'window'].includes(page.defaultDisplay)) ||
      !manifest.commands?.some(
        (command) => command.id === page.openCommand && command.activateOnExecute,
      )
    )
      throw Error(hostText('settings.applet-pages.pageDefinition'));
    if (
      page.source === 'local' &&
      (typeof page.ui !== 'string' || !page.ui || !/\.html$/i.test(page.ui))
    )
      throw Error(hostText('settings.applet-pages.html'));
    if (page.source === 'web-accounts') {
      if (
        web ||
        !manifest.webAccounts ||
        !manifest.capabilities?.includes('web-accounts') ||
        page.ui !== undefined
      )
        throw Error(hostText('settings.applet-pages.webAccountPage'));
      web = true;
    }
    ids.add(page.id);
    return { ...page, title: page.title.trim() };
  });
}
export function pageDisplay(
  settings: Settings,
  extensionId: string,
  page: AppletPageDefinition,
): PageDisplay {
  return (
    settings.extensions[extensionId]?.pages?.[page.id]?.display ?? page.defaultDisplay ?? 'page'
  );
}

export function ribbonItemKind(id: string): BarItem['kind'] {
  if (validSeparatorId(id)) return 'separator';
  if (validGroupId(id)) return 'group';
  if (validRibbonButtonId(id)) return 'command';
  return /^(page|applet):/.test(id) ? 'applet' : 'builtin';
}

export function parseRibbon(value: unknown): RibbonLayout {
  if (value === undefined) return defaultRibbon();
  const data = discardRetiredRibbonItems(value);
  const layout = parseBarLayout(
    data,
    ribbonSides,
    (id, kind) => validRibbonId(id) && ribbonItemKind(id) === kind,
    validCommandId,
    true,
  );
  const raw = data as Record<string, unknown>;
  if (
    ['order', 'separators', 'groups', 'hidden', 'buttons', 'itemOverrides', 'separatorTitles'].some(
      (key) => Object.hasOwn(raw, key),
    )
  )
    throw Error(hostText('settings.applet-pages.ribbonIds'));
  if (raw.rightClickCommand !== undefined && !validCommandId(raw.rightClickCommand))
    throw Error(hostText('settings.applet-pages.rightClick'));
  return { ...raw, ...layout } as RibbonLayout;
}
