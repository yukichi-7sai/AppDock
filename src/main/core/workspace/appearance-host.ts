import { hostText } from '../../../shared/i18n';
import { hostResources } from '../resources/host-translation-source';
import { themeColors } from '../resources/theme-source';
import { accentColorCatalog } from '../resources/accent-color-source';
import { generationPresetDefinitions } from '../../core-plugins/generation-ai/generation-preset-source';
import type { IpcMain, WebContents } from 'electron';
import { localUiSelectionCss } from '../../../shared/local-ui-selection';
import {
  appletText,
  type AppletLocalizationSnapshot,
  type AppletTextValues,
} from '../../../shared/applet-localization';
import {
  defaultAccentColor,
  resolveAppearance,
  scrollbarCss,
  placeholderCss,
  type AppearanceUpdate,
} from '../../../shared/appearance';

let read: () => AppearanceUpdate = () =>
  resolveAppearance(defaultAccentColor, false, 0, undefined, themeColors(false));
let current = read();
let signature = '';
const surfaces = new Map<WebContents, { url: string; workspace?: boolean }>();
const appletOwners = new Map<WebContents, string>();
let hostStyleRoots: string[] = [];
function hostStyleAllowed(contents: WebContents, url: string): boolean {
  return !appletOwners.has(contents) && hostStyleRoots.some((root) => url.startsWith(root));
}
let readAppletLocalization: (id: string) => AppletLocalizationSnapshot | undefined = () =>
  undefined;
function localization(contents: WebContents) {
  const owner = appletOwners.get(contents);
  return owner ? readAppletLocalization(owner) : undefined;
}
function appearanceSnapshot() {
  const next = read();
  const key = JSON.stringify([
    next.palette,
    next.language,
    next.dark,
    next.colors,
    next.theme,
    next.alternate,
    next.overlayBackground,
    next.overlayShadow,
    next.notificationBannerShadow,
    next.notificationDesktopShadow,
    next.workspaceThemes,
    next.fontOverrides,
    next.customCss,
  ]);
  if (key !== signature) {
    signature = key;
    current = { ...next, revision: current.revision + 1 };
  }
  return current;
}
function appearanceForSurface(
  { workspaceThemes, customCss, ...appearance }: AppearanceUpdate,
  workspace?: boolean,
  hostStyle = false,
) {
  return {
    ...appearance,
    ...(workspace && workspaceThemes ? { workspaceThemes } : {}),
    ...(hostStyle ? { customCss: customCss ?? "" } : {}),
  };
}
export function configureAppearance(
  reader: typeof read,
  ipc: Pick<IpcMain, 'handle'>,
  translationRoots: string[] = [],
  appletLocalization: typeof readAppletLocalization = () => undefined,
) {
  read = reader;
  hostStyleRoots = translationRoots;
  readAppletLocalization = appletLocalization;
  ipc.handle('generation-presets:snapshot', (event) => {
    if (
      event.senderFrame !== event.sender.mainFrame ||
      surfaces.get(event.sender)?.url !== event.senderFrame?.url ||
      !translationRoots.some((root) => event.senderFrame!.url.startsWith(root))
    )
      throw Error(hostText('services.appearanceHost.unauthorizedSurface'));
    return generationPresetDefinitions;
  });
  ipc.handle('appearance:localization', (event, key?: unknown, values?: unknown) => {
    if (
      event.senderFrame !== event.sender.mainFrame ||
      surfaces.get(event.sender)?.url !== event.senderFrame?.url
    )
      throw Error(hostText('services.appearanceHost.unauthorizedSurface'));
    const snapshot = localization(event.sender);
    if (!snapshot) throw Error(hostText('services.appletLocalization.unavailable'));
    if (key === undefined && values === undefined) return snapshot;
    if (
      typeof key !== 'string' ||
      (values !== undefined &&
        (!values ||
          typeof values !== 'object' ||
          Array.isArray(values) ||
          Object.values(values).some(
            (value) =>
              typeof value !== 'string' && (typeof value !== 'number' || !Number.isFinite(value)),
          )))
    )
      throw Error(hostText('services.hostApi.argumentObject'));
    return appletText(snapshot, key, values as AppletTextValues | undefined);
  });
  ipc.handle('appearance:snapshot', (event, request?: string) => {
    const surface = surfaces.get(event.sender);
    if (
      !surface ||
      event.senderFrame !== event.sender.mainFrame ||
      surface.url !== event.senderFrame?.url
    )
      throw Error(hostText('services.appearanceHost.unauthorizedSurface'));
    if (request === 'translations') {
      if (!translationRoots.some((root) => event.senderFrame!.url.startsWith(root)))
        throw Error(hostText('services.appearanceHost.unauthorizedSurface'));
      return hostResources;
    }
    if (request === 'accent-colors') return accentColorCatalog;
    return appearanceForSurface(appearanceSnapshot(), surface.workspace, hostStyleAllowed(event.sender, surface.url));
  });
}
export function appearanceArguments(workspace = false): string[] {
  const appearance = appearanceForSurface(appearanceSnapshot(), workspace);
  return ['--appdock-appearance=' + encodeURIComponent(JSON.stringify(appearance))];
}
export function registerAppearance(
  contents: WebContents,
  url: string,
  { appletId, workspace }: { appletId?: string; workspace?: boolean } = {},
) {
  if (!url.startsWith('file:') && !url.startsWith('appdock://host/'))
    throw Error(hostText('services.appearanceHost.localOnly'));
  surfaces.set(contents, { url, workspace });
  if (appletId) appletOwners.set(contents, appletId);
  contents.once('destroyed', () => {
    surfaces.delete(contents);
    appletOwners.delete(contents);
  });
  // Reloads must receive current colors, even if their creation arguments are older.
  contents.on('dom-ready', () => {
    if (!contents.isDestroyed() && contents.getURL() === url) {
      void contents.insertCSS(`${scrollbarCss}\n${placeholderCss}`).catch(() => {
        // A navigation/destruction race is retried on the next registered local document.
      });
      void contents.insertCSS(localUiSelectionCss, { cssOrigin: 'user' }).catch(() => {
        // Reapply with the other shared local UI rules after the next document load.
      });
      contents.send('appearance:changed', appearanceForSurface(appearanceSnapshot(), workspace, hostStyleAllowed(contents, url)));
    }
  });
}
let publishedRevision = -1;
let publishedLanguage: string | undefined;
export function refreshAppearance() {
  const value = appearanceSnapshot();
  if (value.revision === publishedRevision) return;
  publishedRevision = value.revision;
  const languageChanged = publishedLanguage !== value.language;
  publishedLanguage = value.language;
  for (const [contents, { url, workspace }] of surfaces) {
    if (!contents.isDestroyed() && contents.getURL() === url) {
      contents.send('appearance:changed', appearanceForSurface(value, workspace, hostStyleAllowed(contents, url)));
      if (languageChanged) {
        const snapshot = localization(contents);
        if (snapshot) contents.send('applet-localization:changed', snapshot);
      }
    }
  }
}
