import { useState } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { Icon } from '../../shared/ui-icons';
import {
  touchpadConnectionTypes,
  setTouchpadConnection,
  touchpadWindowsEnabled,
  touchpadWindowsId,
  type TouchpadGestureSettings,
  type TouchpadSnapshot,
} from '../../shared/touchpad-gestures';
import { SettingsField, SettingsActions } from '../settings-ui/SettingsSections';
import { ActionButton } from '../ui/controls/ActionButton';
import { ExternalLink } from '../settings-ui/ExternalLink';
import { GestureActionIcon, type GestureAction } from '../settings-ui/GestureActionIcon';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { buttonGroupProps } from '../ui/item-navigation/ButtonGroupNavigation';
import '../settings-ui/binding-editor.css';
import './touchpad-connections.css';

export function TouchpadConnections({
  value,
  change,
  snapshot,
  invoke,
}: {
  value: TouchpadGestureSettings;
  change(patch: Partial<TouchpadGestureSettings>): void | Promise<boolean>;
  snapshot?: TouchpadSnapshot;
  invoke(name: string, args?: unknown[]): Promise<unknown>;
}) {
  const { t } = useHostTranslation();
  const [pending, setPending] = useState(false);
  const busy = pending || !snapshot || snapshot.busy;
  const run = async (work: () => void | Promise<unknown>) => {
    if (busy) return;
    setPending(true);
    try {
      await work();
    } finally {
      setPending(false);
    }
  };
  const attention = touchpadConnectionTypes.flatMap(([id, title]) => {
    const state = snapshot?.statuses.find(
      (row) =>
        touchpadWindowsId(row.gesture) === id &&
        ['conflict', 'unavailable', 'error'].includes(row.state),
    );
    return state ? [{ id, title, state }] : [];
  });
  return (
    <>
      <SettingsField
        data-testid="touchpad-inputs"
        title={t('settings.touchpadRaw.inputs')}
        storageBadge="device"
        hint={t('settings.touchpadRaw.inputsHint')}
        description={
          !snapshot
            ? t('corePlugins.touchpadConnectionsInactive')
            : snapshot.receiver
              ? snapshot.receiver.error ||
                t(
                  snapshot.receiver.registered
                    ? 'settings.touchpadRaw.receiverState'
                    : 'settings.touchpadRaw.receiverStopped',
                  { count: snapshot.receiver.devices },
                )
              : undefined
        }
        {...settingAnchor('touchpad-gestures', 'inputs')}
      >
        <div className="gesture-input-picker touchpad-connections">
          <ExternalLink
            href="ms-settings:devices-touchpad"
            onOpen={() => void invoke('touchpad.openWindows')}
          >
            {t('settings.touchpadOptions.openWindowsSettings')}
          </ExternalLink>
          {(['three', 'four'] as const).map((prefix) => (
            <div key={prefix} className="touchpad-connection-group">
              <strong>{t(`settings.bindingEditor.${prefix}`)}</strong>
              <div
                className="gesture-choice-grid touchpad-connection-buttons"
                role="group"
                aria-label={t(`settings.bindingEditor.${prefix}`)}
                {...buttonGroupProps('horizontal')}
              >
                {touchpadConnectionTypes
                  .filter(([id]) => id.startsWith(prefix + '.'))
                  .map(([id, title]) => {
                    const enabled = touchpadWindowsEnabled(value.inputs, id);
                    const issue = attention.find((row) => row.id === id);
                    const action = id.split('.')[1] as GestureAction;
                    const label =
                      action === 'tap'
                        ? t('settings.bindingEditor.tap')
                        : title.replace(/^.*?:\s*/, '');
                    return (
                      <button
                        key={id}
                        type="button"
                        className="touchpad-connection"
                        {...settingAnchor('touchpad-gestures', 'input.' + id)}
                        tabIndex={0}
                        aria-label={title}
                        aria-pressed={enabled}
                        disabled={busy}
                        onClick={() =>
                          void run(() =>
                            change({ inputs: setTouchpadConnection(value.inputs, id, !enabled) }),
                          )
                        }
                      >
                        <span aria-hidden="true">
                          <GestureActionIcon action={action} />
                        </span>
                        {label}
                        {issue && (
                          <small
                            className="touchpad-connection-warning"
                            title={issue.state.message}
                            aria-label={issue.state.message}
                          >
                            <Icon name="info" size={14} />
                          </small>
                        )}
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>
      </SettingsField>
      {attention.map(({ id, title, state }) => (
        <SettingsField key={id} title={title} description={state.message}>
          <SettingsActions>
            <ActionButton
              pending={busy}
              onClick={() =>
                void run(() =>
                  invoke(
                    touchpadWindowsEnabled(value.inputs, id)
                      ? 'touchpad.reconnect'
                      : 'touchpad.restore',
                    [id],
                  ),
                )
              }
            >
              {t(
                touchpadWindowsEnabled(value.inputs, id)
                  ? 'settings.touchpadRaw.applyAgain'
                  : 'settings.touchpadRaw.restoreAgain',
              )}
            </ActionButton>
          </SettingsActions>
        </SettingsField>
      ))}
    </>
  );
}
