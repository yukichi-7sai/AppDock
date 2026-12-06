import { useRef, useState } from 'react';
import {
  extensionEnablementKinds,
  type ExtensionEnablementKind,
  type ExtensionEnablementScope,
  type ExtensionEnablementSettings as EnablementSettings,
} from '../../shared/extension-enablement';
import { useHostTranslation } from '../HostTranslation';
import { SettingsSelect } from '../settings-ui/SettingsInput';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { SettingsField, SettingsSection } from '../settings-ui/SettingsSections';
import { useSettingsFeedback } from '../settings-ui/SettingsStatus';
import { settingAnchor } from '../settings-ui/setting-anchor';

export function ExtensionEnablementSettings({
  model,
  busy,
  invoke,
}: {
  model: EnablementSettings;
  busy: boolean;
  invoke(name: string, args?: unknown[]): Promise<unknown>;
}) {
  const { t } = useHostTranslation();
  const running = useRef(false);
  const [error, setError] = useState('');
  useSettingsFeedback({ error });
  const [confirmation, confirm] = useState<{
    kind: ExtensionEnablementKind;
    revision: number;
    opener: HTMLSelectElement;
  }>();
  const save = async (
    kind: ExtensionEnablementKind,
    scope: ExtensionEnablementScope,
    revision: number,
    initialize: boolean,
  ) => {
    if (running.current) return;
    running.current = true;
    setError('');
    try {
      await invoke('setExtensionEnablementScope', [kind, scope, revision, initialize]);
    } finally {
      running.current = false;
    }
  };
  return (
    <div className="settings-form settings-sections">
      <SettingsSection title={t('settings.extensionEnablement.scopeSection')}>
        {!model.writable && <p role="status">{t('settings.extensionEnablement.unavailable')}</p>}
        {extensionEnablementKinds.map((kind) => {
          const group = model.groups[kind];
          const title = t(`settings.extensionEnablement.${kind}`);
          return (
            <SettingsField
              key={kind}
              {...settingAnchor('extension-enablement', kind)}
              title={title}
              hint={t(`settings.extensionEnablement.${kind}Hint`)}
              description={
                group.scope === 'device' && group.sharedExists
                  ? t('settings.extensionEnablement.joinDescription')
                  : undefined
              }
            >
              <SettingsSelect
                aria-label={title}
                value={group.scope}
                disabled={busy || !model.writable}
                onChange={(event) => {
                  const scope = event.currentTarget.value as ExtensionEnablementScope;
                  if (scope === group.scope || running.current) return;
                  if (scope === 'shared' && !group.sharedExists) {
                    confirm({ kind, revision: model.revision, opener: event.currentTarget });
                    return;
                  }
                  void save(kind, scope, model.revision, false).catch((reason) => {
                    setError(reason instanceof Error ? reason.message : String(reason));
                  });
                }}
              >
                <option value="device">{t('settings.extensionEnablement.device')}</option>
                <option value="shared">{t('settings.storage.shared')}</option>
              </SettingsSelect>
            </SettingsField>
          );
        })}
      </SettingsSection>
      {confirmation && (
        <SettingsDialog
          title={t('settings.extensionEnablement.initializeTitle')}
          returnFocus={confirmation.opener}
          focusCancel
          applyLabel={t('settings.switchApply')}
          onClose={() => confirm(undefined)}
          onApply={() => save(confirmation.kind, 'shared', confirmation.revision, true)}
        >
          <p>
            {t('settings.extensionEnablement.initializeDescription', {
              target: t(`settings.extensionEnablement.${confirmation.kind}`),
            })}
          </p>
        </SettingsDialog>
      )}
    </div>
  );
}
