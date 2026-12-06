import {
  BarLayoutList,
  useBarLayoutOrder,
  type LayoutListItem,
} from '../settings-ui/BarLayoutList';
import { useHostTranslation } from '../HostTranslation';
import { useSettingsDefaults } from './settings-defaults-context';
import { useSettingsFeedback } from '../settings-ui/SettingsStatus';
import { useMemo, useRef, useState } from 'react';
import type { ExtensionSnapshot, Settings } from '../../shared/contracts';
import { ribbonItems } from '../../shared/ribbon-items';
import {
  ribbonIndex,
  ribbonPlacement,
  ribbonRoots,
  ribbonRetainedIds,
  editRibbon,
  ribbonPresentation,
} from '../../shared/ribbon-layout';
import {
  compactRibbonWidth,
  defaultRibbonRightClickCommand,
  ribbonButtonSpacings,
  type RibbonItem,
  type RibbonItemOverride,
  type RibbonIconOverride,
  type RibbonDisplayMode,
  type RibbonButtonSpacing,
  type RibbonCommandButton,
  type RibbonGroup,
  type RibbonPlacement,
} from '../../shared/ribbon';
import type { UiCommand } from '../../shared/commands';
import { settingAnchor } from '../settings-ui/setting-anchor';
import { SettingsInput, numberInput } from '../settings-ui/SettingsInput';
import { DescriptionText } from '../settings-ui/DescriptionText';
import { SettingsSection, SettingsField } from '../settings-ui/SettingsSections';
import { Toggle } from '../settings-ui/Toggle';
import { imageReference, type RegisteredImageRef } from '../../shared/registered-images';
import { CommandSelectButton } from '../settings-ui/CommandSelectButton';
import { CommandLayoutSection } from '../settings-ui/CommandLayoutSection';
import { SettingsMcpScope } from '../settings-ui/SettingsMcpAccess';
import { settingsItemId } from '../../shared/settings-catalog';
import {
  RibbonSettingsDialogs,
  type RibbonButtonDialogState,
  type RibbonConfirmationState,
  type RibbonGroupDialogState,
  type RibbonItemDialogState,
  type RibbonSeparatorDialogState,
} from './RibbonSettingsDialogs';

