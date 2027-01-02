import { hostText } from '../../../shared/i18n';
import { jsonObject } from '../../../shared/custom-commands';
import type { AppletCommand, ExtensionManifest, Settings } from '../../../shared/contracts';
export interface ProviderCommandRegistration {
  revision: string;
  configuration: string;
  commands: Map<string, { available: boolean; disabledReason?: string }>;
}
/** Persisted declarations determine identity/public access; runtime only supplies availability. */
export function providerCommands(
  manifest: ExtensionManifest,
  settings: Settings,
  running: boolean,
  registrations = new Map<string, ProviderCommandRegistration>(),
): AppletCommand[] {
  const result: AppletCommand[] = [],
    ids = new Set<string>();
  for (const declaration of manifest.commandCollections ?? []) {
    let rows: unknown = settings.extensions[manifest.id]?.settings[declaration.settingKey];
    for (const key of declaration.path) rows = jsonObject(rows) ? rows[key] : undefined;
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (
        !jsonObject(row) ||
        typeof row[declaration.idKey] !== 'string' ||
        !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(String(row[declaration.idKey])) ||
        typeof row[declaration.titleKey] !== 'string' ||
        !String(row[declaration.titleKey]).trim() ||
        typeof row[declaration.enabledKey] !== 'boolean'
      )
        continue;
      const rowId = String(row[declaration.idKey]),
        id = `${manifest.id}.${declaration.prefix}.${rowId}`;
      if (ids.has(id)) throw Error(hostText('services.providers.invalidDeclaration'));
      ids.add(id);
      const registered = registrations.get(declaration.id);
      const status =
        registered?.configuration ===
        JSON.stringify(settings.extensions[manifest.id]?.settings[declaration.settingKey])
          ? registered.commands.get(id)
          : undefined;
      const available =
        running && row[declaration.enabledKey] === true && status?.available === true;
      result.push({
        id,
        title: String(row[declaration.titleKey]),
        description: typeof row.description === 'string' ? row.description : undefined,
        category: typeof row.category === 'string' ? row.category : undefined,
        automation:
          declaration.allowAutomation &&
          !!declaration.automationKey &&
          row[declaration.automationKey] === true,
        available,
        disabledReason: available
          ? undefined
          : (status?.disabledReason ?? hostText('services.providers.unavailable')),
        completion: declaration.completion,
        collection: {
          id: declaration.id,
          rowId,
          providerId: declaration.settingsProvider,
          tab: declaration.tab,
          serviceContract: declaration.serviceContract,
          editAction: declaration.editAction,
        },
      });
    }
  }
  return result;
}
