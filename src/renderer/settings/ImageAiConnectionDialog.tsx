import { OpenAiImageRequestFields } from './OpenAiImageRequestFields';
import { GenerationAdapterFields } from './GenerationAdapterFields';
import { inputValidationMessage } from '../../shared/input-validation';
import { maximumGenerationTimeoutSeconds } from '../../shared/generation-timeout';
import { OperationIssueError } from '../../shared/operation-issue';
import {
  generationAdapterControls,
  generationAdapterDescriptor,
  connectionAdapter,
} from '../../shared/generation-adapter-settings';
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
import { SettingsInput, SettingsUrlInput } from '../settings-ui/SettingsInput';
import { SettingsCombobox } from '../settings-ui/SettingsCombobox';
import { SettingsField, SettingsSection } from '../settings-ui/SettingsSections';
import {
  newImageAiConnection,
  applyImageAiPreset,
  imageAiPresets,
  imageAiUrl,
  parseImageAiSettings,
  type ImageAiConnection,
  type ImageGenerationOptions,
} from '../../shared/image-ai';
import type { AiInvoke } from './AiConnectionDialog';
import '../settings-ui/server-connection-editor.css';

export function ImageAiConnectionDialog({
  connections,
  original,
  copyFrom,
  status,
  invoke,
  onClose,
}: {
  connections: readonly ImageAiConnection[];
  original: ImageAiConnection | null;
  copyFrom?: ImageAiConnection;
  status?: { apiKeyConfigured: boolean; keyRevision: string };
  invoke: AiInvoke;
  onClose(): void;
}) {
  const { t } = useHostTranslation();
  const id = useId();
  const [fieldsValid, setFieldsValid] = useState(true);
  const [draft, setDraft] = useState(() =>
    structuredClone(
      original ??
        (copyFrom
          ? {
              ...copyFrom,
              id: crypto.randomUUID(),
            }
          : newImageAiConnection(crypto.randomUUID())),
    ),
  );
  const copySource = copyFrom
    ? { connection: copyFrom, keyRevision: status?.keyRevision }
    : undefined;
  const savedKey =
    status?.apiKeyConfigured &&
    (() => {
      try {
        return imageAiUrl(draft.baseUrl) === (original ?? copyFrom)?.baseUrl;
      } catch {
        return false;
      }
    })();
  const [tab, setTab] = useState(0),
    [key, setKey] = useState<string | undefined>();
  const [count, setCount] = useState(String(draft.defaults.count)),
    [timeout, setTimeoutValue] = useState(String(draft.timeoutSeconds));
  const [compression, setCompression] = useState(
    String(draft.defaults.providerOptions.compression ?? ''),
  );
  const titles = [
    t('settings.aiConnectionDialog.tab.connection'),
    t('imageAi.generationTab'),
    t('settings.aiConnectionDialog.tab.details'),
  ];
  const patch = (value: Partial<ImageAiConnection>) => setDraft((v) => ({ ...v, ...value }));
  const options = (value: Partial<ImageGenerationOptions>) =>
    setDraft((v) => ({ ...v, defaults: { ...v.defaults, ...value } }));
  const provider = (value: Partial<ImageGenerationOptions['providerOptions']>) =>
    options({ providerOptions: { ...draft.defaults.providerOptions, ...value } });
  const selection = connectionAdapter('image', draft);
  const descriptor = generationAdapterDescriptor('image', selection);
  const controls = generationAdapterControls('image', selection);
  const preset = imageAiPresets.find((preset) => preset.id === (draft.preset ?? 'openai'));
  return (
    <SettingsDialog
      className="server-connection-dialog"
      title={t(original ? 'imageAi.edit' : 'imageAi.add')}
      onClose={onClose}
      valid={fieldsValid}
      onApply={async () => {
        const next = {
          ...draft,
          baseUrl: imageAiUrl(draft.baseUrl),
          timeoutSeconds: Number(timeout),
          defaults: {
            ...draft.defaults,
            count: Number(count),
            providerOptions: {
              ...draft.defaults.providerOptions,
              ...(controls.includes('compression')
                ? { compression: compression.trim() ? Number(compression) : undefined }
                : {}),
            },
          },
        };
        if (
          controls.includes('compression') &&
          next.defaults.format === 'png' &&
          next.defaults.providerOptions.compression !== undefined
        )
          throw new OperationIssueError({
            kind: 'validation',
            field: 'defaults.providerOptions.compression',
            message: t('inputValidation.imageCompressionFormat'),
          });
        parseImageAiSettings({ connections: [next] });
        await invoke('imageAiSaveConnection', [
          next,
          original,
          key,
          status?.keyRevision,
          copySource,
        ]);
      }}
    >
      <GenerationConnectionTabs<number>
        id={id}
        tabs={[0, 1, 2]}
        value={tab}
        change={setTab}
        label={(item) => titles[item]}
      />
      <SettingsSection
        variant="group"
        className="server-editor-panel"
        role="tabpanel"
        id={`${id}-panel-0`}
        aria-labelledby={`${id}-tab-0`}
        hidden={tab !== 0}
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
                  copyFrom && duplicateGenerationServerName(connections, draft.id, value)
                    ? t('settings.generation.duplicateName')
                    : undefined,
              }}
              validationKey="name"
              onValidationReveal={() => setTab(0)}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </SettingsField>
          <GenerationServerId id={draft.id} invoke={invoke} />
          <GenerationConnectionPreset
            kind="image"
            adapter={selection}
            presets={imageAiPresets}
            value={draft.preset ?? 'openai'}
            change={(preset) => {
              const next = applyImageAiPreset(draft, preset);
              patch(next);
              setCount(String(next.defaults.count));
              setTimeoutValue(String(next.timeoutSeconds));
              setCompression(String(next.defaults.providerOptions.compression ?? ''));
            }}
          />
          <GenerationConnectionUrl
            kind="image"
            adapter={selection}
            baseUrl={draft.baseUrl}
            normalize={imageAiUrl}
          >
            <SettingsField
              className="server-editor-full"
              settingKey="baseUrl"
              title={t('settings.aiConnectionDialog.url')}
            >
              <SettingsUrlInput
                aria-label={t('settings.aiConnectionDialog.url')}
                value={draft.baseUrl}
                validation={{
                  required: true,
                  check: (value) => {
                    try {
                      imageAiUrl(value);
                    } catch {
                      return t('inputValidation.imageUrl');
                    }
                  },
                }}
                validationKey="baseUrl"
                onValidationReveal={() => setTab(0)}
                placeholder={
                  imageAiPresets.find((preset) => preset.id === draft.preset)?.urlPlaceholder
                }
                onChange={(e) => patch({ baseUrl: e.target.value })}
              />
            </SettingsField>
          </GenerationConnectionUrl>
          <GenerationAuthentication
            authentication={draft.authentication}
            onAuthenticationChange={(authentication) => patch({ authentication })}
            apiKey={key}
            savedKey={savedKey}
            copyKey={!!copyFrom && savedKey}
            onKeyChange={setKey}
          />
        </div>
      </SettingsSection>
      <SettingsSection
        variant="group"
        className="server-editor-panel"
        role="tabpanel"
        id={`${id}-panel-1`}
        aria-labelledby={`${id}-tab-1`}
        hidden={tab !== 1}
      >
        <div className="server-editor-grid">
          <SettingsField
            hidden={!controls.includes('model')}
            settingKey="defaultModel"
            title={t('settings.aiConnectionDialog.model')}
            hint={t('settings.aiConnectionDialog.modelHint')}
          >
            <SettingsCombobox
              label={t('settings.aiConnectionDialog.model')}
              options={(preset?.models ?? []).map((model) => ({ id: model, name: model }))}
              value={draft.defaultModel}
              onChange={(defaultModel) => patch({ defaultModel })}
            />
          </SettingsField>
          <SettingsField
            hidden={!controls.includes('size')}
            settingKey="defaults.size"
            title={t('imageAi.size')}
          >
            <SettingsInput
              aria-label={t('imageAi.size')}
              value={draft.defaults.size}
              placeholder="auto / 1024x1024"
              onChange={(e) => options({ size: e.target.value })}
            />
          </SettingsField>
          <SettingsField
            hidden={!controls.includes('count')}
            settingKey="defaults.count"
            title={t('imageAi.count')}
          >
            <SettingsInput
              type="number"
              min={1}
              max={10}
              aria-label={t('imageAi.count')}
              value={count}
              validation={
                controls.includes('count')
                  ? { number: true, integer: true, minimum: 1, maximum: 10 }
                  : undefined
              }
              validationKey="defaults.count"
              onValidationReveal={() => setTab(1)}
              onChange={(e) => setCount(e.target.value)}
            />
          </SettingsField>
          <SettingsField
            hidden={!controls.includes('format')}
            settingKey="defaults.format"
            title={t('imageAi.format')}
          >
            <select
              aria-label={t('imageAi.format')}
              value={draft.defaults.format}
              onChange={(e) =>
                options({ format: e.target.value as ImageGenerationOptions['format'] })
              }
            >
              {['png', 'jpeg', 'webp'].map((v) => (
                <option key={v} value={v}>
                  {v.toUpperCase()}
                </option>
              ))}
            </select>
          </SettingsField>
          <SettingsField
            hidden={!controls.includes('quality')}
            settingKey="defaults.providerOptions.quality"
            title={t('imageAi.quality')}
          >
            <select
              aria-label={t('imageAi.quality')}
              value={draft.defaults.providerOptions.quality}
              onChange={(e) => provider({ quality: e.target.value })}
            >
              {['auto', 'low', 'medium', 'high', 'xhigh', 'max'].map((v) => (
                <option key={v} value={v}>
                  {v === 'auto' ? t('imageAi.auto') : v}
                </option>
              ))}
            </select>
          </SettingsField>
          <SettingsField
            hidden={!controls.includes('moderation')}
            settingKey="defaults.providerOptions.moderation"
            title={t('imageAi.moderation')}
            hint={t('imageAi.moderationHint')}
          >
            <select
              aria-label={t('imageAi.moderation')}
              value={draft.defaults.providerOptions.moderation ?? 'auto'}
              onChange={(e) => provider({ moderation: e.target.value as 'auto' | 'low' })}
            >
              {(['auto', 'low'] as const).map((value) => (
                <option key={value} value={value}>
                  {t(`imageAi.moderation.${value}`)}
                </option>
              ))}
            </select>
          </SettingsField>
          <SettingsField
            hidden={!controls.includes('background')}
            settingKey="defaults.providerOptions.background"
            title={t('imageAi.background')}
          >
            <select
              aria-label={t('imageAi.background')}
              value={draft.defaults.providerOptions.background}
              onChange={(e) =>
                provider({ background: e.target.value as 'auto' | 'opaque' | 'transparent' })
              }
            >
              {(['auto', 'opaque', 'transparent'] as const).map((v) => (
                <option key={v} value={v}>
                  {t(`imageAi.${v}`)}
                </option>
              ))}
            </select>
          </SettingsField>
          <SettingsField
            hidden={!controls.includes('compression')}
            settingKey="defaults.providerOptions.compression"
            title={t('imageAi.compression')}
            description={t('imageAi.optionsHint')}
          >
            <SettingsInput
              type="number"
              min={0}
              max={100}
              aria-label={t('imageAi.compression')}
              value={compression}
              validation={
                controls.includes('compression')
                  ? {
                      check: (value) =>
                        value.trim() === ''
                          ? undefined
                          : inputValidationMessage(value, {
                              number: true,
                              integer: true,
                              minimum: 0,
                              maximum: 100,
                            }),
                    }
                  : undefined
              }
              validationKey="defaults.providerOptions.compression"
              onValidationReveal={() => setTab(1)}
              onChange={(e) => setCompression(e.target.value)}
            />
          </SettingsField>
          {descriptor?.id === 'comfyui' && (
            <GenerationAdapterFields
              preset={imageAiPresets.find((preset) => preset.id === draft.preset)}
              adapter={draft.adapter}
              onValidityChange={setFieldsValid}
              change={(adapter) => patch({ adapter })}
              onValidationReveal={() => setTab(1)}
            />
          )}
        </div>
      </SettingsSection>
      <SettingsSection
        variant="group"
        className="server-editor-panel"
        role="tabpanel"
        id={`${id}-panel-2`}
        aria-labelledby={`${id}-tab-2`}
        hidden={tab !== 2}
      >
        <div className="server-editor-grid">
          {descriptor?.id === 'openai-images' && (
            <OpenAiImageRequestFields
              draft={draft}
              change={(adapter) => {
                const nextControls = generationAdapterControls('image', adapter);
                const defaults = structuredClone(draft.defaults);
                if (!nextControls.includes('count')) {
                  defaults.count = 1;
                  setCount('1');
                }
                if (!nextControls.includes('format')) defaults.format = 'png';
                if (!nextControls.includes('compression') || defaults.format === 'png') {
                  delete defaults.providerOptions.compression;
                  setCompression('');
                }
                patch({ adapter, defaults });
              }}
            />
          )}
          {descriptor && descriptor.id !== 'comfyui' && (
            <GenerationAdapterFields
              preset={preset}
              adapter={selection}
              onValidityChange={setFieldsValid}
              change={(adapter) => patch({ adapter })}
              onValidationReveal={() => setTab(2)}
            />
          )}
          <SettingsField
            settingKey="timeoutSeconds"
            title={t('settings.generationTimeout.title')}
            description={t('settings.generationTimeout.description')}
          >
            <SettingsInput
              type="number"
              min={0}
              max={maximumGenerationTimeoutSeconds}
              aria-label={t('settings.generationTimeout.title')}
              value={timeout}
              validation={{
                number: true,
                integer: true,
                required: true,
                minimum: 0,
                maximum: maximumGenerationTimeoutSeconds,
              }}
              validationKey="timeoutSeconds"
              onValidationReveal={() => setTab(2)}
              onChange={(e) => setTimeoutValue(e.target.value)}
            />
          </SettingsField>
        </div>
      </SettingsSection>
    </SettingsDialog>
  );
}
