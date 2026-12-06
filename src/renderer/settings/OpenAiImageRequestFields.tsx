import { useId } from 'react';
import {
  imageOptionalParameters,
  parseOpenAiImageRuntime,
} from '../../shared/generation-adapters/openai-images';
import { connectionAdapter } from '../../shared/generation-adapter-settings';
import type { GenerationAdapterSelection } from '../../shared/generation-presets';
import type { ImageAiConnection } from '../../shared/image-ai';
import { useHostTranslation } from '../HostTranslation';
import { SettingsField } from '../settings-ui/SettingsSections';

export function OpenAiImageRequestFields({
  draft,
  change,
}: {
  draft: ImageAiConnection;
  change(adapter: GenerationAdapterSelection): void;
}) {
  const { t } = useHostTranslation();
  const id = useId();
  const adapter = connectionAdapter('image', draft);
  const runtime = parseOpenAiImageRuntime(adapter.config);
  const omitted = runtime.omitParameters ?? [];
  const update = (patch: Partial<typeof runtime>) =>
    change({ ...adapter, config: { ...runtime, ...patch } });
  return (
    <>
      <SettingsField
        className="server-editor-full"
        title={t('imageAi.optionalParameters')}
        hint={t('imageAi.optionalParametersHint')}
      >
        <div
          className="server-image-parameters"
          role="group"
          aria-label={t('imageAi.optionalParameters')}
        >
          {Object.keys(imageOptionalParameters).map((name) => {
            const parameter = name as keyof typeof imageOptionalParameters;
            return (
              <label key={name} htmlFor={id + name}>
                <input
                  id={id + name}
                  type="checkbox"
                  checked={!omitted.includes(parameter)}
                  onChange={(event) =>
                    update({
                      omitParameters: event.target.checked
                        ? omitted.filter((p) => p !== parameter)
                        : [...omitted, parameter],
                    })
                  }
                />
                <code>{name}</code>
              </label>
            );
          })}
        </div>
      </SettingsField>
      <SettingsField title={t('imageAi.imageEditing')}>
        <label htmlFor={id + '-edit'}>
          <input
            id={id + '-edit'}
            type="checkbox"
            checked={runtime.imageEditing !== false}
            onChange={(event) => update({ imageEditing: event.target.checked })}
          />{' '}
          {t('imageAi.enableEdits')}
        </label>
      </SettingsField>
    </>
  );
}
