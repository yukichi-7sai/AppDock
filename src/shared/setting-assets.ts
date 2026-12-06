import { audioExtensionPattern } from './audio-formats';

export type SettingAssetMedia = 'image' | 'sound';
export interface SettingAssetRef {
  file: string;
}

export function settingAssetFile(value: unknown, media: SettingAssetMedia): value is string {
  const extensions = media === 'image' ? '(png|jpe?g|webp|svg)' : audioExtensionPattern;
  return (
    typeof value === 'string' &&
    new RegExp('^@assigned/[a-f0-9]{64}\\.' + extensions + '$').test(value)
  );
}
export function settingImageReference(value: unknown): value is SettingAssetRef {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === 1 &&
    settingAssetFile((value as SettingAssetRef).file, 'image')
  );
}
/** Retain the existing opaque sound reference spelling; storage is independent of catalogues. */
export function settingSoundReference(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('@library/') &&
    settingAssetFile(value.slice('@library/'.length), 'sound')
  );
}
export interface SettingAssetsApi {
  pickImage(): Promise<import('./registered-images').ImagePickResult>;
  previewImage(image: SettingAssetRef): Promise<string | null>;
}

export interface AudioPreviewState {
  file: string;
  state: 'loading' | 'waiting' | 'playing';
  error?: string;
}
