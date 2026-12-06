import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { SettingsInput } from '../settings-ui/SettingsInput';
import { useSettingsControls } from '../settings-ui/api';
import { SettingsSection, SettingsField, SettingsActions } from '../settings-ui/SettingsSections';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { ActionButton } from '../ui/controls/ActionButton';
import type {
  AutomationAction,
  AutomationReply,
  ClientIntegrationState,
  ClientRegistrationDefaults,
  ClientRegistrationReceiver,
} from '../../shared/automation';

export function CodexSettings({
  receiver = 'codex',
  state,
  defaults,
  busy,
  run,
  children,
}: {
  receiver?: ClientRegistrationReceiver;
  state: ClientIntegrationState;
  defaults: ClientRegistrationDefaults;
  busy: boolean;
  run(action: AutomationAction): Promise<AutomationReply | undefined>;
  children: ReactNode;
}) {
  const { t: translate } = useHostTranslation();
  const settingsControls = useSettingsControls();
  const antigravity = receiver === 'antigravity';
  const [file, setFile] = useState(state.configFile);
  const [name, setName] = useState(state.serverId);
  const [confirmation, setConfirmation] = useState<AutomationReply['registrationConfirmation']>();
  const [confirmRotation, setConfirmRotation] = useState(false);
  const registrationLocked = state.registration === 'registered';
  const returnFocus = useRef<HTMLElement | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const savedSelection = file === state.configFile && name === state.serverId;
  const canRegister = !busy && state.running && savedSelection;
  useEffect(() => setFile(state.configFile), [state.configFile]);
  useEffect(() => setName(state.serverId), [state.serverId]);
  async function registrationAction(kind: 'register' | 'unregister') {
    // A deferred input may still contain a draft when the click follows its blur.
    if (
      kind === 'register' &&
      (!canRegister ||
        fileInput.current?.value !== state.configFile ||
        nameInput.current?.value !== state.serverId)
    )
      return;
    returnFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setConfirmation((await run({ kind, receiver }))?.registrationConfirmation);
  }
  const configFileLabel = translate(
    antigravity ? 'settings.antigravitySettings.configFile' : 'settings.codexSettings.configFile',
  );
  const registrationNameLabel = translate(
    antigravity
      ? 'settings.antigravitySettings.registrationName'
      : 'settings.codexSettings.registrationName',
  );
  const registerLabel = translate(
    antigravity ? 'settings.antigravitySettings.register' : 'settings.codexSettings.register',
  );
  return (
    <>
      <SettingsSection
        title={translate(
          antigravity
            ? 'settings.antigravitySettings.registrationSection'
            : 'settings.codexSettings.registrationSection',
        )}
        data-testid={
          antigravity ? 'antigravity-integration-settings' : 'codex-integration-settings'
        }
        description={[
          !state.running ? translate('settings.codexSettings.enableFirst') : '',
          translate(
            antigravity
              ? 'settings.antigravitySettings.afterRegistration'
              : 'settings.codexSettings.afterRegistration',
          ),
          translate(
            antigravity
              ? 'settings.antigravitySettings.testHint'
              : 'settings.codexSettings.testHint',
          ),
        ]
          .filter(Boolean)
          .join(' ')}
        hint={translate(
          antigravity
            ? 'settings.antigravitySettings.registerHint'
            : 'settings.codexSettings.registerHint',
        )}
      >
        <SettingsField
          title={registerLabel}
          {...settingAnchor('ai-tools', `${receiver}.registration`)}
          description={
            !savedSelection ? translate('settings.codexSettings.unsavedSelection') : undefined
          }
        >
          <SettingsActions>
            <button
              className="primary"
              disabled={!canRegister}
              onClick={() => void registrationAction('register')}
            >
              {state.registration !== 'absent'
                ? translate('settings.codexSettings.repair')
                : registerLabel}
            </button>
            <button
              disabled={busy || !state.running}
              onClick={() => void run({ kind: 'test', receiver })}
            >
              {translate('settings.codexSettings.testLocal')}
            </button>
            <ActionButton
              appearance="destructive"
              disabled={busy || state.registration === 'absent'}
              onClick={() => void registrationAction('unregister')}
            >
              {translate('settings.codexSettings.unregister')}
            </ActionButton>
          </SettingsActions>
        </SettingsField>
        <SettingsField
          title={configFileLabel}
          resettable={{
            value: { input: file, saved: state.configFile },
            defaultValue: { input: defaults.configFile, saved: defaults.configFile },
            defaultLabel: defaults.configFile,
            disabled: busy || registrationLocked,
            onReset: async () => {
              const reply = await run({
                kind: 'selectConfig',
                receiver,
                file: defaults.configFile,
              });
              if (!reply) return false;
              setFile(reply.state[receiver].configFile);
            },
          }}
          hint={translate('settings.codexSettings.configFileHint')}
          description={[
            translate('settings.codexSettings.unsupportedTarget'),
            translate('settings.codexSettings.unregisterFirst'),
          ].join(' ')}
        >
          <SettingsInput
            ref={fileInput}
            aria-label={configFileLabel}
            value={file}
            disabled={busy || registrationLocked}
            spellCheck={false}
            onChange={(e) => {
              const file = e.target.value;
              setFile(file);
              void run({ kind: 'selectConfig', receiver, file }).then((reply) => {
                if (reply) setFile(reply.state[receiver].configFile);
              });
            }}
          />
        </SettingsField>
        <SettingsField
          title={registrationNameLabel}
          resettable={{
            value: { input: name, saved: state.serverId },
            defaultValue: { input: defaults.serverId, saved: defaults.serverId },
            defaultLabel: defaults.serverId,
            disabled: busy || registrationLocked,
            onReset: async () => {
              const reply = await run({ kind: 'selectName', receiver, name: defaults.serverId });
              if (!reply) return false;
              setName(reply.state[receiver].serverId);
            },
          }}
          hint={translate('settings.codexSettings.registrationNameHint')}
          description={translate('settings.codexSettings.unregisterFirst')}
        >
          <SettingsInput
            ref={nameInput}
            aria-label={registrationNameLabel}
            value={name}
            maxLength={64}
            disabled={busy || registrationLocked}
            spellCheck={false}
            onChange={(e) => {
              const name = e.target.value;
              setName(name);
              void run({ kind: 'selectName', receiver, name }).then((reply) => {
                if (reply) setName(reply.state[receiver].serverId);
              });
            }}
          />
        </SettingsField>
        {children}
        <SettingsField
          title={translate('settings.codexSettings.token')}
          description={translate(
            antigravity
              ? 'settings.antigravitySettings.localTokenHint'
              : 'settings.codexSettings.localTokenHint',
          )}
        >
          <SettingsActions>
            <ActionButton
              appearance="destructive"
              disabled={busy || !state.hasToken}
              onClick={() => setConfirmRotation(true)}
            >
              {translate('settings.mcpServerSettings.rotateToken')}
            </ActionButton>
          </SettingsActions>
        </SettingsField>
      </SettingsSection>
      {confirmRotation && (
        <SettingsDialog
          title={translate('settings.mcpServerSettings.rotateToken')}
          description={translate(
            antigravity
              ? 'settings.antigravitySettings.rotateTokenConfirmation'
              : 'settings.codexSettings.rotateTokenConfirmation',
          )}
          applyLabel={translate('settings.mcpServerSettings.rotateToken')}
          applyAppearance="destructive"
          onClose={() => setConfirmRotation(false)}
          onApply={async () => {
            await settingsControls.automation({ kind: 'rotateToken', receiver });
          }}
        >
          {null}
        </SettingsDialog>
      )}
      {confirmation && (
        <SettingsDialog
          title={translate(
            confirmation.kind === 'register'
              ? 'settings.codexSettings.confirmRepairTitle'
              : 'settings.codexSettings.confirmRemovalTitle',
          )}
          description={translate(
            confirmation.kind === 'register'
              ? 'settings.codexSettings.confirmRepairDescription'
              : 'settings.codexSettings.confirmRemovalDescription',
          )}
          applyLabel={translate(
            confirmation.kind === 'register'
              ? 'settings.codexSettings.repair'
              : 'settings.codexSettings.unregister',
          )}
          applyAppearance={confirmation.kind === 'unregister' ? 'destructive' : 'primary'}
          returnFocus={returnFocus.current}
          onClose={() => setConfirmation(undefined)}
          onApply={async () => {
            await settingsControls.automation({
              kind: confirmation.kind,
              receiver,
              confirmationId: confirmation.id,
            });
          }}
        >
          <SettingsField title={registrationNameLabel} description={confirmation.name} />
          <SettingsField title={configFileLabel} description={confirmation.configFile} />
        </SettingsDialog>
      )}
    </>
  );
}
