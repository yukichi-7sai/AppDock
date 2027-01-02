import { hostText } from '../../../../shared/i18n';
import { gestureTargetExcluded } from '../../../../shared/gesture-exclusions';
import { resolveGestureHtml } from '../../../../shared/gesture-html';
import {
  planTouchpadCommands,
  touchpadGestureTypes,
  touchpadTriggerEnabled,
  type TouchpadGestureId,
  type TouchpadGestureSettings,
} from '../../../../shared/touchpad-gestures';
import {
  touchpadTriggerContext,
  type TouchpadIndicatorItem,
} from '../../../../shared/touchpad-indicator';
import type { GestureIndicatorModel, IndicatorDirection } from '../../../../shared/gesture-indicator';
import type { GestureContext } from '../../../../shared/gestures';
import type { CommandCatalogEntry } from '../../../../shared/command-execution';
import type { ConditionEnvironment } from '../../../../shared/command-conditions';

export function touchpadIndicatorModel(
  item: TouchpadIndicatorItem,
  settings: TouchpadGestureSettings,
  current: GestureContext,
  commands: (CommandCatalogEntry & { title: string })[],
  environment: ConditionEnvironment,
): GestureIndicatorModel | undefined {
  const neutral = item.phase === 'neutral';
  const prefix = item.gesture.split('.')[0];
  const enabled = neutral
    ? Object.entries(settings.inputs).some(
        ([id, on]) =>
          on && id.startsWith(prefix + '.') && !id.endsWith('.tap') && !id.endsWith('.click'),
      )
    : touchpadTriggerEnabled(settings, item.gesture) && settings.inputEnabled?.[item.gesture] !== false;
  if (!enabled || settings.indicatorPosition === 'none') return;
  const context = touchpadTriggerContext(item, current);
  if (gestureTargetExcluded(settings, context.target?.processName)) return;
  const plan = (gesture: TouchpadGestureId) =>
    planTouchpadCommands(settings, gesture, context, commands, environment);
  const names = new Map(commands.map((command) => [command.id, command.title]));
  const titles = neutral ? [] : plan(item.gesture).commands.map((id) => names.get(id) ?? id);
  if (!neutral && !titles.length && !settings.indicatorShowNoAction) return;
  const captions = neutral
    ? [hostText('settings.touchpadIndicator.neutralHint')]
    : titles.length
      ? titles
          .slice(0, 3)
          .concat(
            titles.length > 3
              ? [hostText('services.gestures.indicatorMore', { count: titles.length - 3 })]
              : [],
          )
      : [hostText('services.gestures.indicatorNoAction')];
  const captionRows = Math.max(
    1,
    ...touchpadGestureTypes
      .filter(
        ([id]) => id.startsWith(prefix + '.') && !id.endsWith('.tap') && !id.endsWith('.click'),
      )
      .map(([id]) => {
        return touchpadTriggerEnabled(settings, id) ? Math.min(4, plan(id).commands.length) : 0;
      }),
  );
  const position =
    settings.indicatorPosition === 'monitor-center'
      ? item.placement.monitorCenter
      : settings.indicatorPosition === 'window-center'
        ? item.placement.windowCenter
        : item.placement.origin;
  return {
    ...position,
    process: item.target.processName ? item.target.processName + '.exe' : '',
    directions: neutral ? [] : (item.gesture.split('.')[1].split('-') as IndicatorDirection[]),
    captions,
    captionRows,
    opacity: settings.indicatorOpacity,
    style: settings.indicatorStyle,
    html: resolveGestureHtml(settings.indicatorHtml, settings.indicatorStyle),
    theme: settings.indicatorTheme,
    phase: item.phase,
    status: hostText(
      neutral
        ? 'settings.touchpadIndicator.neutral'
        : item.phase === 'tracking'
          ? 'settings.touchpadIndicator.tracking'
          : titles.length
            ? 'settings.touchpadIndicator.ready'
            : 'settings.touchpadIndicator.noActionReady',
      { fingers: prefix === 'three' ? 3 : 4 },
    ),
  };
}
