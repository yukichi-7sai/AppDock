import { commandTriggerKinds, type CommandTriggerKind } from '../../shared/command-triggers';
import { useHostTranslation } from '../HostTranslation';
import { ContextMenu } from '../ui/context-menu/ContextMenu';
import { triggerKindIcons } from './CommandAssignmentDetails';
import { gestureMethodLabels } from './gesture-assignment-targets';

export function GestureMethodMenu({
  opener,
  close,
  select,
}: {
  opener: HTMLElement;
  close(): void;
  select(kind: CommandTriggerKind): void;
}) {
  const { t } = useHostTranslation();
  return (
    <ContextMenu
      title={t('gestureAssignments.devices')}
      opener={opener}
      close={close}
      items={commandTriggerKinds.map((kind) => ({
        label: t(gestureMethodLabels[kind]),
        icon: triggerKindIcons[kind],
        run: () => select(kind),
      }))}
    />
  );
}
