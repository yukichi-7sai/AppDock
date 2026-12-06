import { hostText } from './i18n';
import { validIndicatorHtml } from './gesture-html';

export const gestureIndicatorThemes = ['appdock', 'light', 'dark'] as const;
export type GestureIndicatorTheme = (typeof gestureIndicatorThemes)[number];
export const defaultGestureIndicatorTheme: GestureIndicatorTheme = 'appdock';

/** Presentation defaults are shared code; each input method persists its own values. */
export interface GestureIndicatorSettings {
  indicatorPosition:
    'gesture-start' | 'cursor-follow' | 'window-center' | 'monitor-center' | 'none';
  /** Legacy selection compatibility and native caption row reservation. Rendering always uses HTML. */
  indicatorStyle: 'compact' | 'pill' | 'ring' | 'classic';
  indicatorHtml?: string;
  indicatorTheme: GestureIndicatorTheme;
  indicatorOpacity: number;
  indicatorShowNoAction: boolean;
}

export const defaultGestureIndicator = (): GestureIndicatorSettings => ({
  indicatorPosition: 'gesture-start',
  indicatorStyle: 'compact',
  indicatorHtml: '',
  indicatorTheme: defaultGestureIndicatorTheme,
  indicatorOpacity: 0.9,
  indicatorShowNoAction: true,
});

export function parseGestureIndicator(
  value: Partial<GestureIndicatorSettings>,
): GestureIndicatorSettings {
  const defaults = defaultGestureIndicator();
  const result = Object.fromEntries(
    Object.entries(defaults).map(([key, fallback]) => [
      key,
      value[key as keyof GestureIndicatorSettings] ?? fallback,
    ]),
  ) as unknown as GestureIndicatorSettings;
  if (
    !['gesture-start', 'cursor-follow', 'window-center', 'monitor-center', 'none'].includes(
      result.indicatorPosition,
    ) ||
    !['compact', 'pill', 'ring', 'classic'].includes(result.indicatorStyle) ||
    !validIndicatorHtml(result.indicatorHtml) ||
    !gestureIndicatorThemes.includes(result.indicatorTheme) ||
    !Number.isFinite(result.indicatorOpacity) ||
    result.indicatorOpacity < 0.1 ||
    result.indicatorOpacity > 1 ||
    typeof result.indicatorShowNoAction !== 'boolean' ||
    Object.keys(defaults).some((key) => (value as Record<string, unknown>)[key] === null)
  )
    throw Error(hostText('settings.gestures.options'));
  return result;
}
