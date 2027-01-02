import { discardObsoleteBarLayouts } from '../../../shared/retired-settings';
import { settingImageReference } from '../../../shared/setting-assets';
import { parseNotificationPreferences } from '../../../shared/notification-types';

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Ignore optional asset failures in freshly parsed disk data; new writes remain strict. */
export function discardInvalidStoredAssets(value: unknown): unknown {
  const configuration = (entry: unknown) => {
    if (!object(entry)) return;
    const image = (item: unknown) => {
      if (!object(item)) return;
      if (item.image != null && !settingImageReference(item.image)) item.image = null;
    };
    const cleanItem = (row: unknown) => {
      if (!object(row)) return;
      image(row);
      if (object(row.displayModeIcons))
        for (const mode of ['compact', 'expanded']) image(row.displayModeIcons[mode]);
    };
    for (const [page, sides] of [
      ['ribbon', ['top', 'bottom']],
      ['titlebar', ['left', 'right']],
    ] as const) {
      const layout = entry[page];
      if (!object(layout)) continue;
      for (const side of sides) {
        const rows = layout[side];
        if (!Array.isArray(rows)) continue;
        for (const row of rows) {
          cleanItem(row);
          if (object(row) && Array.isArray(row.children)) row.children.forEach(cleanItem);
        }
      }
    }
    const preferences = entry.notificationPreferences;
    if (object(preferences) && Object.hasOwn(preferences, 'sound')) {
      try {
        parseNotificationPreferences({ overrides: [], sound: preferences.sound });
      } catch {
        delete preferences.sound;
      }
    }
  };
  value = discardObsoleteBarLayouts(value);
  configuration(value);
  if (object(value) && object(value.hostPages))
    for (const page of ['ribbon', 'titlebar', 'notifications']) {
      const entry = value.hostPages[page];
      if (object(entry)) configuration(entry.configuration);
    }
  return value;
}
