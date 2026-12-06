import { useEffect, useState, type ReactNode } from 'react';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { ActionButton } from '../ui/controls/ActionButton';
import { SettingsCopyButton } from '../settings-ui/SettingsCopyButton';
import { useSettingsControls } from '../settings-ui/api';
import { HostMessage, useHostTranslation } from '../HostTranslation';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { SettingsTextarea } from '../settings-ui/SettingsInput';
import { SettingsSection, SettingsField, SettingsActions } from '../settings-ui/SettingsSections';
import type { AutomationAction, AutomationState, McpAuthentication } from '../../shared/automation';

export function McpServerSettings({
  state,
  busy,
  run,
  children,
}: {
  state: AutomationState;
  busy: boolean;
  run(action: AutomationAction): Promise<unknown>;
  children: ReactNode;
}) {
  const { t: translate } = useHostTranslation();
  const settingsControls = useSettingsControls();
  const [confirmRotation, setConfirmRotation] = useState(false);
  const [tokenVersion, setTokenVersion] = useState(0);
  const savedHostnames = state.networkHostnames.join('\n');
  const [hostnames, setHostnames] = useState(savedHostnames);
  useEffect(() => setHostnames(savedHostnames), [savedHostnames]);
  function saveHostnames(value: string) {
    const names = value
      .split(/\r?\n/)
      .map((name) => name.trim())
      .filter(Boolean);
    if (JSON.stringify(names) !== JSON.stringify(state.networkHostnames))
      void run({ kind: 'setNetworkHostnames', hostnames: names });
  }
  const networkStatus =
    state.connectionScope !== 'network'
      ? translate('settings.codexSettings.networkDisabled')
      : state.starting
        ? translate('settings.codexSettings.starting')
        : !state.running
          ? translate('settings.codexSettings.serverStopped')
          : state.networkEndpoints.length === 0
            ? translate('settings.codexSettings.noEndpoints')
            : undefined;
  return (
    <SettingsSection
      title={translate('settings.codexSettings.networkConnection')}
      description={
        networkStatus && translate('settings.codexSettings.networkStatus', { value: networkStatus })
      }
      hint={translate('settings.codexSettings.networkSetup')}
      data-testid="mcp-connection-settings"
      {...settingAnchor('mcp-server', 'network')}
    >
      <SettingsField
        title={translate('settings.codexSettings.scope')}
        description={
          translate('settings.codexSettings.scopeHint') +
          (state.connectionScope === 'network'
            ? translate('settings.codexSettings.networkWarning')
            : '')
        }
        {...settingAnchor('mcp-server', 'connectionScope')}
      >
        <select
          aria-label={translate('settings.codexSettings.scope')}
          value={state.connectionScope}
          disabled={busy}
          onChange={(e) =>
            void run({ kind: 'setConnectionScope', scope: e.target.value as 'local' | 'network' })
          }
        >
          <option value="local">{translate('settings.codexSettings.localOnly')}</option>
          <option value="network">{translate('settings.codexSettings.network')}</option>
        </select>
      </SettingsField>
      {children}
      <SettingsField
        title={translate('settings.codexSettings.hosts')}
        hint={translate('settings.codexSettings.hostsHint')}
      >
        <SettingsTextarea
          aria-label={translate('settings.codexSettings.hosts')}
          value={hostnames}
          rows={3}
          disabled={busy}
          spellCheck={false}
          onChange={(e) => {
            setHostnames(e.target.value);
            saveHostnames(e.target.value);
          }}
        />
      </SettingsField>
      <SettingsField
        title={translate('settings.mcpServerSettings.authentication')}
        hint={translate('settings.mcpServerSettings.authenticationHint')}
        description={
          state.authentication === 'none'
            ? translate('settings.mcpServerSettings.noAuthenticationHint')
            : undefined
        }
        {...settingAnchor('mcp-server', 'authentication')}
      >
        <select
          aria-label={translate('settings.mcpServerSettings.authentication')}
          value={state.authentication}
          disabled={busy}
          onChange={(e) =>
            void run({
              kind: 'setAuthentication',
              authentication: e.target.value as McpAuthentication,
            })
          }
        >
          <option value="bearer">
            {translate('settings.mcpServerSettings.bearerAuthentication')}
          </option>
          <option value="none">{translate('settings.mcpServerSettings.noAuthentication')}</option>
        </select>
      </SettingsField>
      {state.authentication === 'bearer' && (
        <SettingsField
          title={translate('settings.codexSettings.token')}
          storageBadge="local"
          description={[
            translate('settings.codexSettings.tokenHint'),
            translate('settings.codexSettings.authManagementHint'),
          ].join(' ')}
        >
          <SettingsActions>
            <SettingsCopyButton
              disabled={busy || !state.canCopyToken}
              label={translate('settings.codexSettings.copyToken')}
              feedbackKey={String(tokenVersion)}
              onCopy={async () => !!(await run({ kind: 'copyToken' }))}
            />
            <ActionButton
              appearance="destructive"
              disabled={busy || !state.hasToken}
              onClick={() => setConfirmRotation(true)}
            >
              {translate('settings.mcpServerSettings.rotateToken')}
            </ActionButton>
          </SettingsActions>
        </SettingsField>
      )}
      {state.authentication === 'bearer' && (
        <SettingsSection
          variant="group"
          title={translate('settings.codexSettings.authExamples')}
          description={translate('settings.codexSettings.authExamplesHint')}
          hint={translate('settings.codexSettings.tokenSetup')}
        >
          <SettingsField
            title={translate('settings.codexSettings.environment')}
            description={
              <HostMessage
                message="settings.codexSettings.environmentInstructions"
                values={{
                  variable: <code>MCP_BEARER_TOKEN</code>,
                  break: <br />,
                  scheme: <code>Bearer </code>,
                }}
              />
            }
          />
          <SettingsField
            title={translate('settings.codexSettings.header')}
            description={
              <>
                {translate('settings.codexSettings.headerKey')}
                <code>Authorization</code>
                <br />
                {translate('settings.codexSettings.headerValue')}
                <code>{translate('settings.codexSettings.bearerExample')}</code>
                <br />
                <HostMessage
                  message="settings.codexSettings.headerInstructions"
                  values={{
                    scheme: <code>Bearer</code>,
                    token: <code>{translate('settings.codexSettings.tokenPlaceholder')}</code>,
                  }}
                />
              </>
            }
          />
        </SettingsSection>
      )}
      {confirmRotation && (
        <SettingsDialog
          title={translate('settings.mcpServerSettings.rotateToken')}
          description={translate('settings.mcpServerSettings.rotateTokenConfirmation')}
          applyLabel={translate('settings.mcpServerSettings.rotateToken')}
          applyAppearance="destructive"
          onClose={() => setConfirmRotation(false)}
          onApply={async () => {
            await settingsControls.automation({ kind: 'rotateToken' });
            setTokenVersion((version) => version + 1);
          }}
        >
          {null}
        </SettingsDialog>
      )}
    </SettingsSection>
  );
}
