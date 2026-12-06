import type { ExtensionSnapshot, Settings, SettingOption } from './contracts';
import { pageDisplay, pageKey, validPageId } from './applet-pages';
import { builtinStartPages, builtinStartPageOptions } from './navigation';

export type StartPage = (typeof builtinStartPages)[number][0] | `page:${string}`;

function canProvideStartPage(applet: ExtensionSnapshot) {
  return applet.enabled && ['running', 'starting', 'waiting'].includes(applet.state);
}

export function isStartPage(value: unknown): value is StartPage {
  if (builtinStartPages.some(([id]) => id === value)) return true;
  if (typeof value !== 'string') return false;
  const [prefix, owner, page, ...extra] = value.split(':');
  return (
    prefix === 'page' &&
    !extra.length &&
    /^[a-z0-9][a-z0-9.-]{0,100}$/.test(owner ?? '') &&
    !['constructor', 'prototype', '__proto__'].includes(owner) &&
    validPageId(page)
  );
}

export function startPageOptions(
  settings: Settings,
  applets: ExtensionSnapshot[],
  pageAvailable: (route: string) => boolean = () => true,
): SettingOption[] {
  return [
    ...builtinStartPageOptions().filter((option) => pageAvailable(String(option.value))),
    ...applets
      .filter(canProvideStartPage)
      .flatMap((applet) =>
        (applet.pages ?? [])
          .filter((page) => pageDisplay(settings, applet.id, page) === 'page')
          .map((page) => ({
            value: pageKey(applet.id, page.id),
            label: `${applet.displayName || applet.name} / ${page.title}`,
          })),
      ),
  ];
}
/** A missing dynamic definition is only final after the provider has finished starting. */
export function startPageState(
  route: string,
  settings: Settings,
  applets: ExtensionSnapshot[],
): 'wait' | 'open' | 'fallback' {
  const [, owner, pageId] = route.split(':');
  const applet = applets.find((applet) => applet.id === owner);
  if (!applet || !canProvideStartPage(applet)) return 'fallback';
  const page = applet.pages?.find((page) => page.id === pageId);
  if (page && pageDisplay(settings, owner, page) !== 'page') return 'fallback';
  if (applet.state !== 'running') return 'wait';
  return page ? 'open' : 'fallback';
}
