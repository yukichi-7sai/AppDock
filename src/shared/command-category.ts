import { hostText } from './i18n';

export function hostOperationCategory(
  section: 'basic' | 'applets' | 'settings' | 'navigation' | 'updates' | 'input',
): string {
  const name =
    section === 'applets'
      ? hostText('settings.settings-navigation.applets')
      : hostText(`commands.category.${section}`);
  return `${hostText('commands.category.system')}::${name}`;
}

/** Empty text clears a category. Omission allows a runtime declaration to inherit it. */
export function commandCategory(value: unknown): string {
  if (typeof value !== 'string' || /[\x00-\x1f\x7f]/.test(value))
    throw Error(hostText('commands.category.invalid'));
  return value.trim();
}
