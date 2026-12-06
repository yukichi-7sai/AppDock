import { barEntries, type BarItem } from '../../shared/bar-layout';
import {
  BarLayoutList,
  useBarLayoutOrder,
  type LayoutListItem,
} from '../settings-ui/BarLayoutList';
import { useMemo, useState } from 'react';
import type { UiCommand } from '../../shared/commands';
import {
  isTitlebarSeparator,
  titlebarBuiltinIds,
  titlebarCommands,
  titlebarSides,
  type TitlebarItemSettings,
  type TitlebarLayout,
} from '../../shared/titlebar';
import {
  replaceTitlebarItem,
  moveTitlebarItem,
  removeTitlebarItem,
} from '../../shared/titlebar-edit';
import { useHostTranslation } from '../HostTranslation';
import { CommandLayoutSection } from '../settings-ui/CommandLayoutSection';
import { SettingsSection } from '../settings-ui/SettingsSections';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { Toggle } from '../settings-ui/Toggle';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { SettingRow } from './SettingRow';
import type { FormEditor } from './SettingsForm';
import { TitlebarItemDialog, type TitlebarEditDraft } from './TitlebarItemDialog';

export function TitlebarSettings({
  editor,
  commands,
  busy,
}: {
  editor: FormEditor;
  commands: UiCommand[];
  busy: boolean;
}) {
  const { t } = useHostTranslation();
  const settings = editor.value;
  const layout = settings.titlebar;
  const rows = useMemo(
    () => new Map(barEntries(layout, titlebarSides).map((item) => [item.id, item])),
    [layout],
  );
  const groups = new Map([...rows].filter(([, item]) => item.kind === 'group'));
  const byId = new Map(commands.map((command) => [command.id, command]));
  const [draft, setDraft] = useState<TitlebarEditDraft>();
  const [removing, setRemoving] = useState<{ id: string; before: string }>();
  const name = (id: string) =>
    (groups.has(id) ? groups.get(id)?.title || t('settings.ribbonSettings.group') : undefined) ??
    rows.get(id)?.title ??
    (isTitlebarSeparator(id)
      ? t('titlebar.separator')
      : (byId.get(rows.get(id)?.commandId ?? id)?.title ?? rows.get(id)?.commandId ?? id));
  const write = (next: TitlebarLayout) => editor.edit({ ...settings, titlebar: next });
  const apply = (next: TitlebarLayout) => editor.apply({ ...settings, titlebar: next });
  const unchanged = (before: string) => {
    if (before !== JSON.stringify(layout)) throw Error(t('titlebar.layoutChanged'));
  };
  const order = useBarLayoutOrder(layout, busy, (id, from, to, before) => {
    const next = moveTitlebarItem(layout, id, from, to, before ?? undefined);
    if (next !== layout) void write(next);
  });
  const open = (kind: TitlebarEditDraft['kind'], placement: string, original?: string) => {
    const adding = !original;
    const id = original ?? (kind === 'group' ? 'group:' : 'button:') + crypto.randomUUID();
    const row = rows.get(id);
    const commandId = kind === 'command' ? (row?.commandId ?? original) : undefined;
    setDraft({
      id,
      kind,
      placement,
      adding,
      editableCommand: !titlebarBuiltinIds.has(id),
      before: JSON.stringify(layout),
      initial: {
        icon: row?.icon,
        image: row?.image,
        title: original ? name(id) : '',
        commandId,
        displayStyle:
          row?.displayStyle ??
          (titlebarBuiltinIds.has(id) && id !== titlebarCommands.palette ? 'icon' : 'both'),
      },
    });
  };
  const save = async (value: TitlebarItemSettings) => {
    if (!draft) return;
    unchanged(draft.before);
    const { id, kind, placement, adding } = draft;
    const previous = rows.get(id);
    const { title, commandId, ...decoration } = value;
    const row: BarItem =
      kind === 'separator'
        ? { id, kind, ...(title && { title }) }
        : {
            ...decoration,
            id,
            title,
            kind: titlebarBuiltinIds.has(id) ? 'builtin' : kind,
            ...(kind === 'command' && !titlebarBuiltinIds.has(id) && { commandId }),
            ...(kind === 'group' && { children: previous?.children ?? [] }),
          };
    if (previous?.hidden) row.hidden = true;
    const next =
      adding && (placement === 'left' || placement === 'right')
        ? { ...layout, [placement]: [...layout[placement], row] }
        : replaceTitlebarItem(layout, id, () => [row]);
    await apply(next);
  };
  const sides = titlebarSides.map((id) => ({ id, title: t(`titlebar.${id}`) }));
  const groupOptions = [...groups.keys()].map((id) => ({ id, title: name(id) }));
  const row = (item: BarItem, placement: string): LayoutListItem => {
    const { id, children } = item;
    const title = name(id);
    const commandTitle = byId.get(item.commandId ?? id)?.title;
    return {
      id,
      title,
      detail: children
        ? t('titlebar.groupSummary', { length: children.length })
        : commandTitle !== title
          ? commandTitle
          : undefined,
      visible: !item.hidden,
      separator: item.kind === 'separator',
      setVisible: (visible) => {
        void write(
          replaceTitlebarItem(layout, id, (current) => [{ ...current, hidden: !visible }]),
        );
      },
      edit: () =>
        open(
          item.kind === 'group' || item.kind === 'separator' ? item.kind : 'command',
          placement,
          id,
        ),
      children: children?.map((child) => row(child, id)),
      removal: titlebarBuiltinIds.has(id)
        ? undefined
        : {
            kind: children ? 'ungroup' : 'remove',
            run: () => setRemoving({ id, before: JSON.stringify(layout) }),
          },
    };
  };
  return (
    <div className="settings-form settings-sections">
      <SettingsSection title={t('titlebar.display')}>
        {(['Name', 'Mark'] as const).map((part) => {
          const key = `titlebarShow${part}` as const;
          return (
            <SettingRow key={key} pageId="titlebar" itemKey={key}>
              <Toggle
                label={t(`titlebar.show${part}`)}
                checked={settings.host[key]}
                disabled={busy}
                onChange={(value) =>
                  editor.edit({ ...settings, host: { ...settings.host, [key]: value } })
                }
              />
            </SettingRow>
          );
        })}
      </SettingsSection>
      {titlebarSides.map((side) => (
        <CommandLayoutSection
          key={side}
          title={t(`titlebar.${side}`)}
          {...settingAnchor('titlebar', side)}
          disabled={busy}
          {...order.dropZone(side)}
          onAddGroup={() => open('group', side)}
          onAddCommand={() => open('command', side)}
          onAddSeparator={() =>
            void write({
              ...layout,
              [side]: [
                ...layout[side],
                { id: 'separator:' + crypto.randomUUID(), kind: 'separator' },
              ],
            })
          }
        >
          <BarLayoutList
            items={layout[side].map((item) => row(item, side))}
            place={side}
            sides={sides}
            groups={groupOptions}
            order={order}
            bar="titlebar"
          />
        </CommandLayoutSection>
      ))}
      {draft && (
        <TitlebarItemDialog
          draft={draft}
          commands={commands}
          busy={busy}
          close={() => setDraft(undefined)}
          save={save}
        />
      )}
      {removing && (
        <SettingsDialog
          title={t(
            groups.has(removing.id)
              ? 'settings.ribbonSettings.ungroup'
              : 'settings.ribbonSettings.remove',
          )}
          applyLabel={t(
            groups.has(removing.id)
              ? 'settings.ribbonSettings.ungroupAction'
              : 'settings.ribbonSettings.remove',
          )}
          applyAppearance="destructive"
          focusCancel
          externalPending={busy}
          onClose={() => setRemoving(undefined)}
          onApply={async () => {
            unchanged(removing.before);
            await apply(removeTitlebarItem(layout, removing.id));
          }}
        >
          <p>
            {t(groups.has(removing.id) ? 'titlebar.ungroupConfirm' : 'titlebar.removeItemConfirm', {
              title: name(removing.id),
            })}
          </p>
        </SettingsDialog>
      )}
    </div>
  );
}
