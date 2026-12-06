import { useState, type ReactNode } from 'react';
import { generationAdapterDescriptor } from '../../shared/generation-adapter-settings';
import {
  generationPresetOptions,
  type GenerationAdapterSelection,
  type GenerationPresetDefinition,
  type GenerationPresetKind,
} from '../../shared/generation-presets';
import { useHostTranslation } from '../HostTranslation';
import { SettingsTabs, type SettingsTabsProps } from '../settings-ui/SettingsTabs';
import { SettingsField } from '../settings-ui/SettingsSections';

export function GenerationConnectionTabs<T extends string | number>(
  props: Omit<SettingsTabsProps<T>, 'ariaLabel' | 'className'>,
) {
  const { t } = useHostTranslation();
  return (
    <SettingsTabs
      {...props}
      className="tabs server-editor-tabs"
      ariaLabel={t('settings.aiConnectionDialog.tabs')}
    />
  );
}

export function GenerationConnectionPreset({
  presets,
  value,
  change,
  kind,
  adapter,
  hint,
  description,
}: {
  presets: GenerationPresetDefinition[];
  value: string;
  change(value: string): void;
  kind: GenerationPresetKind;
  adapter?: GenerationAdapterSelection;
  hint?: string;
  description?: ReactNode;
}) {
  const { t } = useHostTranslation();
  const descriptor = generationAdapterDescriptor(kind, adapter);
  return (
    <>
      <SettingsField
        settingKey="preset"
        title={t('settings.aiConnectionDialog.kind')}
        hint={hint}
        description={description}
      >
        <select
          aria-label={t('settings.aiConnectionDialog.kind')}
          value={value}
          onChange={(event) => change(event.target.value)}
        >
          {generationPresetOptions(presets, value).map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </SettingsField>
      <SettingsField title={t('generationRoute.adapter')}>
        <div className="server-adapter-name">
          {descriptor?.displayName ?? t('generationRoute.unknown')}{' '}
          <code>{adapter?.id ?? descriptor?.id}</code>
        </div>
      </SettingsField>
    </>
  );
}

export function GenerationConnectionUrl({
  kind,
  adapter,
  baseUrl,
  normalize,
  speechPath,
  children,
}: {
  kind: GenerationPresetKind;
  adapter?: GenerationAdapterSelection;
  baseUrl: string;
  normalize(value: string): string;
  speechPath?: string;
  children: ReactNode;
}) {
  const { t } = useHostTranslation();
  const descriptor = generationAdapterDescriptor(kind, adapter);
  const [editingUrl, setEditingUrl] = useState<string>();
  let base = '';
  let routes: { path: string; usage?: string }[] = [];
  try {
    base = normalize((editingUrl ?? baseUrl).trim());
  } catch {
    /* The URL input presents its validation error. */
  }
  try {
    routes = descriptor?.generationRoutes?.(adapter?.config ?? {}, speechPath) ?? [];
  } catch {
    /* A customized speech path may be incomplete while editing. */
  }
  return (
    <>
      <div
        className="server-editor-full"
        onInputCapture={(event) => {
          if (event.target instanceof HTMLInputElement) setEditingUrl(event.target.value);
        }}
        onBlurCapture={() => setEditingUrl(undefined)}
      >
        {children}
      </div>
      <SettingsField className="server-editor-full" title={t('generationRoute.destination')}>
        <div className="server-generation-routes">
          {routes.map(({ path, usage }) => (
            <div className="server-generation-route" key={path + (usage ?? '')}>
              <div>
                <code>POST /{path}</code>
                {usage && <span>{t(usage, undefined, usage)}</span>}
              </div>
              {base && (
                <code>
                  {base}/{path}
                </code>
              )}
            </div>
          ))}
          {!routes.length
            ? t('generationRoute.unavailable')
            : !base && t('generationRoute.enterBase')}
        </div>
      </SettingsField>
    </>
  );
}
