import { barEntries, ribbonSides } from './bar-layout';
import type { RibbonLayout } from './ribbon';
import { hostText } from './i18n';
import type { ExtensionManifest, ExtensionSnapshot } from './contracts';
import { pageKey, validPageId } from './applet-pages';
import {
  builtinRibbon,
  ribbonGroupIcons,
  type AppletRibbonItem,
  type RibbonCommandButton,
  type RibbonGroup,
  type RibbonItem,
} from './ribbon';
export function parseRibbonItems(manifest: ExtensionManifest): AppletRibbonItem[] | undefined {
  if (manifest.ribbonItems === undefined) return;
  if (
    !manifest.capabilities?.includes('ribbon-items') ||
    !Array.isArray(manifest.ribbonItems) ||
    manifest.ribbonItems.length > 16
  )
    throw Error(hostText('services.sharedRibbonItems.capabilityLimit'));
  const ids = new Set<string>();
  return manifest.ribbonItems.map((item) => {
    if (
      !item ||
      Object.keys(item).some(
        (k) =>
          ![
            'id',
            'title',
            'action',
            'icon',
            'imageSetting',
            'imageShape',
            'iconOnly',
            'defaultPlacement',
          ].includes(k),
      ) ||
      !validPageId(item.id) ||
      ids.has(item.id) ||
      typeof item.title !== 'string' ||
      !item.title.trim() ||
      item.title.trim().length > 80 ||
      /[\x00-\x1f\x7f]/.test(item.title) ||
      item.action !== 'settings' ||
      !manifest.capabilities?.includes('settings') ||
      (item.icon !== undefined && !ribbonGroupIcons.includes(item.icon)) ||
      (item.imageSetting !== undefined &&
        !manifest.settings?.some(
          (s) => s.key === item.imageSetting && s.type === 'registered-image',
        )) ||
      (item.imageShape !== undefined && !['square', 'circle'].includes(item.imageShape)) ||
      (item.iconOnly !== undefined && typeof item.iconOnly !== 'boolean') ||
      (item.defaultPlacement !== undefined && !['top', 'bottom'].includes(item.defaultPlacement))
    )
      throw Error(hostText('services.sharedRibbonItems.invalidDeclaration'));
    ids.add(item.id);
    return { ...item, title: item.title.trim() };
  });
}

export function ribbonItems(extensions: ExtensionManifest[], layout?: RibbonLayout): RibbonItem[] {
  const applets = extensions.flatMap((extension) =>
    (extension.pages ?? []).map((page) => ({
      id: pageKey(extension.id, page.id),
      title: page.title,
      icon: page.icon ?? 'extensions',
      image: page.image,
      extensionId: extension.id,
      pageId: page.id,
    })),
  );
  return [
    ...builtinRibbon.filter((item) => item.id !== 'theme'),
    ...applets,
    ...extensions.flatMap((extension) =>
      (extension.ribbonItems ?? []).map((contribution) => ({
        id: `applet:${extension.id}:${contribution.id}`,
        title: contribution.title,
        icon: contribution.icon ?? 'extensions',
        extensionId: extension.id,
        contribution,
      })),
    ),
    ...builtinRibbon.filter((item) => item.id === 'theme'),
    ...(layout ? barEntries(layout, ribbonSides) : []).flatMap((row): RibbonItem[] => {
      const { id } = row;
      if (row.kind === 'separator')
        return [
          {
            id,
            title: hostText('settings.applet-pages.separator'),
            icon: '',
            kind: 'separator',
          },
        ];
      if (row.kind === 'group') {
        const group: RibbonGroup = {
          id,
          ...(row.image !== undefined && { image: row.image }),
          ...(row.displayStyle &&
            row.displayStyle !== 'text' && { displayStyle: row.displayStyle }),
          title: row.title ?? '',
          icon: row.icon ?? 'folder',
          ...(row.color !== undefined && { color: row.color }),
          expansion: row.expansion ?? 'persistent',
          children: row.children!.map((child) => child.id),
        };
        return [
          {
            id,
            title: group.title || hostText('settings.applet-pages.group'),
            icon: group.icon,
            kind: 'group',
            group,
          },
        ];
      }
      if (row.kind === 'command') {
        const command: RibbonCommandButton = {
          id,
          ...(row.image !== undefined && { image: row.image }),
          ...(row.displayStyle &&
            row.displayStyle !== 'text' && { displayStyle: row.displayStyle }),
          title: row.title ?? row.commandId!,
          icon: row.icon ?? 'extensions',
          commandId: row.commandId!,
        };
        return [{ id, title: command.title, icon: command.icon, kind: 'command', command }];
      }
      return [];
    }),
  ];
}
export function visibleRibbonItems(
  extensions: ExtensionSnapshot[],
  layout?: RibbonLayout,
): RibbonItem[] {
  return ribbonItems(
    extensions.filter((extension) => extension.enabled && extension.state !== 'unsupported' && extension.state !== 'blocked'),
    layout,
  );
}
export function orderRibbon(items: RibbonItem[], order: string[]): RibbonItem[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const ordered = new Set(order);
  return [
    ...order.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])),
    ...items.filter((item) => !ordered.has(item.id)),
  ];
}
