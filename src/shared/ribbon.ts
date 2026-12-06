import { settingImageReference as imageReference } from './setting-assets';
import { hostText } from './i18n';
import { localizedMetadata } from './translation-metadata';
import { builtinHostPages } from './navigation';
import type { RegisteredImageRef } from './registered-images';
export type RibbonPlacement = 'top' | 'bottom';
export type RibbonDisplayMode = 'compact' | 'expanded';
export const ribbonButtonSpacings = ['standard', 'narrow'] as const;
export type RibbonButtonSpacing = (typeof ribbonButtonSpacings)[number];
export const compactRibbonWidth = 56;
export const defaultRibbonExpandedWidth = 200;
export const ribbonDisplayWidth = (
  mode?: RibbonDisplayMode,
  expandedWidth = defaultRibbonExpandedWidth,
) => (mode === 'expanded' ? expandedWidth : compactRibbonWidth);
export interface AppletRibbonItem {
  id: string;
  title: string;
  action: 'settings';
  icon?: RibbonBuiltinIcon;
  imageSetting?: string;
  imageShape?: 'square' | 'circle';
  iconOnly?: boolean;
  defaultPlacement?: RibbonPlacement;
}
export interface RibbonItem {
  defaultPlacement?: RibbonPlacement;
  image?: RegisteredImageRef | null;
  contribution?: AppletRibbonItem;
  kind?: 'separator' | 'group' | 'command';
  group?: RibbonGroup;
  command?: RibbonCommandButton;
  id: string;
  title: string;
  icon: RibbonBuiltinIcon | NonNullable<(typeof builtinHostPages)[number]['ribbonIcon']> | '';
  extensionId?: string;
  pageId?: string;
}
export const builtinRibbon = localizedMetadata<RibbonItem[]>(() => [
  ...builtinHostPages.flatMap(({ id, title, ribbonIcon }) =>
    ribbonIcon ? [{ id, title, icon: ribbonIcon }] : [],
  ),
  { id: 'theme', title: hostText('settings.applet-pages.theme'), icon: 'sun' },
  {
    id: 'ribbon-display-mode',
    title: hostText('settings.applet-pages.ribbonDisplayMode'),
    icon: 'chevron',
    defaultPlacement: 'top',
  },
]);

export const ribbonGroupIcons = [
  'folder',
  'mail',
  'speech-bubble',
  'clock',
  'image',
  'extensions',
  'settings',
  'bell',
  'user',
  'home',
  'globe',
  'logs',
  'terminal',
  'command',
  'keyboard',
  'mouse',
  'touchpad',
  'bolt',
  'lock',
  'search',
  'play',
  'refresh',
  'power',
  'sun',
  'moon',
  'chevron',
  'chevron-left',
  'calendar',
  'star',
  'heart',
  'file',
  'palette',
  'link',
  'download',
  'upload',
  'music',
  'volume',
  'video',
  'edit',
  'trash',
  'info',
  'help',
] as const;
export type RibbonBuiltinIcon = (typeof ribbonGroupIcons)[number];
export const defaultRibbonRightClickCommand = 'appdock.ribbon.settings.open';
export interface RibbonCommandButton {
  image?: import('./registered-images').RegisteredImageRef | null;
  id: string;
  title: string;
  icon: RibbonBuiltinIcon;
  commandId: string;
  displayStyle?: import('./bar-layout').RibbonDisplayStyle;
}
export interface RibbonGroup {
  image?: import('./registered-images').RegisteredImageRef | null;
  id: string;
  title: string;
  icon: (typeof ribbonGroupIcons)[number];
  expansion: 'persistent' | 'temporary';
  displayStyle?: import('./bar-layout').RibbonDisplayStyle;
  color?: string | null;
  children: string[];
}
export interface RibbonIconOverride {
  icon?: RibbonBuiltinIcon | null;
  image?: import('./registered-images').RegisteredImageRef | null;
}
export interface RibbonItemOverride extends RibbonIconOverride {
  displayModeIcons?: Partial<Record<RibbonDisplayMode, RibbonIconOverride>> | null;
  title?: string;
  displayStyle?: import('./bar-layout').RibbonDisplayStyle;
  /** Registration name remembered when saving a ribbon edit; used only if the source disappears. */
  lastKnownTitle?: string;
}
export type RibbonLayout = import('./bar-layout').BarLayout<RibbonPlacement> & {
  rightClickCommand?: string;
};
export function parseRibbonDisplayModeIcons(
  value: unknown,
): RibbonItemOverride['displayModeIcons'] {
  if (value === null) return null;
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => key !== 'compact' && key !== 'expanded')
  )
    throw Error(hostText('settings.applet-pages.displayName'));
  const result: Partial<Record<RibbonDisplayMode, RibbonIconOverride>> = {};
  for (const [mode, icon] of Object.entries(value)) {
    if (
      !icon ||
      typeof icon !== 'object' ||
      Array.isArray(icon) ||
      Object.keys(icon).some((key) => key !== 'icon' && key !== 'image')
    )
      throw Error(hostText('settings.applet-pages.displayName'));
    const entry = icon as RibbonIconOverride;
    if (
      (entry.icon != null && !ribbonGroupIcons.includes(entry.icon)) ||
      (entry.image != null && !imageReference(entry.image))
    )
      throw Error(hostText('settings.applet-pages.displayName'));
    result[mode as RibbonDisplayMode] = { ...entry };
  }
  return result;
}
export function parseRibbonColor(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || !/^#[a-fA-F0-9]{6}$/.test(value))
    throw Error(hostText('settings.ribbon.color'));
  return value.toUpperCase();
}
export type RibbonBadgeTarget = { pageId: string } | { collectionKey: string; itemId: string };
export type RibbonBadge =
  { kind: 'count'; count: number; label?: string } | { kind: 'dot'; label?: string } | null;
export type RibbonBadgeView = { kind: 'count' | 'dot'; text: string; description: string };
export type RibbonAnchor = { x: number; y: number; width: number; height: number };

export function parseRibbonBadge(value: unknown): RibbonBadge {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error(hostText('settings.ribbon.badge'));
  const v = value as Record<string, unknown>;
  if (
    !['count', 'dot'].includes(v.kind as string) ||
    Object.keys(v).some(
      (k) => !['kind', 'label', ...(v.kind === 'count' ? ['count'] : [])].includes(k),
    ) ||
    (v.label !== undefined &&
      (typeof v.label !== 'string' ||
        !v.label.trim() ||
        v.label.trim().length > 120 ||
        /[\x00-\x1f\x7f]/.test(v.label))) ||
    (v.kind === 'count' && (!Number.isSafeInteger(v.count) || (v.count as number) < 0))
  )
    throw Error(hostText('settings.ribbon.badgeValue'));
  if (v.kind === 'count' && v.count === 0) return null;
  return {
    kind: v.kind,
    ...(v.kind === 'count' ? { count: v.count } : {}),
    ...(v.label ? { label: (v.label as string).trim() } : {}),
  } as RibbonBadge;
}
export function ribbonBadgeView(badge: RibbonBadge): RibbonBadgeView | undefined {
  if (!badge) return;
  return badge.kind === 'count'
    ? {
        kind: 'count',
        text: badge.count > 99 ? '99+' : String(badge.count),
        description: `${badge.label ?? hostText('settings.ribbon.count')}: ${badge.count}`,
      }
    : { kind: 'dot', text: '', description: badge.label ?? hostText('settings.ribbon.newInfo') };
}
