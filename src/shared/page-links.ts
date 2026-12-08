import type { ExtensionSnapshot, Settings } from './contracts';
import { builtinHostPages } from './navigation';
import { pageKey, pageDisplay } from './applet-pages';
import { aiToolClients, hostSettingsPages, appletSettingsPageId } from './settings-navigation';
import { pageLinkKey, type PageLinkTarget } from './description-text';
import { hostText } from './i18n';
import { legacyWindowSettings } from './window-behavior';
import { hostSettingDefinitions } from './host-settings';
import { isSettingVisible, settingVisibilityValues, visibleSettingTarget } from './setting-visibility';

export type PageReference = PageLinkTarget & {
  title: string;
  available: boolean;
  disabledReason?: string;
  settingItem?: { pageId: string; itemKey: string };
};
/** Direct page links also resolve views opened inside System Management. */
export function pageReferences(
  applets: ExtensionSnapshot[],
  settings: Settings,
  pageAvailable: (route: string) => boolean = () => true,
  settingsPageAvailable: (id: string) => boolean = () => true,
): Map<string, PageReference> {
  const refs: PageReference[] = [
    ...builtinHostPages.map(({ id, title }): PageReference => {
      const available = pageAvailable(id);
      return {
        kind: 'page',
        id,
        title,
        available,
        ...(!available && { disabledReason: hostText('corePlugins.unavailable') }),
      };
    }),
    ...hostSettingsPages.map(([id, title]) => ({
      kind: 'setting' as const,
      id,
      title,
      available: settingsPageAvailable(id),
    })),
    ...aiToolClients.map((client): PageReference => ({
      kind: 'setting',
      id: client,
      title: hostText(`settings.settings-navigation.${client}`),
      available: settingsPageAvailable('ai-tools'),
      settingItem: { pageId: 'ai-tools', itemKey: client },
    })),
    ...hostSettingDefinitions.map(({ pageId, key, title }): PageReference => ({
      kind: 'setting',
      id: `${pageId}:item:${key}`,
      title,
      available: true,
      settingItem: { pageId, itemKey: key },
    })),
    ...legacyWindowSettings.map(({ key, setting }): PageReference => ({
      kind: 'setting',
      id: `general:item:${key}`,
      title: hostText(`general.${setting}.label`),
      available: true,
      settingItem: { pageId: 'general', itemKey: setting },
    })),
    ...applets.flatMap((applet): PageReference[] => [
      {
        kind: 'setting',
        id: appletSettingsPageId(applet.id),
        title: applet.displayName,
        available: true,
      },
      ...appletSettingReferences(applet, settings),
      ...(applet.settingsProviders ?? []).flatMap((provider) =>
        provider.tabs.map((tab): PageReference => ({
          kind: 'setting',
          id: `${appletSettingsPageId(applet.id)}:provider:${provider.id}:${tab.id}`,
          title:
            applet.settingsTabs?.find(
              (placement) => placement.provider === `${provider.id}/${tab.id}`,
            )?.title ?? tab.title,
          ...appletSettingAvailability(applet),
          settingItem: {
            pageId: appletSettingsPageId(applet.id),
            itemKey: `provider:${provider.id}:${tab.id}`,
          },
        })),
      ),
      ...(applet.pages ?? []).map((page): PageReference => {
        const available =
          applet.enabled &&
          applet.state === 'running' &&
          pageDisplay(settings, applet.id, page) === 'page';
        return {
          kind: 'page',
          id: pageKey(applet.id, page.id),
          title: page.title,
          available,
          ...(!available ? { disabledReason: hostText('pages.link.unavailable') } : {}),
        };
      }),
    ]),
  ];
  return new Map(refs.map((ref) => [pageLinkKey(ref), ref]));
}

function appletSettingAvailability(applet: ExtensionSnapshot) {
  return applet.state === 'blocked'
    ? { available: false, disabledReason: hostText('settings.appletInformation.dependenciesBlocked') }
    : { available: true };
}

function appletSettingReferences(applet: ExtensionSnapshot, settings: Settings): PageReference[] {
  const definitions = applet.settings ?? [];
  const pageId = appletSettingsPageId(applet.id);
  const values = settingVisibilityValues(
    definitions,
    settings.extensions[applet.id]?.settings ?? {},
  );
  return definitions.map((field) => {
    const target = isSettingVisible(field, values)
      ? field
      : visibleSettingTarget(field, definitions, values);
    return {
      kind: 'setting',
      id: `${pageId}:item:${field.key}`,
      title: field.title,
      ...appletSettingAvailability(applet),
      settingItem: { pageId, itemKey: `setting:${target.key}` },
    };
  });
}
