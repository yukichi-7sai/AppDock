import { useEffect, useRef, useState } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { SettingsCopyButton } from '../settings-ui/SettingsCopyButton';
import { PageNavigationLink } from '../settings-ui/PageNavigationLink';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { SettingsInput } from '../settings-ui/SettingsInput';
import { useSettingsControls } from '../settings-ui/api';
import { Toggle } from '../settings-ui/Toggle';
import type {
  AutomationAction,
  AutomationReceiver,
  AutomationState,
} from '../../shared/automation';
import { SettingsSection, SettingsField, SettingsActions } from '../settings-ui/SettingsSections';
import { SettingsStatusLabels } from '../settings-ui/SettingsStatusLabels';
import { useSettingsFeedback } from '../settings-ui/SettingsStatus';
import { CodexSettings } from './CodexSettings';
import { McpServerSettings } from './McpServerSettings';

export function McpReceiverSettings({
  state,
  receiver,
  onOpenTools,
}: {
  state?: AutomationState;
  receiver: AutomationReceiver;
  onOpenTools(): void;
}) {
  const { t: translate } = useHostTranslation();
  const settingsControls = useSettingsControls();
  const clientReceiver = receiver === 'mcp' ? undefined : receiver;
  const anchor = (key: string) => clientReceiver
    ? settingAnchor('ai-tools', `${clientReceiver}.${key}`) : settingAnchor('mcp-server', key);
  const listener = clientReceiver ? state?.[clientReceiver] : state;
  const [showReload, setShowReload] = useState(false);
  const [operating, setOperating] = useState(false);
  const busy = operating || listener?.starting === true;
  const [error, setError] = useState('');
  const [port, setPort] = useState(String(listener?.port ?? 0));
  const operation = useRef(Promise.resolve());
  const pending = useRef(0);
  useEffect(() => {
    setShowReload(false);
    if (listener) return;
    const timer = window.setTimeout(() => setShowReload(true), 1000);
    return () => window.clearTimeout(timer);
  }, [!!listener]);
  useEffect(() => setPort(String(listener?.port ?? 0)), [listener?.port]);
  async function run(action: AutomationAction, preserve?: 'enabled' | 'port') {
    pending.current++;
    setOperating(true);
    const result = operation.current.then(async () => {
      setError('');
      try {
        if (action.kind === 'configure' && preserve) {
          const latest = (await settingsControls.automation({ kind: 'status' })).state;
          const current = clientReceiver ? latest[clientReceiver] : latest;
          action = { ...action, [preserve]: current[preserve] };
        }
        return await settingsControls.automation(action);
      } catch (error) {
        setError(String(error));
      } finally {
        pending.current--;
        if (!pending.current) setOperating(false);
      }
    });
    operation.current = result.then(() => {});
    return result;
  }
  const title = translate(
    receiver === 'codex'
      ? 'settings.codexSettings.title'
      : receiver === 'antigravity'
        ? 'settings.antigravitySettings.title'
        : 'settings.mcpServerSettings.title',
  );
  useSettingsFeedback({
    error:
      error || listener?.error || (clientReceiver ? state?.[clientReceiver].registrationError : undefined),
    busy,
    target: title,
    message: !listener && !error ? translate('settings.codexSettings.loading') : '',
  });
  if (!state || !listener)
    return showReload || error || busy ? (
      <div className="settings-sections">
        <button disabled={busy} onClick={() => void run({ kind: 'status' })}>
          {translate('settings.codexSettings.reload')}
        </button>
      </div>
    ) : null;
  const defaultPort = clientReceiver ? state.defaults[clientReceiver].port : state.defaults.port;
  const configure = (enabled: boolean, nextPort: number) =>
    void run({ kind: 'configure', receiver, enabled, port: nextPort }, 'port');
  const lastConnection = (value?: string) =>
    value
      ? translate('settings.codexSettings.lastConnectionAt', {
          value: new Date(value).toLocaleString(),
        })
      : translate('settings.codexSettings.never');
  const portField = (
    <SettingsField
      {...anchor('connection')}
      title={translate('settings.codexSettings.port')}
      resettable={{
        value: { input: port, saved: listener.port },
        defaultValue: {
          input: String(defaultPort),
          saved: defaultPort,
        },
        defaultLabel: String(defaultPort),
        disabled: busy,
        onReset: async () => {
          const reply = await run(
            {
              kind: 'configure',
              receiver,
              enabled: listener.enabled,
              port: defaultPort,
            },
            'enabled',
          );
          if (!reply) return false;
          setPort(String(clientReceiver ? reply.state[clientReceiver].port : reply.state.port));
        },
      }}
      hint={translate('settings.codexSettings.portHint')}
      description={
        clientReceiver
          ? translate('settings.codexSettings.portEndpoint', {
              value: listener.endpoint || translate('settings.codexSettings.endpointPending'),
            })
          : undefined
      }
    >
      <SettingsInput
        type="number"
        min={0}
        max={65535}
        step={1}
        aria-label={translate('settings.codexSettings.port')}
        value={port}
        disabled={busy}
        onChange={(e) => {
          const value = e.target.value;
          setPort(value);
          if (!/^\d+$/.test(value)) {
            setError(translate('services.automation.invalidPort'));
            return;
          }
          void run(
            { kind: 'configure', receiver, enabled: listener.enabled, port: Number(value) },
            'enabled',
          ).then((reply) => {
            if (reply)
              setPort(
                String(clientReceiver ? reply.state[clientReceiver].port : reply.state.port),
              );
          });
        }}
      />
    </SettingsField>
  );
  return (
    <section className="settings-sections codex-settings" aria-label={title}>
      <SettingsSection
        title={translate('settings.codexSettings.connection')}
        hint={translate(
          receiver === 'codex'
            ? 'settings.codexSettings.connectionHint'
            : receiver === 'antigravity'
              ? 'settings.antigravitySettings.connectionHint'
              : 'settings.mcpServerSettings.connectionHint',
        )}
      >
        {clientReceiver ? (
          <>
            <SettingsField
              title={translate(
                clientReceiver === 'codex'
                  ? 'settings.codexSettings.registration'
                  : 'settings.antigravitySettings.registration',
              )}
            >
              <SettingsStatusLabels
                labels={[
                  translate(
                    state[clientReceiver].registration === 'registered'
                      ? 'settings.codexSettings.registered'
                      : state[clientReceiver].registration === 'conflict'
                        ? 'settings.codexSettings.attention'
                        : 'settings.codexSettings.unregistered',
                  ),
                ]}
              />
            </SettingsField>
            <SettingsField
              title={translate(
                clientReceiver === 'codex'
                  ? 'settings.codexSettings.codexConnection'
                  : 'settings.antigravitySettings.connection',
              )}
            >
              <SettingsStatusLabels labels={[lastConnection(listener.lastClientAt)]} />
            </SettingsField>
          </>
        ) : (
          <SettingsField title={translate('settings.mcpServerSettings.connectionStatus')}>
            <SettingsStatusLabels
              labels={[
                translate('settings.mcpServerSettings.localConnection', {
                  value: lastConnection(state.lastLocalClientAt),
                }),
                translate('settings.mcpServerSettings.networkConnection', {
                  value: lastConnection(state.lastNetworkClientAt),
                }),
              ]}
            />
          </SettingsField>
        )}
        <SettingsField
          title={translate('settings.codexSettings.enable')}
          description={translate('settings.codexSettings.serverState', {
            value: translate(
              listener.running
                ? 'settings.codexSettings.running'
                : listener.starting
                  ? 'settings.codexSettings.starting'
                  : listener.enabled
                    ? 'settings.codexSettings.startFailed'
                    : 'settings.codexSettings.stopped',
            ),
          })}
          hint={translate('settings.codexSettings.runningHint')}
          {...anchor('automation')}
        >
          <Toggle
            label={translate(
              receiver === 'codex'
                ? 'settings.codexSettings.enableLabel'
                : receiver === 'antigravity'
                  ? 'settings.antigravitySettings.enableLabel'
                  : 'settings.mcpServerSettings.enableLabel',
            )}
            checked={listener.enabled}
            disabled={busy}
            onChange={(enabled) => configure(enabled, listener.port)}
          />
        </SettingsField>
        {listener.enabled && !listener.running && !listener.starting && (
          <SettingsField
            title={translate('settings.codexSettings.retryTitle')}
            description={translate('settings.codexSettings.retryDescription')}
          >
            <SettingsActions>
              <button disabled={busy} onClick={() => void run({ kind: 'retryStart', receiver })}>
                {translate('settings.codexSettings.retry')}
              </button>
            </SettingsActions>
          </SettingsField>
        )}
        <SettingsField
          title={translate('settings.mcpToolModules.title')}
          hint={translate('settings.mcpToolModules.description')}
          {...anchor('mcp-tools')}
        >
          <SettingsActions>
            <PageNavigationLink
              kind="setting"
              label={translate('settings.mcpToolModules.open')}
              onOpen={onOpenTools}
            />
          </SettingsActions>
        </SettingsField>
        {!clientReceiver && (
          <SettingsField
            title={translate('settings.codexSettings.endpoints')}
            hint={translate('settings.codexSettings.endpointsHint')}
          >
            {[...new Set([state.endpoint, ...state.networkEndpoints].filter(Boolean))].map(
              (endpoint) => (
                <SettingsActions key={endpoint} className="codex-network-endpoint">
                  <span className="settings-badge">
                    {translate(
                      endpoint === state.endpoint
                        ? 'settings.mcpServerSettings.localEndpoint'
                        : 'settings.mcpServerSettings.networkEndpoint',
                    )}
                  </span>
                  <SettingsInput
                    aria-label={translate('settings.codexSettings.endpoint', { endpoint })}
                    readOnly
                    value={endpoint}
                  />
                  <SettingsCopyButton
                    disabled={busy || !state.running}
                    label={translate('settings.codexSettings.copyEndpoint')}
                    feedbackKey={endpoint}
                    onCopy={async () => !!(await run({ kind: 'copyEndpoint', endpoint }))}
                  />
                </SettingsActions>
              ),
            )}
          </SettingsField>
        )}
      </SettingsSection>
      {clientReceiver ? (
        <CodexSettings
          receiver={clientReceiver}
          state={state[clientReceiver]}
          defaults={state.defaults[clientReceiver]}
          busy={busy}
          run={run}
        >
          {portField}
        </CodexSettings>
      ) : (
        <McpServerSettings state={state} busy={busy} run={run}>
          {portField}
        </McpServerSettings>
      )}
    </section>
  );
}