export function RibbonSettings({
  settings,
  extensions,
  commands,
  onEdit,
  onChange,
  busy,
}: {
  settings: Settings;
  extensions: ExtensionSnapshot[];
  commands: UiCommand[];
  onEdit(operation: unknown, before: Settings['ribbon']): Promise<unknown>;
  onChange(settings: Settings): void | Promise<boolean>;
  busy: boolean;
}) {
  const { t: translate } = useHostTranslation();
  const settingsDefaults = useSettingsDefaults();
  const defaults = settingsDefaults.host;
  const setButtonSpacing = (ribbonButtonSpacing: RibbonButtonSpacing) =>
    onChange({ ...settings, host: { ...settings.host, ribbonButtonSpacing } });
  const layout = settings.ribbon;
  const indexById = useMemo(() => ribbonIndex(layout), [layout]);
  const catalog = useMemo(() => ribbonItems(extensions, layout), [extensions, layout]);
  const groups = catalog.flatMap((item) => (item.group ? [item.group] : []));
  const [colorValid, setColorValid] = useState(true);
  const [picker, setPicker] = useState(false);
  const [buttonDialog, setButtonDialog] = useState<RibbonButtonDialogState>();
  const [separatorDialog, setSeparatorDialog] = useState<RibbonSeparatorDialogState>();
  const [error, setError] = useState(''),
    [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const [dialog, setDialog] = useState<RibbonGroupDialogState>();
  const [itemDialog, setItemDialog] = useState<RibbonItemDialogState>();
  const [confirmation, setConfirmation] = useState<RibbonConfirmationState>();
  const changeModeIcon = (mode: RibbonDisplayMode, changes: RibbonIconOverride) => {
    setItemDialog(
      (current) =>
        current && {
          ...current,
          displayModeIcons: {
            ...current.displayModeIcons,
            [mode]: {
              ...(current.displayModeIcons?.[mode] ?? { icon: current.icon, image: current.image }),
              ...changes,
            },
          },
        },
    );
  };
  const commandTitle = (id: string) => commands.find((c) => c.id === id)?.title ?? id;
  const rightClickCommand = layout.rightClickCommand ?? defaultRibbonRightClickCommand;
  const items = [
    ...catalog,
    ...ribbonRetainedIds(layout, catalog).map((id) => ({
      id,
      title: indexById.rows.get(id)?.lastKnownTitle || id,
      icon: 'extensions' as const,
    })),
  ];
  const roots = ribbonRoots(layout, items);
  const apply = async (operation: unknown) => {
    if (pendingRef.current || pending || busy)
      throw Error(translate('settings.ribbonSettings.editConflict'));
    editRibbon(layout, catalog, operation, settingsDefaults.ribbon);
    pendingRef.current = true;
    setPending(true);
    setError('');
    try {
      await onEdit(operation, layout);
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };
  const run = (operation: unknown) => {
    if (pendingRef.current || pending || busy) return;
    void apply(operation).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  };
  const moveTo = (
    id: string,
    parentId: string | null,
    placement?: RibbonPlacement,
    beforeId?: string | null,
  ) => {
    const previous = indexById.parents.get(id);
    if (
      parentId === null &&
      beforeId === undefined &&
      previous &&
      ribbonPlacement(layout, previous.id, items, indexById) === placement
    ) {
      const siblings = roots.filter(
        (item) => ribbonPlacement(layout, item.id, items, indexById) === placement,
      );
      beforeId = siblings[siblings.findIndex((item) => item.id === previous.id) + 1]?.id ?? null;
    }
    run({
      kind: 'moveItem',
      id,
      parentId,
      beforeId: beforeId ?? null,
      ...(parentId ? {} : { placement }),
    });
  };
  const order = useBarLayoutOrder(layout, pending || busy, (id, _from, to, before) =>
    to === 'top' || to === 'bottom'
      ? moveTo(id, null, to, before)
      : moveTo(id, to, undefined, before),
  );
  const sides = (['top', 'bottom'] as const).map((id) => ({
    id,
    title: translate(`settings.ribbonSettings.${id}`),
  }));
  const groupOptions = groups.map((g) => ({
    id: g.id,
    title: g.title || translate('settings.ribbonSettings.group'),
  }));
  const itemsById = new Map(items.map((i) => [i.id, i]));
  const known = new Set(catalog.map((i) => i.id));
  const open = (group: RibbonGroup | undefined, placement: RibbonPlacement) => {
    setColorValid(true);
    setDialog({
      group: group
        ? structuredClone(group)
        : {
            id: `group:${crypto.randomUUID()}`,
            title: '',
            icon: 'folder',
            expansion: 'persistent',
            children: [],
          },
      adding: !group,
      placement,
      before: JSON.stringify(layout),
    });
  };
  const row = (entry: RibbonItem): LayoutListItem => {
    const item = { ...entry, ...ribbonPresentation(layout, entry, indexById) };
    const { command, group } = item;
    const missing = !known.has(item.id);
    const sourceImage =
      entry.image ??
      (entry.contribution?.imageSetting
        ? (settings.extensions[entry.extensionId!]?.settings[entry.contribution.imageSetting] ??
          extensions
            .find((value) => value.id === entry.extensionId)
            ?.settings?.find((value) => value.key === entry.contribution!.imageSetting)?.default)
        : undefined);
    const detail = missing
      ? translate('settings.ribbonSettings.missing')
      : item.group
        ? translate('settings.ribbonSettings.groupSummary', {
            value:
              item.group.expansion === 'persistent'
                ? translate('settings.ribbonSettings.persistent')
                : translate('settings.ribbonSettings.temporary'),
            length: item.group.children.length,
          })
        : item.command
          ? `${commandTitle(item.command.commandId)}${commands.some((c) => c.id === item.command!.commandId && c.available) ? '' : translate('settings.ribbonSettings.unavailable')}`
          : item.kind === 'separator'
            ? translate('settings.ribbonSettings.separator')
            : (item.extensionId ?? 'AppDock');
    const before = () => JSON.stringify(layout);
    return {
      id: item.id,
      title: item.title,
      detail,
      visible: !indexById.rows.get(item.id)?.hidden,
      visibilityLocked: missing,
      separator: item.kind === 'separator',
      setVisible: (visible) => run({ kind: 'update', id: item.id, changes: { visible } }),
      edit: () =>
        item.kind === 'separator'
          ? setSeparatorDialog({
              id: item.id,
              title: indexById.rows.get(item.id)?.title ?? '',
              before: JSON.stringify(layout),
            })
          : item.command
            ? setButtonDialog({
                button: structuredClone(item.command),
                adding: false,
                placement: ribbonPlacement(layout, item.id, items, indexById),
                before: JSON.stringify(layout),
              })
            : item.group
              ? open(item.group, ribbonPlacement(layout, item.id, items, indexById))
              : setItemDialog({
                  id: item.id,
                  title: indexById.rows.get(item.id)?.title ?? '',
                  originalTitle: entry.title,
                  displayStyle: item.iconOnly ? 'icon' : 'both',
                  icon: indexById.rows.get(item.id)?.icon,
                  originalImage: imageReference(sourceImage) ? sourceImage : undefined,
                  displayModeIcons: structuredClone(indexById.rows.get(item.id)?.displayModeIcons),
                  originalIcon: entry.icon || 'extensions',
                  image: indexById.rows.get(item.id)?.image,
                  before: JSON.stringify(layout),
                }),
      children: group?.children.flatMap((id) => {
        const child = itemsById.get(id);
        return child ? [row(child)] : [];
      }),
      removal:
        item.kind === 'separator'
          ? { kind: 'delete', run: () => run({ kind: 'removeSeparator', id: item.id }) }
          : command
            ? {
                kind: 'delete',
                run: () => setConfirmation({ kind: 'button', button: command, before: before() }),
              }
            : group
              ? {
                  kind: 'ungroup',
                  run: () => setConfirmation({ kind: 'group', group, before: before() }),
                }
              : missing
                ? {
                    kind: 'remove',
                    run: () =>
                      setConfirmation({
                        kind: 'missing',
                        missing: { id: item.id, title: item.title },
                        before: before(),
                      }),
                  }
                : undefined,
    };
  };
  useSettingsFeedback({ error });
  return (
    <div
      className="settings-sections ribbon-settings"
      aria-label={translate('settings.ribbonSettings.title')}
    >
      <SettingsSection
        title={translate('settings.sections.behavior')}
        data-testid="ribbon-behavior-settings"
      >
        <SettingsMcpScope itemId={settingsItemId('ribbon', 'ribbonDisplayMode')}>
          <SettingsField
            title={translate('settings.ribbonSettings.manualSize')}
            description={translate('settings.ribbonSettings.manualSizeDescription')}
            {...settingAnchor('ribbon', 'ribbonDisplayMode')}
          >
            <select
              aria-label={translate('settings.ribbonSettings.manualSize')}
              disabled={busy}
              value={settings.host.ribbonDisplayMode}
              onChange={(event) =>
                onChange({
                  ...settings,
                  host: {
                    ...settings.host,
                    ribbonDisplayMode: event.target.value as RibbonDisplayMode,
                  },
                })
              }
            >
              <option value="compact">
                {translate('settings.ribbonSettings.manualSizeSmall')}
              </option>
              <option value="expanded">
                {translate('settings.ribbonSettings.manualSizeLarge')}
              </option>
            </select>
          </SettingsField>
        </SettingsMcpScope>
        <SettingsMcpScope itemId={settingsItemId('ribbon', 'ribbonExpandOnHover')}>
          <SettingsField
            title={translate('settings.ribbonSettings.expandOnHover')}
            description={
              <DescriptionText
                text={translate('settings.ribbonSettings.expandOnHoverDescription')}
              />
            }
            {...settingAnchor('ribbon', 'ribbonExpandOnHover')}
          >
            <Toggle
              label={translate('settings.ribbonSettings.expandOnHover')}
              checked={settings.host.ribbonExpandOnHover}
              disabled={busy}
              onChange={(ribbonExpandOnHover) =>
                onChange({
                  ...settings,
                  host: { ...settings.host, ribbonExpandOnHover },
                })
              }
            />
          </SettingsField>
        </SettingsMcpScope>
        <SettingsMcpScope itemId={settingsItemId('ribbon', 'ribbonHoverCollapseDelayMs')}>
          <SettingsField
            title={translate('settings.ribbonSettings.collapseDelay')}
            resettable={{
              value: settings.host.ribbonHoverCollapseDelayMs,
              defaultValue: defaults.ribbonHoverCollapseDelayMs,
              onReset: () =>
                onChange({
                  ...settings,
                  host: {
                    ...settings.host,
                    ribbonHoverCollapseDelayMs: defaults.ribbonHoverCollapseDelayMs,
                  },
                }),
            }}
            description={translate('settings.ribbonSettings.collapseDelayDescription')}
            {...settingAnchor('ribbon', 'ribbonHoverCollapseDelayMs')}
          >
            <SettingsInput
              aria-label={translate('settings.ribbonSettings.collapseDelay')}
              type="number"
              min={0}
              max={Number.MAX_SAFE_INTEGER}
              step={1}
              disabled={busy}
              value={settings.host.ribbonHoverCollapseDelayMs}
              onChange={(event) =>
                onChange({
                  ...settings,
                  host: {
                    ...settings.host,
                    ribbonHoverCollapseDelayMs: numberInput(event.target.value),
                  },
                })
              }
            />
          </SettingsField>
        </SettingsMcpScope>
        <SettingsMcpScope itemId={settingsItemId('ribbon', 'ribbonExpandedWidth')}>
          <SettingsField
            title={translate('settings.ribbonSettings.expandedWidth')}
            resettable={{
              value: settings.host.ribbonExpandedWidth,
              defaultValue: defaults.ribbonExpandedWidth,
              onReset: () =>
                onChange({
                  ...settings,
                  host: {
                    ...settings.host,
                    ribbonExpandedWidth: defaults.ribbonExpandedWidth,
                  },
                }),
            }}
            description={translate('settings.ribbonSettings.expandedWidthDescription')}
            {...settingAnchor('ribbon', 'ribbonExpandedWidth')}
          >
            <SettingsInput
              aria-label={translate('settings.ribbonSettings.expandedWidth')}
              type="number"
              min={compactRibbonWidth}
              max={Number.MAX_SAFE_INTEGER}
              step={1}
              disabled={busy}
              value={settings.host.ribbonExpandedWidth}
              onChange={(event) =>
                onChange({
                  ...settings,
                  host: { ...settings.host, ribbonExpandedWidth: numberInput(event.target.value) },
                })
              }
            />
          </SettingsField>
        </SettingsMcpScope>
        <SettingsMcpScope itemId={settingsItemId('ribbon', 'ribbonButtonSpacing')}>
          <SettingsField
            title={translate('settings.ribbonSettings.buttonSpacing')}
            description={translate('settings.ribbonSettings.buttonSpacingDescription')}
            resettable={{
              value: settings.host.ribbonButtonSpacing,
              defaultValue: defaults.ribbonButtonSpacing,
              onReset: () => setButtonSpacing(defaults.ribbonButtonSpacing),
            }}
            {...settingAnchor('ribbon', 'ribbonButtonSpacing')}
          >
            <select
              aria-label={translate('settings.ribbonSettings.buttonSpacing')}
              disabled={busy}
              value={settings.host.ribbonButtonSpacing}
              onChange={(event) => setButtonSpacing(event.target.value as RibbonButtonSpacing)}
            >
              {ribbonButtonSpacings.map((value) => (
                <option key={value} value={value}>
                  {translate(`settings.ribbonSettings.buttonSpacing.${value}`)}
                </option>
              ))}
            </select>
          </SettingsField>
        </SettingsMcpScope>
        <SettingsField
          title={translate('settings.ribbonSettings.rightClick')}
          hint={translate('settings.ribbonSettings.rightClickHint')}
          {...settingAnchor('ribbon', 'rightClickCommand')}
        >
          <CommandSelectButton
            disabled={pending}
            onClick={() => setPicker(true)}
            aria-label={translate('settings.ribbonSettings.chooseRightClick')}
            commandTitle={rightClickCommand ? commandTitle(rightClickCommand) : undefined}
          />
          {!commands.some((c) => c.id === rightClickCommand && c.available) && (
            <small>{translate('settings.ribbonSettings.commandUnavailable')}</small>
          )}
        </SettingsField>
      </SettingsSection>
      <div
        className="settings-sections"
        data-testid="ribbon-editor-settings"
        {...settingAnchor('ribbon', 'ribbon')}
      >
        <SettingsMcpScope itemId={settingsItemId('ribbon', 'ribbon')}>
          {(['top', 'bottom'] as const).map((position) => {
            const title =
              position === 'top'
                ? translate('settings.ribbonSettings.top')
                : translate('settings.ribbonSettings.bottom');
            const siblings = roots.filter(
              (item) => ribbonPlacement(layout, item.id, items, indexById) === position,
            );
            return (
              <CommandLayoutSection
                key={position}
                title={title}
                {...order.dropZone(position)}
                disabled={order.disabled}
                commandLimitReached={catalog.filter((item) => item.command).length >= 100}
                onAddCommand={() =>
                  setButtonDialog({
                    adding: true,
                    placement: position,
                    before: JSON.stringify(layout),
                    button: {
                      id: `button:${crypto.randomUUID()}`,
                      title: '',
                      icon: 'extensions',
                      commandId: '',
                    },
                  })
                }
                onAddGroup={() => open(undefined, position)}
                onAddSeparator={() =>
                  run({
                    kind: 'addSeparator',
                    id: `separator:${crypto.randomUUID()}`,
                    placement: position,
                  })
                }
              >
                <BarLayoutList
                  items={siblings.map(row)}
                  place={position}
                  sides={sides}
                  groups={groupOptions}
                  order={order}
                  bar="ribbon"
                />
              </CommandLayoutSection>
            );
          })}
        </SettingsMcpScope>
      </div>
      <RibbonSettingsDialogs
        layout={layout}
        commands={commands}
        rightClickCommand={rightClickCommand}
        pending={pending}
        busy={busy}
        colorValid={colorValid}
        setColorValid={setColorValid}
        picker={picker}
        setPicker={setPicker}
        confirmation={confirmation}
        setConfirmation={setConfirmation}
        dialog={dialog}
        setDialog={setDialog}
        itemDialog={itemDialog}
        setItemDialog={setItemDialog}
        separatorDialog={separatorDialog}
        setSeparatorDialog={setSeparatorDialog}
        buttonDialog={buttonDialog}
        setButtonDialog={setButtonDialog}
        changeModeIcon={changeModeIcon}
        apply={apply}
        run={run}
      />
    </div>
  );
}
