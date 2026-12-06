import { useHostTranslation } from '../HostTranslation';
import {
  externalShortcutScope,
  externalShortcutScopes,
  type Keybinding,
} from '../../shared/keybindings';
import { BindingEditorPanel } from './BindingEditorLayout';
import { CommandConditionDetails, useConditionProcesses } from './CommandConditionDetails';
import { SettingsField } from './SettingsSections';
import { ShortcutConditionField } from './ShortcutFields';
import { SettingsMcpScope } from './SettingsMcpAccess';

/** One condition editor and scope-transition policy for keys, mouse and touchpad. */
export function CommandConditionEditor({
  when,
  onChange,
  ownerTitle,
  applets,
  draft,
  inherit,
}: {
  when: Keybinding['when'];
  onChange(when: Keybinding['when']): void;
  ownerTitle?: string;
  applets: { id: string; title: string }[];
  draft: ReturnType<typeof useConditionProcesses>;
  inherit?: { label: string; selected: boolean; onSelect(): void };
}) {
  const { t } = useHostTranslation();
  const label = inherit
    ? t('commands.defaults.enabled')
    : t('settings.gestureBindingDialog.scopeLabel');
  const selectScope = (scope: Keybinding['when']['scope'], appletIds: string[] = []) =>
    onChange({
      scope,
      appletIds,
      ...(when.processes === undefined ? {} : { processes: [] }),
      ...(scope === 'global' && when.excludeTaskbar !== undefined
        ? { excludeTaskbar: when.excludeTaskbar }
        : {}),
      ...(scope === 'global' && when.excludeExplorer !== undefined
        ? { excludeExplorer: when.excludeExplorer }
        : {}),
      ...(scope === 'global' && when.excludeDesktop !== undefined
        ? { excludeDesktop: when.excludeDesktop }
        : {}),
    });
  return (
    <SettingsMcpScope fieldKey="when">
      <BindingEditorPanel title={inherit ? label : t('settings.gestureBindingDialog.scope')}>
        <SettingsField
          className="binding-condition-scope"
          title={label}
          hint={inherit ? t('commands.defaults.hint') : undefined}
        >
          <ShortcutConditionField
            presentation="buttons"
            value={
              inherit?.selected
                ? { scope: 'default', appletIds: [] }
                : {
                    scope: externalShortcutScope(when.scope) ? 'global' : when.scope,
                    appletIds: when.appletIds,
                  }
            }
            selectedScope={inherit?.selected ? 'default' : when.scope}
            allowDefault={!!inherit}
            defaultLabel={inherit?.label}
            extraScopes={externalShortcutScopes.slice()}
            onExtraScope={(scope) => selectScope(scope as Keybinding['when']['scope'])}
            label={label}
            ownerTitle={ownerTitle}
            applets={applets}
            onChange={(next) => {
              if (next.scope === 'default') inherit?.onSelect();
              else selectScope(next.scope, next.appletIds);
            }}
          />
        </SettingsField>
        {!inherit?.selected && (
          <CommandConditionDetails when={when} onChange={onChange} draft={draft} />
        )}
      </BindingEditorPanel>
    </SettingsMcpScope>
  );
}
