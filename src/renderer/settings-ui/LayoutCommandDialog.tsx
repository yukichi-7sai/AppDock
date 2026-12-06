import { useState } from 'react';
import type { BarDisplayStyle } from '../../shared/bar-layout';
import type { UiCommand } from '../../shared/commands';
import type { RibbonIconOverride } from '../../shared/ribbon';
import type { IconName } from '../../shared/ui-icons';
import { useHostTranslation } from '../HostTranslation';
import { CommandSelectButton } from './CommandSelectButton';
import { CommandSelectionDialog } from './CommandSelectionDialog';
import { LayoutButtonAppearanceFields } from './LayoutButtonAppearanceFields';
import { SettingsDialog } from './SettingsModal';
import { SettingsField } from './SettingsSections';

type CommandDraft<S extends BarDisplayStyle> = RibbonIconOverride & {
  title: string;
  commandId: string;
  displayStyle: S;
};
export function LayoutCommandDialog<S extends BarDisplayStyle>({
  initial,
  styles,
  adding,
  busy,
  commands,
  fixedCommand,
  defaultIcon,
  close,
  save,
}: {
  initial: CommandDraft<S>;
  styles: readonly S[];
  adding: boolean;
  busy: boolean;
  commands: UiCommand[];
  fixedCommand?: boolean;
  defaultIcon?: (command: string) => IconName;
  close(): void;
  save(value: CommandDraft<S>): Promise<void>;
}) {
  const { t } = useHostTranslation();
  const [item, setItem] = useState(initial);
  const [nameEdited, setNameEdited] = useState(!adding);
  const [picking, setPicking] = useState(false);
  const [revision, setRevision] = useState(0);
  const update = (changes: Partial<CommandDraft<S>>) =>
    setItem((current) => ({ ...current, ...changes }));
  const command = commands.find((c) => c.id === item.commandId);
  return (
    <>
      <SettingsDialog
        title={t(
          adding ? 'settings.ribbonSettings.newCommand' : 'settings.ribbonSettings.editCommand',
        )}
        applyLabel={t(adding ? 'settings.ribbonSettings.add' : 'settings.ribbonSettings.apply')}
        onClose={close}
        externalPending={busy}
        valid={!!item.commandId && !!item.title.trim() && item.title.trim().length <= 80}
        resetAction={{
          label: t('settings.ribbonSettings.resetIcon'),
          onClick: () => {
            update({ icon: defaultIcon ? null : 'extensions', image: null });
            setRevision((r) => r + 1);
          },
        }}
        onApply={() => save({ ...item, title: item.title.trim() })}
      >
        {!fixedCommand && (
          <SettingsField
            settingKey="commandId"
            title={t('settings.ribbonSettings.command')}
            description={
              item.commandId && !command?.available
                ? t('settings.ribbonSettings.commandUnavailable')
                : undefined
            }
          >
            <CommandSelectButton
              aria-label={t('settings.ribbonSettings.chooseCommand')}
              onClick={() => setPicking(true)}
              commandTitle={command?.title ?? (item.commandId || undefined)}
            />
          </SettingsField>
        )}
        <LayoutButtonAppearanceFields
          title={item.title}
          onTitle={(title) => {
            setNameEdited(true);
            update({ title });
          }}
          styles={styles}
          displayStyle={item.displayStyle}
          onStyle={(displayStyle) => update({ displayStyle })}
          revision={revision}
          picker={{
            value: item.icon ?? null,
            image: item.image,
            preferImage: adding && !revision,
            defaultChoice: defaultIcon && {
              icon: defaultIcon(item.commandId),
              onSelect: () => update({ icon: null }),
            },
            onChange: (icon) => update({ icon }),
            onImage: (image) => update({ image }),
          }}
        />
      </SettingsDialog>
      {picking && (
        <CommandSelectionDialog
          commands={commands.filter((c) => !c.hidden)}
          initialCommandId={item.commandId}
          onClose={() => setPicking(false)}
          onChoose={(selected) =>
            update({ commandId: selected.id, ...(!nameEdited && { title: selected.title }) })
          }
        />
      )}
    </>
  );
}
