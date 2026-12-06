import { createInstance } from 'i18next';
import type japanese from '../../resources/translations/appdock.json';
import { hostResources } from '#host-translations';
import {
  defaultHostLanguage,
  effectiveHostLanguage,
  hostLanguages,
  type HostLanguage,
} from './host-language';

export type HostTextKey = keyof typeof japanese;
export type HostTextValues = Record<string, string | number>;
export interface HostTranslator {
  (key: string, values: HostTextValues | undefined, fallback: string | undefined): string;
  (key: HostTextKey, values?: HostTextValues): string;
}

export function createHostI18n(language: HostLanguage = effectiveHostLanguage()) {
  const instance = createInstance();
  void instance.init({
    lng: effectiveHostLanguage(language),
    load: 'currentOnly',
    fallbackLng: defaultHostLanguage,
    supportedLngs: [...hostLanguages],
    resources: Object.fromEntries(
      hostLanguages.map((code) => [code, { host: { ...hostResources[code] } }]),
    ),
    ns: ['host'],
    defaultNS: 'host',
    keySeparator: false,
    initAsync: false,
    returnNull: false,
    returnEmptyString: false,
    interpolation: { escapeValue: false, skipOnVariables: true },
  });
  return instance;
}

export const hostI18n = createHostI18n();

/** Translate only owned resource keys. User names, paths and external messages are values. */
export function getHostTranslator(language?: HostLanguage): HostTranslator {
  return (key: string, values?: HostTextValues, fallback?: string) => {
    const lng = effectiveHostLanguage(language);
    // Fallback labels are literal user/config text, never interpolation templates.
    if (hostI18n.exists(key, { ...values, lng })) {
      const text = hostI18n.t(key, { ...values, lng });
      if (text.trim()) return text;
    }
    return fallback?.trim() ? fallback : key;
  };
}

export const hostText = getHostTranslator();

export function updaterWindowMessages() {
  const prefix = 'services.updaterWindow.';
  return Object.fromEntries(
    [...new Set(Object.values(hostResources).flatMap((dictionary) => Object.keys(dictionary)))]
      .filter((key) => key.startsWith(prefix))
      .map((key) => [key.slice(prefix.length), hostText(key, undefined, undefined)]),
  );
}
