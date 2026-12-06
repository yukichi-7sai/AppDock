import { hostText } from './i18n';
import type { RibbonIconOverride } from './ribbon';
import { parseBarLayout, titlebarSides, barEntries, type BarLayout } from './bar-layout';
export { titlebarSides };
import { validCommandId } from './command-id';
import { navigationCommands } from './navigation';

export type TitlebarSide = (typeof titlebarSides)[number];
export interface TitlebarItemSettings extends RibbonIconOverride {
  title?: string;
  displayStyle?: import('./bar-layout').BarDisplayStyle;
  commandId?: string;
}
export type TitlebarLayout = BarLayout<TitlebarSide>;

export const titlebarCommands = {
  ...navigationCommands,
  ribbonToggle: 'appdock.settings.ribbonExpandOnHover.toggle',
  palette: 'appdock.commands.search',
  notifications: 'appdock.notifications.open',
  soundToggle: 'appdock.settings.speechPlaybackEnabled.toggle',
} as const;
export type TitlebarBuiltin = keyof typeof titlebarCommands;
export const titlebarBuiltinIds: ReadonlySet<string> = new Set(Object.values(titlebarCommands));
export function titlebarButtonIcon(command: string | undefined, soundEnabled = true) {
  switch (command) {
    case titlebarCommands.back:
      return 'chevron-left';
    case titlebarCommands.forward:
      return 'chevron';
    case titlebarCommands.ribbonToggle:
      return 'ribbon-fold';
    case titlebarCommands.palette:
      return 'search';
    case titlebarCommands.notifications:
      return 'bell';
    case titlebarCommands.soundToggle:
      return soundEnabled ? 'volume' : 'volume-off';
    default:
      return 'extensions';
  }
}
export const defaultTitlebarLayout = (): TitlebarLayout => ({
  left: [titlebarCommands.back, titlebarCommands.forward, titlebarCommands.ribbonToggle].map(
    (id) => ({ id, kind: 'builtin' }),
  ),
  right: [
    titlebarCommands.palette,
    titlebarCommands.notifications,
    titlebarCommands.soundToggle,
  ].map((id) => ({ id, kind: 'builtin' })),
});

const windowControls = new Set([
  'appdock.window.minimize',
  'appdock.window.maximize',
  'appdock.window.restore',
  'appdock.window.toggleMaximize',
  'appdock.window.close',
]);
export const isTitlebarCommand = (id: unknown): id is string =>
  validCommandId(id) && !windowControls.has(id);

function hasItemPrefix(id: unknown, prefix: string): id is string {
  return typeof id === 'string' && id.startsWith(prefix) && validCommandId(id.slice(prefix.length));
}

export const isTitlebarSeparator = (id: unknown): id is string => hasItemPrefix(id, 'separator:');

export function parseTitlebarLayout(value: unknown): TitlebarLayout {
  if (
    value &&
    typeof value === 'object' &&
    Object.keys(value).some((key) => key !== 'left' && key !== 'right')
  )
    throw Error(hostText('titlebar.invalidLayout'));
  const layout = parseBarLayout(
    value,
    titlebarSides,
    (id, kind) => {
      if (titlebarBuiltinIds.has(id)) return kind === 'builtin';
      if (isTitlebarSeparator(id)) return kind === 'separator';
      if (hasItemPrefix(id, 'group:')) return kind === 'group';
      return kind === 'command' && hasItemPrefix(id, 'button:');
    },
    isTitlebarCommand,
    false,
  );
  const placed = new Set(barEntries(layout, titlebarSides).map((item) => item.id));
  const defaults = defaultTitlebarLayout();
  for (const side of titlebarSides)
    for (const item of defaults[side]) {
      if (!placed.has(item.id)) layout[side].push({ ...item, hidden: true });
    }
  return layout;
}
