import { GenerationAuthentication } from './GenerationAuthentication';
import { GenerationServerId } from './GenerationServerId';
import { duplicateGenerationServerName } from '../../shared/generation-server-name';
import {
  GenerationConnectionTabs,
  GenerationConnectionPreset,
  GenerationConnectionUrl,
} from './GenerationConnectionEditor';
import { useId, useState } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { SettingsField, SettingsActions, SettingsSection } from '../settings-ui/SettingsSections';
import { SettingsInput, SettingsUrlInput } from '../settings-ui/SettingsInput';
import { TtsConnectionDetails } from './TtsConnectionDetails';
import { TtsSpeechFields } from './TtsSpeechFields';
import {
  applyTtsServerPreset,
  isTtsPresetCustomized,
  newTtsServer,
  ttsBaseUrl,
  ttsPresets,
  parseTtsServer,
  type TtsServer,
} from '../../shared/tts';
import './tts-connection-editor.css';
import '../settings-ui/server-connection-editor.css';

const tabs = ['connection', 'speech', 'details'] as const;
type EditorTab = (typeof tabs)[number];

export function TtsConnectionDialog({
  connections,
  original,
  copyFrom,
  status,
  invoke,
  onClose,
  generationUnavailable,
}: {
  connections: TtsServer[];
  original: TtsServer | null;
  copyFrom?: TtsServer;
  status?: { apiKeyConfigured: boolean; keyRevision: string };
  invoke(name: string, args?: unknown[]): Promise<unknown>;
  onClose(): void;
  generationUnavailable: boolean;
}) {
  const { t } = useHostTranslation();
  const id = useId();
  const [tab, setTab] = useState<EditorTab>('connection');
  const source = original ?? copyFrom;
  const [draft, setDraft] = useState(() =>
    structuredClone(
      source
        ? {
            ...source,
            ...(copyFrom ? { id: crypto.randomUUID() } : {}),
            authentication:
              source.authentication ??
              (status?.apiKeyConfigured ? ('bearer' as const) : ('none' as const)),
          }
        : newTtsServer(crypto.randomUUID()),
    ),
  );
  const copySource = copyFrom
    ? { connection: copyFrom, keyRevision: status?.keyRevision }
    : undefined;
  const [apiKey, setApiKey] = useState<string | undefined>();
  const [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const [detailsValid, setDetailsValid] = useState(true);
  const [extraBodyValid, setExtraBodyValid] = useState(true);
  const [fieldsValid, setFieldsValid] = useState(true);
  const change = (patch: Partial<TtsServer>) => setDraft((current) => ({ ...current, ...patch }));
  const savedKey =
    status?.apiKeyConfigured &&
    (() => {
      try {
        return ttsBaseUrl(draft.baseUrl) === source?.baseUrl;
      } catch {
        return false;
      }
    })();
  return (
    <SettingsDialog
      title={t(original ? 'settings.ttsServers.edit' : 'settings.ttsServers.add')}
      className="tts-connection-dialog server-connection-dialog"
      onClose={onClose}
      error={error}
      message={message}
      errorAction={
        !detailsValid && tab !== 'details' ? (
          <button
            type="button"
            onClick={() => {
              setTab('details');
              document.getElementById(`${id}-tab-details`)?.focus();
            }}
          >
            {t('settings.ttsEditor.checkDetails')}
          </button>
        ) : undefined
      }
      valid={detailsValid && fieldsValid}
      onApply={() => {
        try {
          parseTtsServer(draft);
        } catch (reason) {
          setTab(
            draft.model.length > 200 || draft.defaultVoice.length > 200 ? 'speech' : 'connection',
          );
          throw reason;
        }
        return invoke('ttsSaveConnection', [
          draft,
          original,
          apiKey,
          status?.keyRevision,
          copySource,
        ]);
      }}
    >
      <GenerationConnectionTabs<EditorTab>
        id={id}
        tabs={tabs}
        value={tab}
        change={setTab}
        label={(item) => t(`settings.ttsEditor.tab.${item}`)}
      />
      <SettingsSection
        className="server-editor-panel"
        variant="group"
        id={`${id}-panel-connection`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-connection`}
        hidden={tab !== 'connection'}
      >
        <div className="server-editor-grid">
          <SettingsField settingKey="name" title={t('settings.aiConnectionDialog.name')}>
            <SettingsInput
              data-initial-focus
              aria-label={t('settings.aiConnectionDialog.name')}
              value={draft.name}
              validation={{
                required: true,
                check: (value) =>
                  duplicateGenerationServerName(connections, draft.id, value)
                    ? t('settings.ttsServers.duplicateName')
                    : undefined,
              }}
              validationKey="name"
              onValidationReveal={() => setTab('connection')}
              onChange={(e) => change({ name: e.target.value })}
            />
          </SettingsField>
          <GenerationServerId id={draft.id} invoke={invoke} />
          <GenerationConnectionPreset
            kind="speech"
            adapter={draft.adapter}
            presets={ttsPresets}
            value={draft.preset}
            hint={
              draft.preset === 'openai-speech'
                ? t('generationPreset.speechModelHint')
                : t('settings.ttsSettings.presetHint')
            }
            description={
              isTtsPresetCustomized(draft) ? t('settings.ttsSettings.customized') : undefined
            }
            change={(preset) => change(applyTtsServerPreset(draft, preset))}
          />
          <GenerationConnectionUrl
            kind="speech"
            adapter={draft.adapter}
            baseUrl={draft.baseUrl}
            normalize={ttsBaseUrl}
            speechPath={draft.speechPath}
          >
            <SettingsField
              className="server-editor-full"
              settingKey="baseUrl"
              title={t('settings.aiConnectionDialog.url')}
              hint={t('settings.ttsSettings.urlHint')}
            >
              <SettingsUrlInput
                aria-label={t('settings.aiConnectionDialog.url')}
                value={draft.baseUrl}
                validation={{
                  required: true,
                  check: (value) => {
                    try {
                      ttsBaseUrl(value.trim());
                    } catch (reason) {
                      return (reason as Error).message;
                    }
                  },
                }}
                validationKey="baseUrl"
                onValidationReveal={() => setTab('connection')}
                spellCheck={false}
                placeholder={
                  ttsPresets.find((preset) => preset.id === draft.preset)?.urlPlaceholder ??
                  'http://server:8001/v1'
                }
                onChange={(e) => {
                  try {
                    change({ baseUrl: ttsBaseUrl(e.target.value.trim()) });
                    setError('');
                  } catch (reason) {
                    change({ baseUrl: e.target.value });
                    setError((reason as Error).message);
                  }
                }}
              />
            </SettingsField>
          </GenerationConnectionUrl>
          <GenerationAuthentication
            authentication={draft.authentication ?? 'none'}
            onAuthenticationChange={(authentication) => change({ authentication })}
            apiKey={apiKey}
            savedKey={savedKey}
            copyKey={!!copyFrom && savedKey}
            onKeyChange={setApiKey}
          />
        </div>
      </SettingsSection>
      <SettingsSection
        className="server-editor-panel"
        variant="group"
        id={`${id}-panel-speech`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-speech`}
        hidden={tab !== 'speech'}
      >
        <TtsSpeechFields
          busy={generationUnavailable}
          onValidityChange={setFieldsValid}
          onValidationReveal={() => setTab('speech')}
          value={draft}
          change={change}
          extraBodyValid={extraBodyValid}
          discoveryRevision={JSON.stringify([status?.keyRevision, draft.authentication, apiKey])}
          onError={setError}
          onMessage={setMessage}
          discover={(kind) =>
            invoke(kind === 'models' ? 'ttsDraftModels' : 'ttsDraftVoices', [
              draft,
              apiKey,
              copySource,
            ]) as Promise<import('./TtsSpeechFields').TtsDiscoveryResult>
          }
        />
      </SettingsSection>
      <SettingsSection
        className="server-editor-panel"
        variant="group"
        id={`${id}-panel-details`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-details`}
        hidden={tab !== 'details'}
      >
        <TtsConnectionDetails
          value={draft}
          change={change}
          onValidityChange={setDetailsValid}
          onExtraBodyValidityChange={setExtraBodyValid}
          onValidationReveal={() => setTab('details')}
        />
        {draft.preset !== 'custom' && ttsPresets.some((p) => p.id === draft.preset) && (
          <SettingsActions>
            <button
              type="button"
              disabled={!isTtsPresetCustomized(draft)}
              onClick={() => change(applyTtsServerPreset(draft, draft.preset))}
            >
              {t('settings.ttsEditor.resetPreset')}
            </button>
          </SettingsActions>
        )}
      </SettingsSection>
    </SettingsDialog>
  );
}
