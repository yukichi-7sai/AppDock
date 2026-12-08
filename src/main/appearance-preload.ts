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
let customStyle: CSSStyleSheet | undefined;
let customCss: string | undefined;
let appliedCustomCss: string | undefined;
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
  if (customCss || customStyle) {
    if (!customStyle) {
      customStyle = new CSSStyleSheet();
      document.adoptedStyleSheets.push(customStyle);
    }
    // Keep the theme last, including if an independently themed region was added later.
    document.adoptedStyleSheets = [
      ...document.adoptedStyleSheets.filter((sheet) => sheet !== customStyle),
      customStyle,
    ];
    const limits = (['ribbon', 'titlebar', 'statusbar'] as const)
      .filter((region) => workspaceThemes?.[region])
      .map((region) => `[data-workspace-theme="${region}"]`)
      .join(', ');
    // Explicit regional palettes are scope boundaries for the global custom stylesheet.
    const scopedCss = customCss && limits ? scopeCustomTheme(customCss, limits) : (customCss ?? '');
    if (appliedCustomCss !== scopedCss) {
      customStyle.replaceSync(scopedCss);
      appliedCustomCss = scopedCss;
    }
  }
}
/** Qualify the first compound without changing its specificity or subject.
 * An explicit :scope avoids the implicit descendant combinator for root selectors.
 * CSSOM has already parsed the selector; only top-level punctuation is relevant here.
 */
function explicitScopeSelectors(selectorText: string): string {
  const branches: string[] = [];
  let start = 0;
  let boundary = -1;
  let depth = 0;
  const finish = (end: number) => {
    const branch = selectorText.slice(start, end).trim();
    if (!branch) return;
    const insertion = boundary < 0 ? end : boundary;
    const prefix = selectorText.slice(start, insertion).trimStart();
    const suffix = selectorText.slice(insertion, end);
    branches.push((prefix || '*') + ':where(:scope, *)' + suffix);
  };
  // Skip escapes and quoted strings, including commas inside attribute selectors.
  for (const match of selectorText.matchAll(
    /\\.|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[\[\]()]|,|::|:(?:before|after|first-letter|first-line)\b|\|\||[>+~]|\s+/gi,
  )) {
    const token = match[0];
    const index = match.index!;
    if (token === '[' || token === '(') {
      depth++;
    } else if (token === ']' || token === ')') {
      depth--;
    } else if (depth === 0) {
      if (token === ',') {
        finish(index);
        start = index + 1;
        boundary = -1;
      } else if (boundary < 0 && /^(?:::|:before|:after|:first-letter|:first-line)/i.test(token)) {
        boundary = index;
      } else if (
        boundary < 0 &&
        index > start &&
        selectorText.slice(start, index).trim() &&
        (/^\s+$/.test(token) ||
          /^(?:::|:before|:after|:first-letter|:first-line|[>+~]|\|\|)/i.test(token))
      ) {
        boundary = index;
      }
    }
  }
  finish(selectorText.length);
  return branches.join(', ');
}

function scopeCustomTheme(css: string, limits: string) {
  // Within @scope, Chromium matches the root element using :scope, not :root.
  // Rewrite only selector syntax, not declaration values, string literals or URLs.
  const parsed = new CSSStyleSheet();
  parsed.replaceSync(css);
  const rewrite = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule) {
        rule.selectorText = explicitScopeSelectors(
          rule.selectorText.replace(
            /\\.|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|:root(?![\w-])/gi,
            (token) => (token.toLowerCase() === ':root' ? ':scope' : token),
          ),
        );
        // CSS nesting already inherits the qualified parent selector.
      } else if (rule instanceof CSSGroupingRule && !rule.cssText.startsWith('@scope')) {
        rewrite(rule.cssRules);
      }
    }
  };
  rewrite(parsed.cssRules);
  return (
    '@scope (:root) to (' +
    limits +
    ') {\n' +
    Array.from(parsed.cssRules, (rule) => rule.cssText).join('\n') +
    '\n}'
  );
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
        /* Global theme tokens inherit across scope limits; reset to component-local defaults. */
        --theme-control-border-width: initial;
        --theme-input-border-width: initial;
        --theme-panel-border: initial;
        --theme-selection-surface: initial;
        --theme-selection-text: initial;
        --theme-input-radius: initial;
        --theme-button-radius: initial;
        --theme-panel-radius: initial;
        --theme-panel-surface: initial;
        --theme-button-surface: initial;
        --theme-input-surface: initial;
        --theme-rail-surface: initial;
        --theme-rail-control-surface: initial;
        --theme-panel-shadow: initial;
        --theme-button-shadow: initial;
        --theme-input-shadow: initial;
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
    // Keep accent hue but normalize dark selection lightness for high visibility.
    '--appdock-selection-surface': `light-dark(${soft}, oklch(from ${accent} 0.50 min(c, 0.09) h))`,
    '--appdock-selection-text': `light-dark(${accent}, #ffffff)`,
    '--accent-text': text,
    '--accent-hover': hover,
    '--accent-focus': accent,
    '--appdock-overlay-background':
      overlayBackground === 'translucent' ? theme.scrim : 'transparent',
    '--appdock-overlay-filter': overlayBackground === 'blur' ? 'blur(2px)' : 'none',
  };
}
function receive({
  workspaceThemes: regions,
  fontOverrides: fonts,
  customCss: css,
  ...value
}: AppearanceUpdate) {
  if (current && value.revision < current.revision) return;
  const cssChanged = css !== undefined && css !== customCss;
  if (cssChanged) customCss = css;
  if (current && value.revision === current.revision) {
    if (cssChanged) paint();
    return;
  }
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
ipcRenderer.on('appearance:changed', (_event, value: AppearanceUpdate) => receive(value));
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
