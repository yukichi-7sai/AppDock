import type { ExtensionManifest, SettingSection } from './contracts';
import { isProviderIdentifier, type SettingsProviderDeclaration } from './providers';
import { hostText } from './i18n';
import { ribbonGroupIcons } from './ribbon';

const settingsTabIcons = [...ribbonGroupIcons, 'book-user', 'books'] as const;

/** Layout references only; settings keep their original storage and validation. */
export interface AppletSettingsTab {
  id: string;
  title: string;
  icon?: (typeof settingsTabIcons)[number];
  sections: string[];
  /** An optional settings provider tab, in providerId/tabId form. */
  provider?: string;
  /** Show the existing tab actions beside this provider panel’s heading. */
  toolbarPanel?: string;
  /** Combine list and provider controls above this panel's table. */
  toolbarList?: string;
  /** Place provider actions beside a static section owned by this tab. */
  toolbarSection?: string;
}

export function parseSettingsTabs(
  value: unknown,
  sections: SettingSection[] = [],
  providers: SettingsProviderDeclaration[] = [],
): AppletSettingsTab[] | undefined {
  if (value === undefined) return;
  const invalid = (): never => {
    throw Error(hostText('services.providers.invalidDeclaration'));
  };
  if (!Array.isArray(value) || !value.length) return invalid();
  const ids = new Set<string>(),
    usedSections = new Set<string>(),
    usedProviders = new Set<string>();
  return value.map((tab) => {
    if (
      !tab ||
      typeof tab !== 'object' ||
      Array.isArray(tab) ||
      Object.keys(tab).some(
        (key) =>
          ![
            'id',
            'title',
            'icon',
            'sections',
            'provider',
            'toolbarPanel',
            'toolbarList',
            'toolbarSection',
          ].includes(key),
      ) ||
      typeof tab.id !== 'string' ||
      !/^[a-z][a-z0-9-]*$/.test(tab.id) ||
      ids.has(tab.id) ||
      typeof tab.title !== 'string' ||
      !tab.title.trim() ||
      (tab.toolbarPanel !== undefined &&
        (!tab.provider || !isProviderIdentifier(tab.toolbarPanel))) ||
      (tab.toolbarList !== undefined &&
        (!tab.provider ||
          tab.toolbarPanel !== undefined ||
          !isProviderIdentifier(tab.toolbarList))) ||
      (tab.icon !== undefined && !settingsTabIcons.includes(tab.icon)) ||
      !Array.isArray(tab.sections) ||
      (tab.toolbarSection !== undefined &&
        (!tab.provider ||
          tab.toolbarPanel !== undefined ||
          tab.toolbarList !== undefined ||
          !tab.sections.includes(tab.toolbarSection)))
    )
      return invalid();
    ids.add(tab.id);
    for (const id of tab.sections) {
      if (typeof id !== 'string' || !sections.some((s) => s.id === id) || usedSections.has(id))
        return invalid();
      usedSections.add(id);
    }
    if (tab.provider !== undefined) {
      if (
        typeof tab.provider !== 'string' ||
        usedProviders.has(tab.provider) ||
        !providers.some((p) => p.tabs.some((t) => p.id + '/' + t.id === tab.provider))
      )
        return invalid();
      usedProviders.add(tab.provider);
    }
    return {
      id: tab.id,
      title: tab.title,
      sections: [...tab.sections],
      ...(tab.provider ? { provider: tab.provider } : {}),
      ...(tab.toolbarList ? { toolbarList: tab.toolbarList } : {}),
      ...(tab.toolbarPanel ? { toolbarPanel: tab.toolbarPanel } : {}),
      ...(tab.toolbarSection ? { toolbarSection: tab.toolbarSection } : {}),
      ...(tab.icon ? { icon: tab.icon } : {}),
    };
  });
}

export function appletSettingsTabs(
  applet: Pick<ExtensionManifest, 'settingsTabs' | 'settingsProviders'>,
) {
  const providerTabs = (applet.settingsProviders ?? []).flatMap((p) =>
    p.tabs.map((t) => ({
      id: p.id + '/' + t.id,
      title: t.title,
      provider: p.id + '/' + t.id,
    })),
  );
  return applet.settingsTabs
    ? [
        ...applet.settingsTabs,
        ...providerTabs.filter((t) => !applet.settingsTabs!.some((s) => s.provider === t.provider)),
      ]
    : providerTabs;
}

/** Unassigned/new sections and common host fields remain reachable on the first tab. */
export function sectionOnAppletTab(
  applet: Pick<ExtensionManifest, 'settingsTabs'>,
  tabId: string | undefined,
  sectionId: string,
) {
  if (!applet.settingsTabs?.length) return true;
  const first = applet.settingsTabs[0];
  const owner = applet.settingsTabs.find((t) => t.sections.includes(sectionId));
  return (owner ?? first).id === (tabId || first.id);
}
