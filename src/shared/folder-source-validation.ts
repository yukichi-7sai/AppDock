import { hostText } from './i18n';
import type { InputValidation } from './input-validation';

export function validFolderSourceName(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && !/[\x00-\x1f\x7f]/.test(value);
}

/** The persisted Windows path contract; resolving and accessing it belongs to the host. */
export function validFolderSourcePath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^(?:[a-z]:[\\/]|\\\\[^\\/? .]+\\[^\\/? .]+)/i.test(value) &&
    !/[\x00-\x1f\x7f]/.test(value)
  );
}

export function folderSourceNameValidation(optional = false): InputValidation {
  return {
    required: optional ? false : hostText('folderSources.invalidName'),
    check: (value) => {
      // Addition derives a name from the path when the trimmed input is empty.
      const name = optional ? value.trim() : value;
      return (optional && !name) || validFolderSourceName(name)
        ? undefined
        : hostText('folderSources.invalidName');
    },
  };
}

export function folderSourcePathValidation(): InputValidation {
  return {
    required: hostText('inputValidation.sourcePathRequired'),
    check: (value) =>
      validFolderSourcePath(value.trim())
        ? undefined
        : hostText('inputValidation.sourcePathFormat'),
  };
}
