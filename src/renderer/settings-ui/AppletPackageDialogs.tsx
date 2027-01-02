import type { AppletPackagePlan } from '../../shared/applet-packages';
import { useHostTranslation } from '../HostTranslation';
import { SettingsDialog } from './SettingsModal';

export type AppletActionInvoker = (name: string, args?: unknown[]) => Promise<unknown>;

/** A lost handoff response must not cause a second package operation. */
export async function applyAppletPackage(invoke: AppletActionInvoker, id: string) {
  try {
    const result = (await invoke('applyAppletPackage', [id])) as { error?: string } | undefined;
    if (result?.error) throw Error(result.error);
    return result;
  } catch (error) {
    const status = (await invoke('appletPackageStatus', [id]).catch(() => undefined)) as
      | { status?: string; result?: { ok?: boolean } }
      | undefined;
    if (status?.status === 'handed-off' || (status?.status === 'completed' && status.result?.ok))
      return status;
    throw error;
  }
}

export function AppletUninstallDialog({
  plan,
  invoke,
  onClose,
  returnFocus,
}: {
  plan: AppletPackagePlan;
  invoke: AppletActionInvoker;
  onClose(): void;
  returnFocus?: HTMLElement | null;
}) {
  const { t } = useHostTranslation();
  return (
    <SettingsDialog
      returnFocus={returnFocus}
      title={t('settings.appletManagementSettings.uninstallTitle')}
      applyAppearance="destructive"
      applyLabel={t('settings.appletManagementSettings.uninstallRestart')}
      onClose={() => {
        void invoke('discardAppletPackage', [plan.planId]).catch(() => {});
        onClose();
      }}
      onApply={() => applyAppletPackage(invoke, plan.planId)}
    >
      <p>
        {t('settings.appletManagementSettings.uninstallConfirm', {
          name: plan.name,
          version: plan.version,
        })}
      </p>
      <p>{t('settings.appletManagementSettings.uninstallHint')}</p>
      {!!plan.collectionPageCount && (
        <p>{t('settings.appletManagementSettings.collectionPagesHint', { count: plan.collectionPageCount })}</p>
      )}
    </SettingsDialog>
  );
}
