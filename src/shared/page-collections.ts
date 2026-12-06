import { settingImageReference as imageReference } from './setting-assets';
import { hostText } from './i18n';
import type {
  ExtensionManifest,
  ExtensionSnapshot,
  Settings,
  SettingDefinition,
} from './contracts';
import { validPageId } from './applet-pages';
import { type RegisteredImageRef } from './registered-images';
import { parseSettingDefinitions } from './setting-definitions';
import { webUrl } from './web-content';
import { assetFilename } from './asset-names';
import { webAccountGroupId, webAccountId } from './web-accounts';

type CollectionAction = 'open' | 'back' | 'forward' | 'reload' | 'home';
export const maxCollectionPageIdLength = 100;
export interface PageCollectionDefinition {
  key: string;
  source: 'local' | 'remote';
  ui?: string;
  fields: SettingDefinition[];
  shortcutDefaultsKey?: string;
  automation?: CollectionAction[];
}
export interface CollectionBinding {
  owner: string;
  key: string;
  itemId: string;
}
export interface CollectionRecord {
  id: string;
  name: string;
  enabled: boolean;
  display: 'page' | 'window';
  url?: string;
  navigation?: 'none' | 'same-origin' | 'any';
  allowedOrigins?: string[];
  image?: RegisteredImageRef | null;
  [key: string]: unknown;
}
export interface CollectionPage {
  id: string;
  binding: CollectionBinding;
  definition: PageCollectionDefinition;
  item: CollectionRecord;
  parent: ExtensionSnapshot;
}

export function collectionActions(
  source: PageCollectionDefinition['source'],
): readonly CollectionAction[] {
  return source === 'remote' ? ['open', 'back', 'forward', 'reload', 'home'] : ['open'];
}

export function parsePageCollections(manifest: ExtensionManifest): PageCollectionDefinition[] {
  const value = manifest.pageCollections;
  if (value === undefined) return [];
  if (
    !manifest.capabilities?.includes('pages') ||
    !manifest.capabilities.includes('dynamic-pages') ||
    !Array.isArray(value) ||
    value.length > 4
  )
    throw Error(hostText('services.sharedPageCollections.invalidDeclaration'));
  const keys = new Set<string>();
  return value.map((raw) => {
    if (
      !raw ||
      !validPageId(raw.key) ||
      keys.has(raw.key) ||
      !['local', 'remote'].includes(raw.source) ||
      !manifest.settings?.some(
        (setting) => setting.key === raw.key && setting.type === 'object-list',
      ) ||
      (raw.source === 'remote' && (!webAccountGroupId(manifest.id) || !assetFilename(raw.key))) ||
      (raw.source === 'local' && (typeof raw.ui !== 'string' || !/\.html$/i.test(raw.ui))) ||
      (raw.shortcutDefaultsKey !== undefined &&
        !manifest.settings?.some(
          (setting) => setting.key === raw.shortcutDefaultsKey && setting.type === 'object-list',
        )) ||
      (raw.automation !== undefined &&
        (!Array.isArray(raw.automation) ||
          new Set(raw.automation).size !== raw.automation.length ||
          raw.automation.some((action) => !collectionActions(raw.source).includes(action))))
    )
      throw Error(hostText('services.sharedPageCollections.settingRequired'));
    keys.add(raw.key);
    return { ...raw, fields: parseSettingDefinitions(raw.fields) ?? [] };
  });
}

export function collectionRecord(settings: Settings, binding: CollectionBinding): CollectionRecord {
  const rows = settings.extensions[binding.owner]?.settings[binding.key];
  const item = Array.isArray(rows) && rows.find((row) => row?.id === binding.itemId);
  if (!item) throw Error(hostText('services.sharedPageCollections.settingMissing'));
  return item;
}
export function collectionIdentity(owner: string, key: string, id: string) {
  return `${owner}.${key}.${id}`;
}
export function validateCollectionRecords(
  definition: PageCollectionDefinition,
  value: unknown,
): CollectionRecord[] {
  if (!Array.isArray(value)) throw Error(hostText('services.sharedPageCollections.countLimit'));
  const ids = new Set<string>();
  return value.map((item) => {
    if (
      !item ||
      typeof item !== 'object' ||
      !validPageId(item.id) ||
      ids.has(item.id) ||
      typeof item.name !== 'string' ||
      !item.name.trim() ||
      item.name.length > 80 ||
      /[\x00-\x1f\x7f]/.test(item.name) ||
      typeof item.enabled !== 'boolean' ||
      !['page', 'window'].includes(item.display)
    )
      throw Error(hostText('services.sharedPageCollections.invalidPage'));
    if (definition.source === 'remote') {
      webUrl(item.url);
      if (
        !webAccountId(item.id) ||
        !['none', 'same-origin', 'any'].includes(item.navigation) ||
        !Array.isArray(item.allowedOrigins)
      )
        throw Error(hostText('services.sharedPageCollections.invalidNavigation'));
      for (const origin of item.allowedOrigins)
        if (typeof origin !== 'string' || new URL(webUrl(origin)).origin !== origin)
          throw Error(hostText('services.sharedPageCollections.invalidOrigin'));
    }
    if (item.image != null && !imageReference(item.image))
      throw Error(hostText('services.sharedPageCollections.invalidImage'));
    ids.add(item.id);
    return structuredClone(item);
  });
}

export function collectionPages(
  settings: Settings,
  parents: ExtensionSnapshot[],
): CollectionPage[] {
  const ids = new Set(parents.map((parent) => parent.id));
  return parents.flatMap((parent) => {
    return (parent.pageCollections ?? []).flatMap((definition) => {
      const rows = settings.extensions[parent.id]?.settings[definition.key] ?? [];
      return validateCollectionRecords(definition, rows).map((item) => {
        const id = collectionIdentity(parent.id, definition.key, item.id);
        if (id.length > maxCollectionPageIdLength || ids.has(id))
          throw Error(hostText('services.sharedPageCollections.invalidIds'));
        ids.add(id);
        return {
          id,
          binding: { owner: parent.id, key: definition.key, itemId: item.id },
          definition,
          item,
          parent,
        };
      });
    });
  });
}
