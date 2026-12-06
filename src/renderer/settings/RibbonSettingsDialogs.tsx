import { ribbonDisplayStyles, type RibbonDisplayStyle } from '../../shared/bar-layout';
import { LayoutCommandDialog } from '../settings-ui/LayoutCommandDialog';
import { LayoutSeparatorDialog } from '../settings-ui/LayoutSeparatorDialog';
import { LayoutButtonAppearanceFields } from '../settings-ui/LayoutButtonAppearanceFields';
import type { Dispatch, SetStateAction } from 'react';
import { useHostTranslation } from '../HostTranslation';
import type { Settings } from '../../shared/contracts';
import { ribbonGroupIcons } from '../../shared/ribbon';
import type {
  RibbonBuiltinIcon,
  RibbonCommandButton,
  RibbonDisplayMode,
  RibbonGroup,
  RibbonIconOverride,
  RibbonItemOverride,
  RibbonPlacement,
} from '../../shared/ribbon';
import type { UiCommand } from '../../shared/commands';
import type { RegisteredImageRef } from '../../shared/registered-images';
import type { IconName } from '../../shared/ui-icons';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { SettingsColorPicker } from '../settings-ui/SettingsColorPicker';
import { SettingsField } from '../settings-ui/SettingsSections';
import { RibbonIconPicker } from '../settings-ui/RibbonIconPicker';
import { CommandSelectionDialog } from '../settings-ui/CommandSelectionDialog';

export type RibbonButtonDialogState = {
  button: RibbonCommandButton;
  adding: boolean;
  placement: RibbonPlacement;
  before: string;
};

export type RibbonSeparatorDialogState = {
  id: string;
  title: string;
  before: string;
};

export type RibbonGroupDialogState = {
  group: RibbonGroup;
  adding: boolean;
  placement: RibbonPlacement;
  before: string;
  iconRevision?: number;
};

export type RibbonItemDialogState = {
  id: string;
  title: string;
  originalTitle: string;
  displayStyle: RibbonDisplayStyle;
  icon?: RibbonBuiltinIcon | null;
  originalIcon: IconName;
  originalImage?: RegisteredImageRef;
  displayModeIcons?: RibbonItemOverride['displayModeIcons'];
  iconRevision?: number;
  image?: RegisteredImageRef | null;
  before: string;
};

export type RibbonConfirmationState = { before: string } & (
  | { kind: 'button'; button: RibbonCommandButton }
  | { kind: 'group'; group: RibbonGroup }
  | { kind: 'missing'; missing: { id: string; title: string } }
);

