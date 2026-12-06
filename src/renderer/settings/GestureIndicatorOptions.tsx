import { useHostTranslation } from '../HostTranslation';
import { useSettingsDefaults } from './settings-defaults-context';
import { hostSettingItem } from '../../shared/settings-catalog';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { SettingsInput, numberInput } from '../settings-ui/SettingsInput';
import { Toggle } from '../settings-ui/Toggle';
import { SettingsField, SettingsSection } from '../settings-ui/SettingsSections';
import type { GestureIndicatorSettings } from '../../shared/gesture-indicator-settings';
import {
  defaultGestureIndicator,
  gestureIndicatorThemes,
} from '../../shared/gesture-indicator-settings';
import { GestureIndicatorPreview } from './GestureIndicatorPreview';
import { useMemo, useState } from 'react';
import { useGestureHtmlCatalog } from '../gesture-indicator/GestureHtmlView';
import { resolveGestureHtml } from '../../shared/gesture-html';

export function GestureIndicatorOptions({
  pageId,
  value,
  change,
}: {
  pageId: 'gestures' | 'touchpad-gestures';
  value: GestureIndicatorSettings;
  change(patch: Partial<GestureIndicatorSettings>): void | Promise<boolean>;
}) {
  const { t: translate } = useHostTranslation();
  const defaults = useSettingsDefaults();
  const defaultsForPage =
    (pageId === 'gestures' ? defaults.gestures : defaults.touchpadGestures) ??
    defaultGestureIndicator();
  const catalog = useGestureHtmlCatalog(window.dock.gestureIndicators);
  const titleCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of catalog?.items ?? [])
      counts.set(item.title, (counts.get(item.title) ?? 0) + 1);
    return counts;
  }, [catalog]);
  const [reloadFailed, setReloadFailed] = useState(false);
  const html = resolveGestureHtml(value.indicatorHtml, value.indicatorStyle);
  return (
    <SettingsSection
      title={translate('settings.gestureOptions.indicator')}
      data-testid={`${pageId}-indicator-settings`}
    >
      <SettingsField
        title={hostSettingItem(pageId, 'indicatorPosition').title}
        hint={translate('settings.gestureOptions.indicatorHint')}
        {...settingAnchor(pageId, 'indicatorPosition')}
      >
        <select
          aria-label={hostSettingItem(pageId, 'indicatorPosition').title}
          value={value.indicatorPosition}
          onChange={(e) =>
            change({
              indicatorPosition: e.target.value as GestureIndicatorSettings['indicatorPosition'],
            })
          }
        >
          <option value="gesture-start">
            {translate('settings.gestureOptions.startPosition')}
          </option>
          <option value="cursor-follow">{translate('settings.gestureOptions.cursorFollow')}</option>
          <option value="window-center">{translate('settings.gestureOptions.windowCenter')}</option>
          <option value="monitor-center">
            {translate('settings.gestureOptions.monitorCenter')}
          </option>
          <option value="none">{translate('settings.gestureOptions.hidden')}</option>
        </select>
      </SettingsField>
      <SettingsField
        title={hostSettingItem(pageId, 'indicatorStyle').title}
        hint={translate('gestureHtml.hint')}
        error={
          reloadFailed || catalog?.unavailable ? translate('gestureHtml.reloadFailed') : undefined
        }
        refreshable={{
          onRefresh: async () => {
            setReloadFailed(false);
            try {
              const next = await window.dock.gestureIndicators.reload();
              if (!next.unavailable) return;
            } catch {
              // The field reports the shared error; suppress success for this handled failure.
            }
            setReloadFailed(true);
            return false;
          },
        }}
        {...settingAnchor(pageId, 'indicatorStyle')}
      >
        <span {...settingAnchor(pageId, 'indicatorHtml')}>
          <select
            aria-label={hostSettingItem(pageId, 'indicatorStyle').title}
            value={`html:${html}`}
            disabled={value.indicatorPosition === 'none'}
            onChange={(e) => change({ indicatorHtml: e.target.value.slice(5) })}
          >
            {html && !catalog?.items.some((item) => item.id === html) && (
              <option value={`html:${html}`}>
                {html} ({translate('gestureHtml.missing')})
              </option>
            )}
            {catalog?.items.map((item) => (
              <option key={item.id} value={`html:${item.id}`}>
                {item.title}
                {(titleCounts.get(item.title) ?? 0) > 1 ? ` (${item.id})` : ''}
                {item.unavailable ? ` (${translate('gestureHtml.missing')})` : ''}
              </option>
            ))}
          </select>
        </span>
      </SettingsField>
      <SettingsField
        title={translate('settings.gestureOptions.theme')}
        hint={translate('settings.gestureOptions.themeHint')}
        resettable={{
          value: value.indicatorTheme,
          defaultValue: defaultsForPage.indicatorTheme,
          onReset: () => change({ indicatorTheme: defaultsForPage.indicatorTheme }),
        }}
        {...settingAnchor(pageId, 'indicatorTheme')}
      >
        <select
          aria-label={translate('settings.gestureOptions.theme')}
          value={value.indicatorTheme}
          disabled={value.indicatorPosition === 'none'}
          onChange={(event) =>
            change({
              indicatorTheme: event.target.value as GestureIndicatorSettings['indicatorTheme'],
            })
          }
        >
          {gestureIndicatorThemes.map((theme) => (
            <option key={theme} value={theme}>
              {translate(`settings.gestureOptions.theme.${theme}`)}
            </option>
          ))}
        </select>
      </SettingsField>
      <SettingsField
        title={hostSettingItem(pageId, 'indicatorOpacity').title}
        resettable={{
          value: value.indicatorOpacity,
          defaultValue: defaultsForPage.indicatorOpacity,
          onReset: () => change({ indicatorOpacity: defaultsForPage.indicatorOpacity }),
        }}
        hint={translate('settings.gestureOptions.opacityHint')}
        {...settingAnchor(pageId, 'indicatorOpacity')}
      >
        <SettingsInput
          aria-label={hostSettingItem(pageId, 'indicatorOpacity').title}
          type="number"
          min="0.1"
          max="1"
          step="0.05"
          disabled={value.indicatorPosition === 'none'}
          value={value.indicatorOpacity}
          onChange={(e) => change({ indicatorOpacity: numberInput(e.target.value) })}
        />
      </SettingsField>
      <SettingsField title={translate('settings.gestureOptions.preview')}>
        <GestureIndicatorPreview
          touchpad={pageId === 'touchpad-gestures'}
          style={value.indicatorStyle}
          html={html}
          theme={value.indicatorTheme}
          opacity={value.indicatorOpacity}
          hidden={value.indicatorPosition === 'none'}
        />
      </SettingsField>
      <SettingsField
        title={hostSettingItem(pageId, 'indicatorShowNoAction').title}
        hint={translate('settings.gestureOptions.noActionHint')}
        {...settingAnchor(pageId, 'indicatorShowNoAction')}
      >
        <Toggle
          label={hostSettingItem(pageId, 'indicatorShowNoAction').title}
          checked={value.indicatorShowNoAction}
          onChange={(indicatorShowNoAction) => change({ indicatorShowNoAction })}
        />
      </SettingsField>
    </SettingsSection>
  );
}
