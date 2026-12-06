// Compiled once and appended inside an IIFE to each sandboxed local UI preload.
// Keep runtime imports limited to Electron: sandboxed preloads cannot require local modules.
import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppearanceApi,
  AppearanceSnapshot,
  AppearanceUpdate,
  WorkspaceThemes,
} from '../shared/appearance';
import type { WorkspaceThemeRegion } from '../shared/theme';
import type {
  AppletLocalizationPageApi,
  AppletLocalizationSnapshot,
} from '../shared/applet-localization';

let current: AppearanceSnapshot | undefined;
let workspaceThemes: WorkspaceThemes | undefined;
let fontOverrides: AppearanceUpdate['fontOverrides'];
let workspaceStyle: CSSStyleSheet | undefined;
const listeners = new Set<(value: AppearanceSnapshot) => void>();
function paint() {
  if (!current || !document.documentElement) return;
  const root = document.documentElement;
  root.dataset.theme = current.dark ? 'dark' : 'light';
  root.style.colorScheme = current.dark ? 'dark' : 'light';
  root.dataset.accent = current.palette;
  root.dataset.overlayShadow = current.overlayShadow === false ? 'off' : 'on';
  root.dataset.notificationBannerShadow = current.notificationBannerShadow === false ? 'off' : 'on';
  root.dataset.notificationDesktopShadow =
    current.notificationDesktopShadow === false ? 'off' : 'on';
  const properties = {
    ...appearanceProperties(current, current.overlayBackground),
    '--appdock-ui-font': fontOverrides?.ui ?? '',
    '--appdock-monospace-font': fontOverrides?.monospace ?? '',
  };
  for (const [name, value] of Object.entries(properties))
    for (const element of [root, document.body]) element?.style.setProperty(name, value);
  if (workspaceThemes || workspaceStyle) {
    if (!workspaceStyle) {
      workspaceStyle = new CSSStyleSheet();
      document.adoptedStyleSheets.push(workspaceStyle);
    }
    workspaceStyle.replaceSync(workspaceThemeCss(workspaceThemes, current.overlayBackground));
  }
}
function workspaceThemeCss(
  themes: WorkspaceThemes | undefined,
  overlayBackground: AppearanceSnapshot['overlayBackground'],
) {
  const regions: WorkspaceThemeRegion[] = ['ribbon', 'titlebar', 'statusbar'];
  return regions
    .flatMap((region) => {
      const palette = themes?.[region];
      if (!palette) return [];
      const properties = Object.entries(appearanceProperties(palette, overlayBackground));
      return `[data-workspace-theme="${region}"] {
        color-scheme: ${palette.dark ? 'dark' : 'light'};
        scrollbar-color: var(--appdock-scrollbar-thumb) var(--appdock-scrollbar-track);
        ${properties.map(([name, value]) => `${name}: ${value};`).join('\n')}
      }`;
    })
    .join('\n');
}
function appearanceProperties(
  { theme, colors: { accent, soft, text, hover } }: Pick<AppearanceSnapshot, 'theme' | 'colors'>,
  overlayBackground: AppearanceSnapshot['overlayBackground'],
) {
  return {
    '--bg': theme.background,
    '--rail': theme.rail,
    '--side': theme.sidebar,
    '--panel': theme.panel,
    '--raised': theme.raised,
    '--border': theme.border,
    '--text': theme.text,
    '--muted': theme.muted,
    '--faint': theme.faint,
    '--blue': theme.info,
    '--purple': theme.decoration,
    '--error': theme.error,
    '--warning': theme.warning,
    '--success': theme.success,
    '--destructive': theme.error,
    '--on-error': theme.onError,
    '--shadow-color': theme.shadow,
    '--shadow': '0 20px 70px ' + theme.shadow,
    '--scrim': theme.scrim,
    '--hero': 'color-mix(in srgb, var(--blue) 5%, var(--panel))',
    '--settings-group-background': 'color-mix(in srgb, var(--raised) 20%, var(--panel))',
    '--ribbon-text': theme.text,
    '--appdock-placeholder': theme.placeholder,
    '--appdock-scrollbar-thumb': theme.scrollbar,
    '--accent': accent,
    '--accent-soft': soft,
    '--accent-text': text,
    '--accent-hover': hover,
    '--accent-focus': accent,
    '--appdock-overlay-background':
      overlayBackground === 'translucent' ? theme.scrim : 'transparent',
    '--appdock-overlay-filter': overlayBackground === 'blur' ? 'blur(2px)' : 'none',
  };
}
function receive({ workspaceThemes: regions, fontOverrides: fonts, ...value }: AppearanceUpdate) {
  if (current && value.revision <= current.revision) return;
  current = value;
  workspaceThemes = regions;
  fontOverrides = fonts;
  paint();
  for (const listener of listeners) listener(value);
}
const argument = process.argv.find((value) => value.startsWith('--appdock-appearance='));
if (argument)
  receive(JSON.parse(decodeURIComponent(argument.slice('--appdock-appearance='.length))));
if (!document.body) {
  const observer = new MutationObserver(() => {
    paint();
    if (document.body) observer.disconnect();
  });
  observer.observe(document, { childList: true, subtree: true });
}
ipcRenderer.on('appearance:changed', (_event, value: AppearanceSnapshot) => receive(value));
const api: AppearanceApi = {
  accentColors: () => ipcRenderer.invoke('appearance:snapshot', 'accent-colors'),
  translations: () => ipcRenderer.invoke('appearance:snapshot', 'translations'),
  snapshot: async () => {
    receive(await ipcRenderer.invoke('appearance:snapshot'));
    return current!;
  },
  colorSchemeStyle: (scheme) => {
    if (!current || (scheme !== 'light' && scheme !== 'dark')) return;
    const palette = current.dark === (scheme === 'dark') ? current : current.alternate;
    if (!palette) return;
    const { style } = document.createElement('div');
    style.colorScheme = scheme;
    for (const [name, value] of Object.entries(
      appearanceProperties(palette, current.overlayBackground),
    ))
      style.setProperty(name, value);
    return style.cssText;
  },
  onChanged: (callback) => {
    listeners.add(callback);
    return () => listeners.delete(callback);
  },
};
contextBridge.exposeInMainWorld('appdockAppearance', api);
contextBridge.exposeInMainWorld('appdockGenerationPresets', {
  snapshot: () => ipcRenderer.invoke('generation-presets:snapshot'),
});
const localizationApi: AppletLocalizationPageApi = {
  snapshot: () => ipcRenderer.invoke('appearance:localization'),
  t: (key, values) => ipcRenderer.invoke('appearance:localization', key, values),
  onChanged: (callback) => {
    const handler = (_event: Electron.IpcRendererEvent, value: AppletLocalizationSnapshot) =>
      callback(value);
    ipcRenderer.on('applet-localization:changed', handler);
    return () => ipcRenderer.removeListener('applet-localization:changed', handler);
  },
};
contextBridge.exposeInMainWorld('appdockLocalization', localizationApi);
void api.snapshot().catch(() => {
  /* The next authorized update supplies current colors. */
});