export function RibbonSettingsDialogs({
  layout,
  commands,
  rightClickCommand,
  pending,
  busy,
  colorValid,
  setColorValid,
  picker,
  setPicker,
  confirmation,
  setConfirmation,
  dialog,
  setDialog,
  itemDialog,
  setItemDialog,
  separatorDialog,
  setSeparatorDialog,
  buttonDialog,
  setButtonDialog,
  changeModeIcon,
  apply,
  run,
}: {
  layout: Settings['ribbon'];
  commands: UiCommand[];
  rightClickCommand: string;
  pending: boolean;
  busy: boolean;
  colorValid: boolean;
  setColorValid: Dispatch<SetStateAction<boolean>>;
  picker: boolean;
  setPicker: Dispatch<SetStateAction<boolean>>;
  confirmation: RibbonConfirmationState | undefined;
  setConfirmation: Dispatch<SetStateAction<RibbonConfirmationState | undefined>>;
  dialog: RibbonGroupDialogState | undefined;
  setDialog: Dispatch<SetStateAction<RibbonGroupDialogState | undefined>>;
  itemDialog: RibbonItemDialogState | undefined;
  setItemDialog: Dispatch<SetStateAction<RibbonItemDialogState | undefined>>;
  separatorDialog: RibbonSeparatorDialogState | undefined;
  setSeparatorDialog: Dispatch<SetStateAction<RibbonSeparatorDialogState | undefined>>;
  buttonDialog: RibbonButtonDialogState | undefined;
  setButtonDialog: Dispatch<SetStateAction<RibbonButtonDialogState | undefined>>;
  changeModeIcon(mode: RibbonDisplayMode, changes: RibbonIconOverride): void;
  apply(operation: unknown): Promise<void>;
  run(operation: unknown): void;
}) {
  const { t: translate } = useHostTranslation();
  const originalBuiltinIcon = ribbonGroupIcons.find((icon) => icon === itemDialog?.originalIcon);
  return (
    <>
      {confirmation && (
        <SettingsDialog
          applyAppearance="destructive"
          title={
            confirmation.kind === 'button'
              ? translate('settings.ribbonSettings.deleteButton')
              : confirmation.kind === 'group'
                ? translate('settings.ribbonSettings.ungroup')
                : translate('settings.ribbonSettings.removeMissing')
          }
          onClose={() => setConfirmation(undefined)}
          valid={!pending && !busy}
          applyLabel={
            confirmation.kind === 'group'
              ? translate('settings.ribbonSettings.ungroupAction')
              : translate('settings.ribbonSettings.delete')
          }
          onApply={async () => {
            if (confirmation.before !== JSON.stringify(layout))
              throw Error(translate('settings.ribbonSettings.conflict'));
            await apply(
              confirmation.kind === 'button'
                ? { kind: 'removeButton', id: confirmation.button.id }
                : confirmation.kind === 'group'
                  ? { kind: 'ungroup', id: confirmation.group.id }
                  : { kind: 'removeMissing', id: confirmation.missing.id },
            );
          }}
        >
          <p>
            {confirmation.kind === 'button'
              ? translate('settings.ribbonSettings.deleteButtonConfirm', {
                  title: confirmation.button.title,
                })
              : confirmation.kind === 'group'
                ? translate('settings.ribbonSettings.ungroupConfirm', {
                    value: confirmation.group.title || translate('settings.ribbonSettings.group'),
                  })
                : translate('settings.ribbonSettings.removeMissingConfirm', {
                    title: confirmation.missing.title,
                  })}
          </p>
        </SettingsDialog>
      )}
      {dialog && (
        <SettingsDialog
          resetAction={{
            label: translate('settings.ribbonSettings.resetIcon'),
            onClick: () =>
              setDialog(
                (current) =>
                  current && {
                    ...current,
                    iconRevision: (current.iconRevision ?? 0) + 1,
                    group: { ...current.group, icon: 'folder', image: null },
                  },
              ),
          }}
          title={
            dialog.adding
              ? translate('settings.ribbonSettings.newGroup')
              : translate('settings.ribbonSettings.editGroup')
          }
          onClose={() => setDialog(undefined)}
          valid={!pending && !busy && dialog.group.title.trim().length <= 80 && colorValid}
          applyLabel={
            dialog.adding
              ? translate('settings.ribbonSettings.add')
              : translate('settings.ribbonSettings.apply')
          }
          onApply={async () => {
            if (dialog.before !== JSON.stringify(layout))
              throw Error(translate('settings.ribbonSettings.editConflict'));
            const {
              id,
              title,
              icon,
              expansion,
              color = null,
              image,
              displayStyle = 'both',
            } = dialog.group;
            await apply(
              dialog.adding
                ? {
                    kind: 'addGroup',
                    id,
                    title,
                    icon,
                    expansion,
                    displayStyle,
                    color,
                    ...(image !== undefined ? { image } : {}),
                    placement: dialog.placement,
                  }
                : {
                    kind: 'updateGroup',
                    id,
                    changes: {
                      title,
                      icon,
                      expansion,
                      displayStyle,
                      color,
                      ...(image !== undefined ? { image } : {}),
                    },
                  },
            );
          }}
        >
          <div>
            <LayoutButtonAppearanceFields
              group
              placeholder={translate('settings.ribbonSettings.groupNameHint')}
              title={dialog.group.title}
              onTitle={(title) =>
                setDialog(
                  (current) => current && { ...current, group: { ...current.group, title } },
                )
              }
              styles={ribbonDisplayStyles}
              displayStyle={dialog.group.displayStyle ?? 'both'}
              onStyle={(displayStyle) =>
                setDialog(
                  (current) => current && { ...current, group: { ...current.group, displayStyle } },
                )
              }
              revision={dialog.iconRevision}
              picker={{
                preferImage: dialog.adding && !dialog.iconRevision,
                value: dialog.group.icon,
                image: dialog.group.image,
                onImage: (image) =>
                  setDialog(
                    (current) => current && { ...current, group: { ...current.group, image } },
                  ),
                onChange: (icon) =>
                  setDialog(
                    (current) => current && { ...current, group: { ...current.group, icon } },
                  ),
              }}
            />
            <SettingsField
              settingKey="expansion"
              title={translate('settings.ribbonSettings.expansion')}
            >
              <select
                aria-label={translate('settings.ribbonSettings.expansion')}
                value={dialog.group.expansion}
                onChange={(e) =>
                  setDialog({
                    ...dialog,
                    group: {
                      ...dialog.group,
                      expansion: e.target.value as RibbonGroup['expansion'],
                    },
                  })
                }
              >
                <option value="persistent">
                  {translate('settings.ribbonSettings.persistent')}
                </option>
                <option value="temporary">{translate('settings.ribbonSettings.temporary')}</option>
              </select>
            </SettingsField>
            <SettingsField settingKey="color" title={translate('settings.ribbonSettings.color')}>
              <SettingsColorPicker
                value={dialog.group.color ?? null}
                allowNone
                onValidityChange={setColorValid}
                onChange={(color) =>
                  setDialog(
                    (current) => current && { ...current, group: { ...current.group, color } },
                  )
                }
              />
            </SettingsField>
          </div>
        </SettingsDialog>
      )}
      {itemDialog && (
        <SettingsDialog
          resetAction={{
            label: translate('settings.ribbonSettings.resetIcon'),
            onClick: () =>
              setItemDialog(
                (current) =>
                  current && {
                    ...current,
                    iconRevision: (current.iconRevision ?? 0) + 1,
                    icon: null,
                    image: null,
                    ...(current.id === 'ribbon-display-mode' ? { displayModeIcons: null } : {}),
                  },
              ),
          }}
          title={translate('settings.ribbonSettings.editButton')}
          applyLabel={translate('settings.ribbonSettings.apply')}
          valid={!pending && !busy && itemDialog.title.trim().length <= 80}
          onClose={() => setItemDialog(undefined)}
          onApply={async () => {
            if (itemDialog.before !== JSON.stringify(layout))
              throw Error(translate('settings.ribbonSettings.editConflict'));
            await apply({
              kind: 'updateItem',
              id: itemDialog.id,
              changes: {
                title: itemDialog.title,
                displayStyle: itemDialog.displayStyle,
                ...(itemDialog.icon !== undefined ? { icon: itemDialog.icon } : {}),
                ...(itemDialog.image !== undefined ? { image: itemDialog.image } : {}),
                ...(itemDialog.displayModeIcons !== undefined
                  ? { displayModeIcons: itemDialog.displayModeIcons }
                  : {}),
              },
            });
          }}
        >
          <div>
            <LayoutButtonAppearanceFields
              title={itemDialog.title}
              titleHint={translate('settings.ribbonSettings.buttonNameHint')}
              placeholder={itemDialog.originalTitle}
              onTitle={(title) => setItemDialog({ ...itemDialog, title })}
              styles={ribbonDisplayStyles}
              displayStyle={itemDialog.displayStyle}
              onStyle={(displayStyle) => setItemDialog({ ...itemDialog, displayStyle })}
            >
              {itemDialog.id === 'ribbon-display-mode' ? (
                (['compact', 'expanded'] as const).map((mode) => {
                  const appearance = itemDialog.displayModeIcons?.[mode] ?? {
                    icon: itemDialog.icon,
                    image: itemDialog.image,
                  };
                  return (
                    <div key={mode} data-testid={`ribbon-mode-icon-${mode}`}>
                      <RibbonIconPicker
                        settingKey="displayModeIcons"
                        key={`${mode}:${itemDialog.iconRevision ?? 0}`}
                        label={translate(
                          mode === 'compact'
                            ? 'settings.ribbonSettings.compactIcon'
                            : 'settings.ribbonSettings.expandedIcon',
                        )}
                        value={appearance.icon ?? (mode === 'compact' ? 'chevron' : 'chevron-left')}
                        image={appearance.image}
                        onChange={(icon) => changeModeIcon(mode, { icon })}
                        onImage={(image) => changeModeIcon(mode, { image })}
                      />
                    </div>
                  );
                })
              ) : (
                <RibbonIconPicker
                  key={`${itemDialog.id}:${itemDialog.iconRevision ?? 0}`}
                  label={translate('settings.ribbonSettings.buttonIcon')}
                  value={itemDialog.icon ?? originalBuiltinIcon ?? null}
                  defaultChoice={
                    originalBuiltinIcon
                      ? undefined
                      : {
                          icon: itemDialog.originalIcon,
                          onSelect: () =>
                            setItemDialog((current) => current && { ...current, icon: null }),
                        }
                  }
                  image={itemDialog.image ?? (itemDialog.icon ? null : itemDialog.originalImage)}
                  onChange={(icon) => setItemDialog((current) => current && { ...current, icon })}
                  onImage={(image) => setItemDialog((current) => current && { ...current, image })}
                />
              )}
            </LayoutButtonAppearanceFields>
          </div>
        </SettingsDialog>
      )}
      {separatorDialog && (
        <LayoutSeparatorDialog
          initial={separatorDialog.title}
          busy={pending || busy}
          close={() => setSeparatorDialog(undefined)}
          save={async (title) => {
            if (separatorDialog.before !== JSON.stringify(layout))
              throw Error(translate('settings.ribbonSettings.editConflict'));
            await apply({ kind: 'updateSeparator', id: separatorDialog.id, changes: { title } });
          }}
        />
      )}
      {buttonDialog && (
        <LayoutCommandDialog
          styles={ribbonDisplayStyles}
          adding={buttonDialog.adding}
          busy={pending || busy}
          commands={commands}
          close={() => setButtonDialog(undefined)}
          initial={{
            commandId: buttonDialog.button.commandId,
            title: buttonDialog.button.title,
            icon: buttonDialog.button.icon,
            image: buttonDialog.button.image,
            displayStyle: buttonDialog.button.displayStyle ?? 'both',
          }}
          save={async (changes) => {
            if (buttonDialog.before !== JSON.stringify(layout))
              throw Error(translate('settings.ribbonSettings.editConflict'));
            const id = buttonDialog.button.id;
            await apply(
              buttonDialog.adding
                ? { kind: 'addButton', id, ...changes, placement: buttonDialog.placement }
                : { kind: 'updateButton', id, changes },
            );
          }}
        />
      )}
      {picker && (
        <CommandSelectionDialog
          commands={commands.filter((c) => !c.hidden)}
          initialCommandId={rightClickCommand}
          onClose={() => setPicker(false)}
          onChoose={(command) => run({ kind: 'setRightClickCommand', commandId: command.id })}
        />
      )}
    </>
  );
}
