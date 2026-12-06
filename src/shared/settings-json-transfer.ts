export const settingsJsonTransferActions = {
  export: 'exportSettingsJson',
  preview: 'previewSettingsJsonImport',
  apply: 'applySettingsJsonImport',
  cancel: 'cancelSettingsJsonImport',
} as const;

export interface SettingsJsonImportChange {
  kind: 'add' | 'update';
  label: string;
  id?: string;
  before?: unknown;
  after: unknown;
}

export interface SettingsJsonImportPreview {
  token: string;
  fileName: string;
  changes: SettingsJsonImportChange[];
}
