import { settingImageReference, type SettingAssetRef } from './setting-assets';

/** Public Applet image references keep their existing contract. */
export type RegisteredImageRef = SettingAssetRef;
export type ImagePickResult =
  { cancelled: true } | { cancelled: false; image: RegisteredImageRef | null; name?: string };
export const imageReference = settingImageReference;
export const imageKey = (value: RegisteredImageRef) => value.file.toLowerCase();
