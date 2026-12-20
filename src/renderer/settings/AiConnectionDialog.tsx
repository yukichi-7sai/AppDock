import { GenerationAdapterFields } from './GenerationAdapterFields';
import { validChatExtraBody } from '../../shared/generation-adapters/openai-chat-completions';
import { inputValidationMessage, jsonInputMessage } from '../../shared/input-validation';
import { validateInputControl, presentInputIssue } from '../settings-ui/input-validation';
import {
  generationAdapterControls,
  connectionAdapter,
} from '../../shared/generation-adapter-settings';
import { GenerationAuthentication } from './GenerationAuthentication';
import { GenerationServerId } from './GenerationServerId';
import { duplicateGenerationServerName } from '../../shared/generation-server-name';
import { localizedMetadata } from '../../shared/translation-metadata';
import {
  GenerationConnectionTabs,
  GenerationConnectionPreset,
  GenerationConnectionUrl,
} from './GenerationConnectionEditor';
import { hostText } from '../../shared/i18n';
import { useHostTranslation } from '../HostTranslation';
import { ActionButton } from '../ui/controls/ActionButton';
import { useEffect, useId, useRef, useState } from 'react';
import {
  aiMessageDefaults,
  aiBaseUrl,
  aiString,
  aiOutputTokenLimits,
  aiTimeoutLimits,
  newAiConnection,
  applyAiPreset,
  aiPresets,
  aiPresetLabel,
  parseAiSettings,
  type AiConnectionSettings,
  type AiModel,
} from '../../shared/ai';
import { SettingsInput, SettingsTextarea, SettingsUrlInput } from '../settings-ui/SettingsInput';
import { SettingsCombobox } from '../settings-ui/SettingsCombobox';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import {
  SettingsField,
  SettingsSection,
  SettingsInputActions,
} from '../settings-ui/SettingsSections';
import '../settings-ui/server-connection-editor.css';

const tabs = ['connection', 'prompt', 'details'] as const;
type EditorTab = (typeof tabs)[number];

