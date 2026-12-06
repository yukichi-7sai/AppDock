import { titlebarDisplayStyles } from '../../shared/bar-layout';
import { LayoutCommandDialog } from '../settings-ui/LayoutCommandDialog';
import { LayoutSeparatorDialog } from '../settings-ui/LayoutSeparatorDialog';
import { useState } from 'react';
import type { UiCommand } from '../../shared/commands';
import {
  titlebarButtonIcon,
  isTitlebarCommand,
  type TitlebarItemSettings,
} from '../../shared/titlebar';
import { useHostTranslation } from '../HostTranslation';
import { LayoutButtonAppearanceFields } from '../settings-ui/LayoutButtonAppearanceFields';
import { SettingsDialog } from '../settings-ui/SettingsModal';

export interface TitlebarEditDraft {
  id: string;
  placement: string;
  kind: 'command' | 'group' | 'separator';
  adding: boolean;
  before: string;
  editableCommand: boolean;
  initial: TitlebarItemSettings;
}
export function TitlebarItemDialog({
  draft,
  commands,
  busy,
  close,
  save,
}: {
  draft: TitlebarEditDraft;
  commands: UiCommand[];
  busy: boolean;
  close(): void;
  save(value: TitlebarItemSettings): Promise<void>;
}) {
  const { t } = useHostTranslation();
  const [item, setItem] = useState(draft.initial);
  const [reset, setReset] = useState(0);
  const { adding } = draft;
  if (draft.kind === 'command')
    return (
      <LayoutCommandDialog
        initial={{
          ...draft.initial,
          title: draft.initial.title ?? '',
          commandId: draft.initial.commandId ?? '',
          displayStyle: draft.initial.displayStyle ?? 'both',
        }}
        styles={titlebarDisplayStyles}
        adding={adding}
        busy={busy}
        commands={commands.filter((c) => isTitlebarCommand(c.id))}
        fixedCommand={!draft.editableCommand}
        defaultIcon={titlebarButtonIcon}
        close={close}
        save={save}
      />
    );
  if (draft.kind === 'separator')
    return (
      <LayoutSeparatorDialog
        initial={draft.initial.title ?? ''}
        busy={busy}
        close={close}
        save={(title) => save({ title })}
      />
    );
  const update = (value: Partial<TitlebarItemSettings>) => setItem((old) => ({ ...old, ...value }));
  return (
    <SettingsDialog
      title={t(adding ? 'titlebar.addGroup' : 'titlebar.editGroup')}
      onClose={close}
      externalPending={busy}
      applyLabel={t(adding ? 'settings.ribbonSettings.add' : 'settings.ribbonSettings.apply')}
      resetAction={{
        label: t('settings.ribbonSettings.resetIcon'),
        onClick: () => {
          update({ icon: null, image: null });
          setReset((old) => old + 1);
        },
      }}
      valid={(item.title?.trim().length ?? 0) <= 80}
      onApply={() =>
        save({ ...item, title: item.title?.trim() || t('settings.ribbonSettings.group') })
      }
    >
      <LayoutButtonAppearanceFields
        group
        title={item.title ?? ''}
        onTitle={(title) => update({ title })}
        styles={titlebarDisplayStyles}
        displayStyle={item.displayStyle ?? 'both'}
        onStyle={(displayStyle) => update({ displayStyle })}
        revision={reset}
        picker={{
          value: item.icon ?? null,
          defaultChoice: { icon: 'folder', onSelect: () => update({ icon: null }) },
          preferImage: adding && !reset,
          image: item.image,
          onImage: (image) => update({ image }),
          onChange: (icon) => update({ icon }),
        }}
      />
    </SettingsDialog>
  );
}
