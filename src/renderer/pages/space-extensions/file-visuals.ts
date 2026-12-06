import { associationSuffixes, disabledAssociationSuffixes } from '../../../shared/core-plugins/space-extensions';
import { spaceFileSuffix, type ExtensionSnapshot } from '../../../shared/space-extensions';
import type { IconName } from '../../Icon';
import type { SpaceEntry } from '../space-presentation';

// Selection and panel updates carry fresh snapshots but keep the same file associations.
export function visualAssociationKey(rows: readonly ExtensionSnapshot[]) {
  return JSON.stringify(rows.filter((row) => row.enabled).map((row) =>
    [row.lease, row.previewRank, row.disabledSuffixes, row.disabledThumbnailSuffixes, row.thumbnail && row.settingValues]));
}

export function fileVisuals(rows: readonly ExtensionSnapshot[]) {
  const icons = new Map<string, IconName>();
  const thumbnails = new Map<string, string>();
  for (const row of [...rows].sort((a, b) => a.previewRank - b.previewRank)) {
    if (!row.enabled || !row.lease) continue;
    for (const kind of ['file', 'thumbnail'] as const) {
      const disabled = disabledAssociationSuffixes(row, kind);
      for (const suffix of associationSuffixes(row, kind)) {
        if (disabled.includes(suffix)) continue;
        if (kind === 'file') {
          if (!icons.has(suffix)) icons.set(suffix, row.icon);
        } else {
          const provider = JSON.stringify([row.lease, row.settingValues]);
          thumbnails.set(suffix, (thumbnails.get(suffix) ?? '') + provider);
        }
      }
    }
  }
  return {
    symbols: [...new Set<IconName>(['folder', 'file', 'image', 'music', ...icons.values()])],
    icon(entry?: SpaceEntry): IconName {
      if (!entry || entry.directory) return 'folder';
      return icons.get(spaceFileSuffix(entry.name)) ??
        (entry.media === 'image' ? 'image' : entry.media === 'sound' ? 'music' : 'file');
    },
    assetId(entry: SpaceEntry) {
      if (entry.directory) return '';
      const suffix = spaceFileSuffix(entry.name);
      const providers = thumbnails.get(suffix);
      const systemIcon = !icons.has(suffix) && !entry.media;
      return providers || systemIcon ? JSON.stringify([entry.key, entry.generation, providers, systemIcon]) : '';
    },
  };
}