export const aiPresetNames = localizedMetadata(() =>
  Object.fromEntries(aiPresets.map((p) => [p.id, aiPresetLabel(p.id)])),
);
export type AiInvoke = (name: string, args?: unknown[]) => Promise<unknown>;
export function AiConnectionDialog({
  connections,
  original,
  copyFrom,
  status,
  invoke,
  onClose,
  generationUnavailable,
}: {
  connections: readonly AiConnectionSettings[];
  original: AiConnectionSettings | null;
  copyFrom?: AiConnectionSettings;
  status?: { apiKeyConfigured: boolean; keyRevision: string };
  invoke: AiInvoke;
  onClose(): void;
  generationUnavailable: boolean;
}) {
  const { t: translate } = useHostTranslation();
  const id = useId();
  const [tab, setTab] = useState<EditorTab>('connection');
  const [fieldsValid, setFieldsValid] = useState(true);
  const [draft, setDraft] = useState(() =>
    structuredClone(
      original ??
        (copyFrom
          ? {
              ...copyFrom,
              id: crypto.randomUUID(),
            }
          : newAiConnection(crypto.randomUUID())),
    ),
  );
  const copySource = copyFrom
    ? { connection: copyFrom, keyRevision: status?.keyRevision }
    : undefined;
  const [apiKey, setApiKey] = useState<string | undefined>();
  const urlInput = useRef<HTMLInputElement>(null);
  const [urlConfirmation, setUrlConfirmation] = useState<{ value: string }>();
  const [models, setModels] = useState<AiModel[]>([]),
    [pending, setPending] = useState(false);
  const [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const [extraBody, setExtraBody] = useState(() =>
    draft.compatibility.extraBody ? JSON.stringify(draft.compatibility.extraBody, null, 2) : '',
  );
  const [temperature, setTemperature] = useState(String(draft.compatibility.temperature ?? ''));
  const [tokenLimit, setTokenLimit] = useState(
    String(draft.defaultMaxOutputTokens ?? aiOutputTokenLimits.default),
  );
  const [timeoutSeconds, setTimeoutSeconds] = useState(
    String(draft.defaultTimeoutSeconds ?? aiTimeoutLimits.defaultSeconds),
  );
  const generation = useRef(0),
    live = useRef(true),
    fetching = useRef(false);
  const modelRequest = useRef<string | undefined>(undefined);
  useEffect(
    () => () => {
      live.current = false;
      generation.current++;
      if (modelRequest.current)
        void invoke('aiCancelModels', [modelRequest.current]).catch(() => {});
    },
    [],
  );
  const invalidate = () => {
    generation.current++;
    setModels([]);
    setMessage('');
    setError('');
  };
  const patch = (next: Partial<AiConnectionSettings>) => {
    invalidate();
    setDraft((c) => ({ ...c, ...next }));
  };
  const normalize = (value: string) => {
    try {
      const baseUrl = aiBaseUrl(value.trim(), draft.protocol);
      setDraft((c) => ({ ...c, baseUrl }));
      setUrlConfirmation({ value: baseUrl });
      setError('');
      return baseUrl;
    } catch (e) {
      presentInputIssue(urlInput.current?.closest('fieldset.settings-dialog-fields') ?? null, {
        kind: 'validation',
        field: 'baseUrl',
        message: (e as Error).message,
      });
      return undefined;
    }
  };
  const fetchModels = async (next = draft, key = apiKey) => {
    if (generationUnavailable) return;
    if (
      fetching.current ||
      !generationAdapterControls('text', connectionAdapter('text', next)).includes('models')
    )
      return;
    if (!validateInputControl(urlInput.current)) return;
    const baseUrl = normalize(urlInput.current?.value ?? next.baseUrl);
    if (baseUrl === undefined) return;
    fetching.current = true;
    setPending(true);
    setError('');
    setMessage('');
    const started = ++generation.current;
    try {
      modelRequest.current = crypto.randomUUID();
      const result = (await invoke('aiDraftModels', [
        { ...next, baseUrl },
        key,
        modelRequest.current,
        copySource,
      ])) as { models: AiModel[] };
      if (!live.current || started !== generation.current) return;
      setModels(result.models);
      setMessage(
        result.models.length
          ? translate('settings.aiConnectionDialog.modelsLoaded', { length: result.models.length })
          : translate('settings.aiConnectionDialog.noModels'),
      );
    } catch (e) {
      if (live.current && started === generation.current)
        setError(
          e instanceof Error ? e.message : translate('settings.aiConnectionDialog.loadFailed'),
        );
    } finally {
      fetching.current = false;
      if (live.current) setPending(false);
    }
  };
  const enter = (event: React.KeyboardEvent<HTMLInputElement>, field: 'url' | 'key') => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
      return;
    event.preventDefault();
    if (field === 'url') void fetchModels({ ...draft, baseUrl: event.currentTarget.value });
    else void fetchModels(draft, event.currentTarget.value || apiKey);
  };
  const sameEndpoint = (() => {
    try {
      return aiBaseUrl(draft.baseUrl.trim(), draft.protocol) === (original ?? copyFrom)?.baseUrl;
    } catch {
      return false;
    }
  })();
  const savedKey = status?.apiKeyConfigured && sameEndpoint;
  const controls = generationAdapterControls('text', connectionAdapter('text', draft));
  return (
    <SettingsDialog
      title={
        original
          ? translate('settings.aiConnectionDialog.edit')
          : translate('settings.aiConnectionDialog.add')
      }
      className="ai-connection-dialog server-connection-dialog"
      onClose={onClose}
      valid={fieldsValid && !pending}
      error={error}
      message={pending ? translate('settings.aiConnectionDialog.loading') : message}
      onApply={async () => {
        const next = {
          ...draft,
          baseUrl: draft.baseUrl.trim(),
          defaultMaxOutputTokens: Number(tokenLimit),
          defaultTimeoutSeconds: Number(timeoutSeconds),
          compatibility: {
            ...draft.compatibility,
            extraBody: extraBody.trim() ? JSON.parse(extraBody) : undefined,
            temperature: temperature.trim() === '' ? undefined : Number(temperature),
          },
        };
        try {
          parseAiSettings({ connections: [next] });
        } catch (reason) {
          let invalidTab: EditorTab = 'details';
          try {
            aiBaseUrl(next.baseUrl, next.protocol);
          } catch {
            invalidTab = 'connection';
          }
          if (
            !aiString(next.defaultModel ?? '') ||
            /[\r\n]/.test(next.defaultModel ?? '') ||
            !aiString(next.instructionPrefix ?? '') ||
            !aiString(next.emptyInputPrompt ?? '') ||
            !aiString(next.alwaysPrompt) ||
            !aiString(next.defaultPrompt)
          )
            invalidTab = 'prompt';
          setTab(invalidTab);
          throw reason;
        }
        if (next.authentication === 'bearer' && !savedKey && !apiKey) setTab('connection');
        await invoke('aiSaveConnection', [next, original, apiKey, status?.keyRevision, copySource]);
      }}
    >
      <GenerationConnectionTabs<EditorTab>
        id={id}
        tabs={tabs}
        value={tab}
        change={setTab}
        label={(item) => translate(`settings.aiConnectionDialog.tab.${item}`)}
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
          <SettingsField settingKey="name" title={translate('settings.aiConnectionDialog.name')}>
            <SettingsInput
              data-initial-focus
              aria-label={translate('settings.aiConnectionDialog.name')}
              value={draft.name}
              validation={{
                required: true,
                check: (value) => {
                  if (!aiString(value)) return translate('settings.ai.identity');
                  if (copyFrom && duplicateGenerationServerName(connections, draft.id, value))
                    return translate('settings.generation.duplicateName');
                },
              }}
              validationKey="name"
              onValidationReveal={() => setTab('connection')}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </SettingsField>
          <GenerationServerId id={draft.id} invoke={invoke} />
          <GenerationConnectionPreset
            kind="text"
            adapter={connectionAdapter('text', draft)}
            presets={aiPresets}
            value={draft.preset}
            change={(preset) => {
              const next = applyAiPreset(draft, preset);
              patch(next);
              setTemperature(String(next.compatibility.temperature ?? ''));
              setTokenLimit(String(next.defaultMaxOutputTokens));
              setTimeoutSeconds(String(next.defaultTimeoutSeconds));
            }}
          />
          <GenerationConnectionUrl
            kind="text"
            adapter={connectionAdapter('text', draft)}
            baseUrl={draft.baseUrl}
            normalize={(url) => aiBaseUrl(url, draft.protocol)}
          >
            <SettingsField
              className="server-editor-full"
              settingKey="baseUrl"
              title={translate('settings.aiConnectionDialog.url')}
              hint={translate('settings.aiConnectionDialog.urlHint')}
            >
              <SettingsUrlInput
                ref={urlInput}
                aria-label={translate('settings.aiConnectionDialog.url')}
                confirmation={urlConfirmation}
                value={draft.baseUrl}
                validation={{
                  required: true,
                  check: (value) => {
                    try {
                      const baseUrl = aiBaseUrl(value.trim(), draft.protocol);
                      if (draft.preset === 'openai' && !baseUrl.startsWith('https://'))
                        return translate('settings.ai.https');
                    } catch (reason) {
                      return (reason as Error).message;
                    }
                  },
                }}
                validationKey="baseUrl"
                onValidationReveal={() => setTab('connection')}
                spellCheck={false}
                placeholder={aiPresets.find((p) => p.id === draft.preset)?.urlPlaceholder}
                onInput={() => {
                  invalidate();
                }}
                onChange={(e) => {
                  const raw = e.target.value;
                  const normalized = normalize(raw);
                  if (normalized === undefined) setDraft((c) => ({ ...c, baseUrl: raw }));
                  else if (normalized !== draft.baseUrl) invalidate();
                }}
                onKeyDown={(e) => {
                  enter(e, 'url');
                }}
              />
            </SettingsField>
          </GenerationConnectionUrl>
          <GenerationAuthentication
            authentication={draft.authentication}
            onAuthenticationChange={(authentication) => patch({ authentication })}
            apiKey={apiKey}
            savedKey={savedKey}
            copyKey={!!copyFrom && savedKey}
            onKeyChange={(value) => {
              invalidate();
              setApiKey(value);
            }}
            onKeyDown={(e) => enter(e, 'key')}
            hint={translate('settings.aiConnectionDialog.keyHint')}
          />
        </div>
      </SettingsSection>
      <SettingsSection
        className="server-editor-panel"
        variant="group"
        id={`${id}-panel-prompt`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-prompt`}
        hidden={tab !== 'prompt'}
      >
        <div className="server-editor-grid">
          <SettingsField
            className="server-editor-full"
            hidden={!controls.includes('model')}
            settingKey="defaultModel"
            title={translate('settings.aiConnectionDialog.model')}
            hint={translate('settings.aiConnectionDialog.modelHint')}
          >
            <SettingsInputActions wrap>
              <SettingsCombobox
                label={translate('settings.aiConnectionDialog.model')}
                options={models}
                value={draft.defaultModel ?? ''}
                onChange={(defaultModel) => setDraft({ ...draft, defaultModel })}
              />
              <ActionButton
                pending={pending}
                hidden={!controls.includes('models')}
                aria-label={translate('settings.aiConnectionDialog.loadModels')}
                title={translate('settings.aiConnectionDialog.loadModels')}
                disabled={generationUnavailable || pending}
                onClick={() => void fetchModels()}
              >
                {translate('settings.aiConnectionDialog.fetchOptions')}
              </ActionButton>
            </SettingsInputActions>
          </SettingsField>
          <SettingsField
            className="server-editor-full"
            settingKey="alwaysPrompt"
            title={translate('settings.aiConnectionDialog.alwaysPrompt')}
            description={translate('settings.aiConnectionDialog.alwaysPromptHint')}
          >
            <SettingsTextarea
              aria-label={translate('settings.aiConnectionDialog.alwaysPrompt')}
              rows={3}
              value={draft.alwaysPrompt}
              onChange={(e) => setDraft({ ...draft, alwaysPrompt: e.target.value })}
            />
          </SettingsField>
          <SettingsField
            className="server-editor-full"
            settingKey="defaultPrompt"
            title={translate('settings.aiConnectionDialog.defaultPrompt')}
            description={translate('settings.aiConnectionDialog.defaultPromptHint')}
          >
            <SettingsTextarea
              aria-label={translate('settings.aiConnectionDialog.defaultPrompt')}
              rows={3}
              value={draft.defaultPrompt}
              onChange={(e) => setDraft({ ...draft, defaultPrompt: e.target.value })}
            />
          </SettingsField>
          {(['instructionPrefix', 'emptyInputPrompt'] as const).map((key) => (
            <SettingsField
              key={key}
              className="server-editor-full"
              settingKey={key}
              title={translate(`settings.aiConnectionDialog.${key}`)}
              description={translate(`settings.aiConnectionDialog.${key}Hint`)}
            >
              <SettingsTextarea
                aria-label={translate(`settings.aiConnectionDialog.${key}`)}
                rows={3}
                placeholder={aiMessageDefaults[key]}
                value={draft[key] ?? ''}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              />
            </SettingsField>
          ))}
        </div>
      </SettingsSection>
      <SettingsSection
        className="server-editor-panel"
        variant="group"
        id={`${id}-panel-details`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-details`}
        hidden={tab !== 'details'}
      >
        <div className="server-editor-grid">
          <SettingsField
            hidden={!controls.includes('defaultMaxOutputTokens')}
            settingKey="defaultMaxOutputTokens"
            title={translate('settings.aiConnectionDialog.maxTokens')}
            hint={translate('settings.aiConnectionDialog.maxTokensHint')}
            description={translate('settings.aiConnectionDialog.maxTokensWarning')}
          >
            <SettingsInput
              type="number"
              aria-label={translate('settings.aiConnectionDialog.maxTokensLabel')}
              min={aiOutputTokenLimits.minimum}
              max={aiOutputTokenLimits.maximum}
              step={1}
              value={tokenLimit}
              validation={
                controls.includes('defaultMaxOutputTokens')
                  ? {
                      number: true,
                      integer: true,
                      minimum: aiOutputTokenLimits.minimum,
                      maximum: aiOutputTokenLimits.maximum,
                    }
                  : undefined
              }
              validationKey="defaultMaxOutputTokens"
              onValidationReveal={() => setTab('details')}
              onChange={(e) => setTokenLimit(e.target.value)}
            />
          </SettingsField>
          <GenerationAdapterFields
            preset={aiPresets.find((preset) => preset.id === draft.preset)}
            adapter={draft.adapter}
            onValidityChange={setFieldsValid}
            change={(adapter) => patch({ adapter })}
            onValidationReveal={() => setTab('details')}
          />
          <SettingsField
            settingKey="defaultTimeoutSeconds"
            title={translate('settings.aiConnectionDialog.timeout')}
            hint={translate('settings.aiConnectionDialog.timeoutHint')}
          >
            <SettingsInput
              type="number"
              aria-label={translate('settings.aiConnectionDialog.timeoutLabel')}
              min={aiTimeoutLimits.minimumSeconds}
              max={aiTimeoutLimits.maximumSeconds}
              step={1}
              value={timeoutSeconds}
              validation={{
                number: true,
                integer: true,
                minimum: aiTimeoutLimits.minimumSeconds,
                maximum: aiTimeoutLimits.maximumSeconds,
              }}
              validationKey="defaultTimeoutSeconds"
              onValidationReveal={() => setTab('details')}
              onChange={(e) => setTimeoutSeconds(e.target.value)}
            />
          </SettingsField>
          <SettingsField
            hidden={!controls.includes('compatibility')}
            settingKey="compatibility.tokenLimitField"
            title={translate('settings.aiConnectionDialog.tokenFormat')}
          >
            <select
              aria-label={translate('settings.aiConnectionDialog.tokenFormatLabel')}
              value={draft.compatibility.tokenLimitField}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  compatibility: {
                    ...draft.compatibility,
                    tokenLimitField: e.target.value as 'max_tokens' | 'max_completion_tokens',
                  },
                })
              }
            >
              <option value="max_tokens">
                {translate('settings.aiConnectionDialog.localTokenFormat')}
              </option>
              <option value="max_completion_tokens">max_completion_tokens（OpenAI）</option>
            </select>
          </SettingsField>
          <SettingsField
            title="Temperature"
            hidden={!controls.includes('compatibility')}
            settingKey="compatibility.temperature"
            hint={translate('settings.aiConnectionDialog.temperatureHint')}
          >
            <SettingsInput
              aria-label={translate('settings.aiConnectionDialog.temperatureLabel')}
              inputMode="decimal"
              value={temperature}
              validation={
                controls.includes('compatibility')
                  ? {
                      check: (value) =>
                        value.trim() === ''
                          ? undefined
                          : inputValidationMessage(value, { number: true, minimum: 0, maximum: 2 }),
                    }
                  : undefined
              }
              validationKey="compatibility.temperature"
              onValidationReveal={() => setTab('details')}
              onChange={(e) => setTemperature(e.target.value)}
            />
          </SettingsField>
          <SettingsField
            hidden={!controls.includes('compatibility')}
            settingKey="compatibility.reasoningEffort"
            title={translate('settings.aiConnectionDialog.reasoning')}
            hint={translate('settings.aiConnectionDialog.reasoningHint')}
          >
            <SettingsInput
              aria-label={translate('settings.aiConnectionDialog.reasoningLabel')}
              value={draft.compatibility.reasoningEffort ?? ''}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  compatibility: {
                    ...draft.compatibility,
                    reasoningEffort: e.target.value || undefined,
                  },
                })
              }
            />
          </SettingsField>
          <SettingsField
            hidden={!controls.includes('compatibility')}
            settingKey="compatibility.store"
            title={translate('settings.aiConnectionDialog.store')}
          >
            <select
              aria-label={translate('settings.aiConnectionDialog.storeLabel')}
              value={draft.compatibility.store}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  compatibility: {
                    ...draft.compatibility,
                    store: e.target.value as 'omit' | 'false',
                  },
                })
              }
            >
              <option value="omit">{translate('settings.aiConnectionDialog.unspecified')}</option>
              <option value="false">{translate('settings.aiConnectionDialog.noStore')}</option>
            </select>
          </SettingsField>
          {controls.includes('compatibility') && (
            <SettingsField
              className="server-editor-full"
              settingKey="compatibility.extraBody"
              title={translate('settings.aiConnectionDialog.extraBody')}
              description={translate('settings.aiConnectionDialog.extraBodyHint')}
            >
              <SettingsTextarea
                aria-label={translate('settings.aiConnectionDialog.extraBody')}
                rows={5}
                spellCheck={false}
                value={extraBody}
                validation={{
                  check: (value) =>
                    value.trim()
                      ? jsonInputMessage(
                          value,
                          validChatExtraBody,
                          translate('settings.ai.extraBodyInvalid'),
                        )
                      : undefined,
                }}
                validationKey="compatibility.extraBody"
                onValidationReveal={() => setTab('details')}
                onChange={(e) => setExtraBody(e.target.value)}
              />
            </SettingsField>
          )}
        </div>
      </SettingsSection>
    </SettingsDialog>
  );
}
