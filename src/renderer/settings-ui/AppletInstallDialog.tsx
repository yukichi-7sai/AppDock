import { useEffect, useId, useRef, useState } from 'react';
import type { CatalogRelease } from '../../shared/applet-catalog';
import type { AppletPackagePreviewResult } from '../../shared/applet-packages';
import { Icon } from '../../shared/ui-icons';
import { useHostTranslation } from '../HostTranslation';
import { SettingsDialog } from './SettingsModal';
import { SettingsField } from './SettingsSections';
import { SettingsInput } from './SettingsInput';
import {
  applyAppletPackage as applyPackage,
  type AppletActionInvoker as Invoke,
} from './AppletPackageDialogs';

export function AppletInstallDialog({
  invoke,
  close,
  release,
}: {
  invoke: Invoke;
  close(): void;
  release?: CatalogRelease;
}) {
  const { t: translate } = useHostTranslation();
  const errorId = useId();
  const [source, setSource] = useState(release?.source ?? '');
  const [choosing, setChoosing] = useState(false);
  const [checking, setChecking] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const active = useRef(true);
  const previewActive = useRef(false);
  const currentPlan = useRef<string | undefined>(undefined);
  const invokeRef = useRef(invoke);
  invokeRef.current = invoke;
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (previewActive.current)
        void invokeRef.current('cancelAppletPackagePreview').catch(() => {});
      if (currentPlan.current)
        void invokeRef.current('discardAppletPackage', [currentPlan.current]).catch(() => {});
    };
  }, []);
  return (
    <SettingsDialog
      title={translate('settings.appletManagementSettings.install')}
      className="applet-install-dialog"
      onClose={() => {
        if (!currentPlan.current) close();
      }}
      valid={!choosing}
      applyLabel={translate('settings.appletManagementSettings.installRestart')}
      message={checking ? translate('settings.appletManagementSettings.downloading') : ''}
      errorTarget={translate('settings.appletManagementSettings.source')}
      description={translate('settings.appletManagementSettings.sourceHint')}
      cancelWhilePending={checking}
      closeAfterApply={false}
      onApply={async () => {
        // Read the current field at the explicit action, including a pending blur commit.
        const location = release?.source ?? input.current?.value ?? source;
        setSource(location);
        previewActive.current = true;
        setChecking(true);
        try {
          const result = (await invoke('prepareAppletInstall', [
            location,
          ])) as AppletPackagePreviewResult;
          previewActive.current = false;
          if (!result || 'cancelled' in result) return;
          if ('error' in result) throw Error(result.error);
          if (!active.current) {
            await invokeRef.current('discardAppletPackage', [result.planId]);
            return;
          }
          currentPlan.current = result.planId;
          if (release && (result.id !== release.id || result.version !== release.version))
            throw Error(translate('settings.appletCatalog.changed'));
          setChecking(false);
          await applyPackage(invoke, result.planId);
          currentPlan.current = undefined;
          if (active.current) close();
        } finally {
          previewActive.current = false;
          if (active.current) setChecking(false);
          if (currentPlan.current) {
            void invokeRef.current('discardAppletPackage', [currentPlan.current]).catch(() => {});
            currentPlan.current = undefined;
          }
        }
      }}
    >
      {(_ready, setError, { error }) => (
        <>
          <SettingsField
            title={translate('settings.appletManagementSettings.source')}
            description={
              release
                ? `${release.displayName} · ${release.version}`
                : translate('settings.appletManagementSettings.location')
            }
            error={error}
            hint={release ? undefined : translate('settings.appletManagementSettings.locationHint')}
          >
            <div className="applet-install-source">
              <SettingsInput
                ref={input}
                id={`${errorId}-source`}
                aria-label={translate('settings.appletManagementSettings.locationLabel')}
                aria-invalid={!!error}
                value={source}
                disabled={choosing}
                readOnly={!!release}
                commitOn="blur-or-enter"
                data-initial-focus
                placeholder={translate('settings.appletManagementSettings.locationPlaceholder')}
                onChange={(event) => setSource(event.target.value)}
              />
              {!release && (
                <button
                  type="button"
                  className="settings-list-icon"
                  title={translate('settings.appletManagementSettings.selectFolder')}
                  aria-label={translate('settings.appletManagementSettings.selectFolder')}
                  disabled={choosing}
                  onClick={() => {
                    setChoosing(true);
                    void invoke('chooseAppletInstallDirectory')
                      .then((raw) => {
                        if (!active.current) return;
                        const result = raw as { error?: string; path?: string };
                        if (result.error) setError(result.error);
                        else if (result.path) setSource(result.path);
                      })
                      .catch((reason) => {
                        if (active.current)
                          setError(reason instanceof Error ? reason.message : String(reason));
                      })
                      .finally(() => {
                        if (active.current) setChoosing(false);
                      });
                  }}
                >
                  <Icon name="folder" />
                </button>
              )}
            </div>
          </SettingsField>
        </>
      )}
    </SettingsDialog>
  );
}
