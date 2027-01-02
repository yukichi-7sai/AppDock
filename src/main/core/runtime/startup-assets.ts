import { settingImageReference, settingSoundReference } from '../../../shared/setting-assets';
import type { Settings } from '../../../shared/contracts';

/** Saved settings retain independent image and sound copies. */
export function startupAssetReferences(settings: Settings): { image: string[]; sound: string[] } {
  const image = new Map<string, string>(),
    sound = new Map<string, string>();
  const visit = (value: unknown) => {
    if (settingImageReference(value)) {
      image.set(value.file.toLowerCase(), value.file);
      return;
    }
    if (settingSoundReference(value)) {
      const file = value.slice('@library/'.length);
      sound.set(file.toLowerCase(), file);
      return;
    }
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') Object.values(value).forEach(visit);
  };
  for (const [key, value] of Object.entries(settings)) if (key !== 'profile') visit(value);
  return { image: [...image.values()], sound: [...sound.values()] };
}
