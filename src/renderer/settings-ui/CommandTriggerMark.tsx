import type { CommandTriggerKind } from '../../shared/command-triggers';
import { touchpadId, touchpadTitle, type TouchpadGestureId } from '../../shared/touchpad-gestures';
import { Icon } from '../../shared/ui-icons';
import { useHostTranslation } from '../HostTranslation';
import './command-trigger-mark.css';

const kinds = {
  shortcuts: { icon: 'keyboard', label: 'settings.commandTriggers.keys' },
  gestures: { icon: 'mouse', label: 'settings.commandTriggers.mouse' },
  'touchpad-gestures': { icon: 'touchpad', label: 'settings.commandTriggers.touchpad' },
} as const;

export function CommandTriggerDisabledBadge({
  kind,
  input,
  methodEnabled,
  touchpadInputs,
}: {
  kind: CommandTriggerKind;
  input: string;
  methodEnabled?: boolean;
  touchpadInputs?: Record<TouchpadGestureId, boolean>;
}) {
  const { t } = useHostTranslation();
  const reason =
    methodEnabled === false
      ? t('settings.commandTriggers.gestureDisabled', { kind: t(kinds[kind].label) })
      : kind === 'touchpad-gestures' && touchpadInputs?.[touchpadId(input)] === false
        ? t('settings.commandTriggers.touchpadInputDisabled', { input: touchpadTitle(input) })
        : undefined;
  return reason ? (
    <span className="binding-disabled-badge" role="img" aria-label={reason} title={reason}>
      OFF
    </span>
  ) : null;
}

export function CommandTriggerMark({ kind, input }: { kind: CommandTriggerKind; input: string }) {
  const { t } = useHostTranslation();
  const label = t('settings.commandTriggers.input', { kind: t(kinds[kind].label), input });
  return (
    <kbd className="binding-trigger-mark" data-trigger-kind={kind} title={label} aria-label={label}>
      <span className="binding-trigger-icon" aria-hidden="true">
        <Icon name={kinds[kind].icon} />
      </span>
      <span>{input}</span>
    </kbd>
  );
}
