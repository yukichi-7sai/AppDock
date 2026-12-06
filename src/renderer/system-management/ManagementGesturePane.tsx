import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import type { UiCommand } from '../../shared/commands';
import { defaultCommandDetailRatio } from '../../shared/command-center-layout';
import type { SectionBoundary } from '../../shared/section-scroll-layout';
import type { Settings } from '../../shared/contracts';
import { commandTriggerKinds, type CommandTriggerKind } from '../../shared/command-triggers';
import type { SettingsPageAuxiliary } from '../../shared/settings-page';
import {
  triggerStacks,
  type GestureFileIssue,
  type TriggerStack,
} from '../../shared/trigger-stacks';
import { Icon } from '../Icon';
import { useHostTranslation } from '../HostTranslation';
import { newCommandStackEntry } from '../settings/CommandStackEditor';
import { TriggerStackDialog, triggerStackTitle, type TriggerStackEdit } from './TriggerStackDialog';
import { emptyGestureStack, gestureAssignmentTargets } from './gesture-assignment-targets';
import { GestureStrokeIcon } from '../settings-ui/GestureStrokeIcon';
import { SettingsTabs } from '../settings-ui/SettingsTabs';
import { TriggerStackCommands } from '../settings-ui/TriggerStackCommands';
import { ContextMenu, type ContextMenuProps } from '../ui/context-menu/ContextMenu';
import { matchesMenuShortcut } from '../ui/context-menu/shortcut';
import { DetailAction, DetailToolbar } from '../ui/page/DetailToolbar';
import { SplitScrollContainer } from '../ui/split-scroll/SplitScrollContainer';
import type { SectionScrollProps } from '../ui/split-scroll/SectionScroll';
import { managementCommandDragType } from './management-command-drag';
import { triggerKindIcons } from './CommandAssignmentDetails';

type Device = CommandTriggerKind;
const tabLabels = {
  shortcuts: 'settings.commandTriggers.keyFilter',
  gestures: 'settings.commandTriggers.mouseFilter',
  'touchpad-gestures': 'gestureAssignments.touchpad',
} as const;
interface TargetView {
  kind: Device;
  inputs: Partial<Record<Device, string>>;
  showEmpty: Record<Exclude<Device, 'shortcuts'>, boolean>;
}
interface TargetMenu extends Pick<ContextMenuProps, 'opener' | 'point'> {
  kind: Device;
  input?: string;
}
let rememberedView: TargetView = {
  kind: 'gestures',
  inputs: {},
  showEmpty: { gestures: false, 'touchpad-gestures': false },
};

export function ManagementGesturePane({
  settings,
  commands,
  applets,
  issues,
  inheritedModes,
  releaseSwipes,
  selected,
  dragged,
  busy,
  onChange,
  bindingsBoundary,
  targetBoundary,
  onBoundaryChange,
  collapse,
  column,
  details,
  bindings,
  detailActions,
}: {
  settings: Settings;
  commands: UiCommand[];
  applets: { id: string; title: string }[];
  issues?: GestureFileIssue[];
  inheritedModes?: SettingsPageAuxiliary['triggerExecutionModes'];
  releaseSwipes?: boolean;
  selected?: UiCommand;
  dragged?: UiCommand;
  busy: boolean;
  onChange(settings: Settings): Promise<unknown>;
  bindingsBoundary: SectionBoundary;
  targetBoundary: SectionBoundary;
  onBoundaryChange: SectionScrollProps['onBoundaryChange'];
  collapse: NonNullable<SectionScrollProps['collapse']>;
  column: NonNullable<SectionScrollProps['column']>;
  details: ReactNode;
  bindings(reveal?: (kind: Device, input: string) => void): ReactNode;
  detailActions?: ReactNode;
}) {
  const { t } = useHostTranslation();
  const [view, setView] = useState(rememberedView);
  const groupId = useId();
  const { kind } = view;
  const [over, setOver] = useState<string>();
  const [editor, setEditor] = useState<TriggerStackEdit>();
  const [menu, setMenu] = useState<TargetMenu>();
  const newButton = useRef<HTMLButtonElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const stored = useMemo(() => triggerStacks(settings, kind), [settings, kind]);
  const fileIssues = useMemo(
    () =>
      new Map(issues?.filter((issue) => issue.kind === kind).map((issue) => [issue.input, issue])),
    [issues, kind],
  );
  const includeEmpty = kind !== 'shortcuts' && view.showEmpty[kind];
  const stacks = useMemo(
    () => gestureAssignmentTargets(stored, kind, fileIssues.keys(), includeEmpty, releaseSwipes),
    [stored, kind, fileIssues, includeEmpty, releaseSwipes],
  );
  const active =
    stacks.find((stack) => stack.input === view.inputs[kind] && !fileIssues.has(stack.input)) ??
    stacks.find((stack) => !fileIssues.has(stack.input));
  const known = useMemo(
    () => new Map(commands.map((command) => [command.id, command])),
    [commands],
  );
  const blocked = busy || !!editor;
  const dropReady = !!dragged && !blocked;
  const menuStack = menu && stacks.find((stack) => stack.input === menu.input);
  const menuAvailable =
    menu &&
    menu.kind === kind &&
    !blocked &&
    !dragged &&
    (menu.input === undefined || (menuStack && !fileIssues.has(menu.input)));
  useEffect(() => {
    if (!dragged) setOver(undefined);
  }, [dragged]);
  useEffect(() => {
    if (menu && !menuAvailable) setMenu(undefined);
  }, [menu, menuAvailable]);

  function remember(next: TargetView) {
    rememberedView = next;
    setView(next);
  }
  function select(device: Device, input: string) {
    remember({ ...view, kind: device, inputs: { ...view.inputs, [device]: input } });
  }
  function focusInput(input?: string) {
    requestAnimationFrame(() => {
      const radio =
        input &&
        pane.current?.querySelector<HTMLInputElement>(
          'input[type="radio"]:enabled[value="' + CSS.escape(input) + '"]',
        );
      (radio || newButton.current)?.focus();
    });
  }
  function reveal(device: Device, input: string) {
    const collapsed = collapse.minimized.has('trigger-targets');
    if (collapsed) collapse.toggle('trigger-targets');
    const boundaryHidesTargets =
      !column.starts.includes('trigger-targets') && targetBoundary.pinned && targetBoundary.ratio === 1;
    if (
      boundaryHidesTargets ||
      (!collapsed && pane.current?.closest<HTMLElement>('[data-section-viewport]')?.inert)
    )
      onBoundaryChange('trigger-targets', { pinned: true, ratio: defaultCommandDetailRatio });
    select(device, input);
    focusInput(input);
  }
  function open(stack: TriggerStack, command?: UiCommand) {
    if (blocked || fileIssues.has(stack.input)) return;
    select(stack.kind, stack.input);
    setEditor({
      initial: stack,
      original: stored.find((item) => item.input === stack.input) ?? null,
      initialStep: 'commands',
      appendEntry: command && newCommandStackEntry(command),
    });
  }
  function chooseInput(command: UiCommand) {
    const input = kind === 'shortcuts' ? '' : kind === 'gestures' ? 'move-up' : 'three.tap';
    setEditor({
      initial: emptyGestureStack(kind, input),
      original: null,
      appendEntry: newCommandStackEntry(command),
    });
  }
  function triggerActions(stack?: TriggerStack) {
    return [
      {
        icon: 'list-plus',
        label: t('management.newTrigger'),
        disabled: blocked || !selected,
        onClick: () => selected && chooseInput(selected),
      },
      {
        icon: 'list-append',
        label: t('management.appendToTarget'),
        disabled: blocked || !selected || !stack,
        onClick: () => stack && open(stack, selected),
      },
      {
        icon: 'edit',
        label: t('management.editStack'),
        disabled: blocked || !stack || !stored.some((item) => item.input === stack.input),
        onClick: () => stack && open(stack),
      },
    ] as const;
  }
  const [createTrigger, appendTrigger, editTrigger] = triggerActions(active);

  function openMenu(opener: HTMLElement, stack?: TriggerStack, point?: TargetMenu['point']) {
    if (dragged || blocked || (stack && fileIssues.has(stack.input))) return;
    if (stack) select(kind, stack.input);
    opener.focus({ preventScroll: true });
    setMenu({ kind, input: stack?.input, opener, point });
  }
  function handleMenuKey(event: KeyboardEvent<HTMLElement>, stack?: TriggerStack) {
    const key = event.nativeEvent;
    if (
      key.isComposing ||
      key.keyCode === 229 ||
      !matchesMenuShortcut('ContextMenu / Shift+F10', key)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    if (key.repeat) return;
    const row = stack && event.currentTarget.parentElement?.getBoundingClientRect();
    openMenu(event.currentTarget, stack, row ? { x: row.left, y: row.bottom } : undefined);
  }
  function accepts(event: DragEvent<HTMLElement>) {
    return dropReady && event.dataTransfer.types.includes(managementCommandDragType);
  }
  function switchDraggedTab(device: Device, event: DragEvent<HTMLButtonElement>) {
    if (device === kind || !accepts(event)) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    // A drag crossing the edge of a neighbouring tab keeps its current destination.
    if (Math.abs(event.clientX - left - width / 2) > width / 4) return;
    setOver(undefined);
    remember({ ...view, kind: device });
  }
  function highlightTarget(event: DragEvent<HTMLElement>, input: string) {
    if (!accepts(event) || fileIssues.has(input)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setOver(input);
  }
  const dropTarget = (input: string, accept: (command: UiCommand) => void) => ({
    'data-drop-target': input,
    'data-drag-over': dropReady && !fileIssues.has(input) && over === input,
    onDragEnter: (event: DragEvent<HTMLElement>) => highlightTarget(event, input),
    onDragOver: (event: DragEvent<HTMLElement>) => highlightTarget(event, input),
    onDragLeave(event: DragEvent<HTMLElement>) {
      if (!(
        event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)
      ))
        setOver((previous) => (previous === input ? undefined : previous));
    },
    onDrop(event: DragEvent<HTMLElement>) {
      if (
        !dragged ||
        !accepts(event) ||
        fileIssues.has(input) ||
        event.dataTransfer.getData(managementCommandDragType) !== dragged.id
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      setOver(undefined);
      accept(dragged);
    },
  });
  const warnings = [...fileIssues.values()].map((issue) => (
    <p className="settings-error" key={issue.file}>
      {triggerStackTitle(issue)} · {issue.file} ·{' '}
      {t(
        issue.reason === 'invalid'
          ? 'gestureAssignments.fileInvalid'
          : 'gestureAssignments.fileUnavailable',
      )}
    </p>
  ));
  const targets = (
    <div
      className="management-gestures command-target-pane"
      data-drop-ready={dropReady || undefined}
      ref={pane}
      data-testid="management-gestures"
    >
      <DetailToolbar aria-label={t('gestureAssignments.actions')}>
        <DetailAction
          {...createTrigger}
          appearance={createTrigger.disabled ? undefined : 'filled'}
          ref={newButton}
          data-new-trigger=""
          {...dropTarget('new-trigger', chooseInput)}
        />
        <DetailAction
          {...appendTrigger}
          appearance={appendTrigger.disabled ? undefined : 'filled'}
          priority={2}
        />
        <DetailAction
          {...editTrigger}
          appearance={editTrigger.disabled ? undefined : 'filled'}
          priority={3}
        />
      </DetailToolbar>
      <SettingsTabs
        id={groupId}
        tabs={commandTriggerKinds}
        value={kind}
        className="command-target-tabs"
        ariaLabel={t('gestureAssignments.devices')}
        change={(device) => remember({ ...view, kind: device })}
        onTabDragOver={switchDraggedTab}
        label={(device) => (
          <>
            <Icon name={triggerKindIcons[device]} size={15} />
            {t(tabLabels[device])}
          </>
        )}
      />
      {kind !== 'shortcuts' && (
        <label className="gesture-assignment-check command-target-empty-filter">
          <input
            type="checkbox"
            checked={includeEmpty}
            onChange={(event) =>
              remember({
                ...view,
                showEmpty: { ...view.showEmpty, [kind]: event.currentTarget.checked },
              })
            }
          />
          {t('gestureAssignments.includeEmpty')}
        </label>
      )}
      {commandTriggerKinds.map((device) => (
        <div
          key={device}
          role="tabpanel"
          id={groupId + '-panel-' + device}
          aria-labelledby={groupId + '-tab-' + device}
          hidden={kind !== device}
          className="command-target-frame"
          data-drop-ready={(device === kind && dropReady) || undefined}
        >
          {device === kind && (
            <div className="command-target-scroll">
              {warnings}
              {stacks.length > 0 && (
                <div role="radiogroup" aria-label={t('management.triggerTargets')}>
                  {stacks.map((stack, index) => {
                    const issue = fileIssues.get(stack.input);
                    const inputId = groupId + '-target-' + index;
                    return (
                      <label
                        key={stack.input}
                        htmlFor={inputId}
                        className="management-gesture-target"
                        onContextMenu={(event) => {
                          event.preventDefault();
                          const radio = event.currentTarget.control;
                          if (radio instanceof HTMLInputElement && !radio.disabled) {
                            openMenu(radio, stack, { x: event.clientX, y: event.clientY });
                          }
                        }}
                        {...dropTarget(stack.input, (command) => open(stack, command))}
                      >
                        <input
                          id={inputId}
                          className="sr-only"
                          type="radio"
                          name={groupId + '-target'}
                          value={stack.input}
                          checked={active?.input === stack.input}
                          disabled={!!issue}
                          onChange={() => select(kind, stack.input)}
                          onKeyDown={(event) => handleMenuKey(event, stack)}
                          aria-haspopup={issue ? undefined : 'menu'}
                          aria-label={triggerStackTitle(stack)}
                          aria-describedby={inputId + '-state'}
                        />
                        <GestureStrokeIcon kind={kind} input={stack.input} />
                        <span
                          data-drop-hint={
                            dropReady && !issue && over === stack.input
                              ? t('management.dropAppend')
                              : undefined
                          }
                        >
                          <strong>{triggerStackTitle(stack)}</strong>
                          <small id={inputId + '-state'}>
                            {issue ? (
                              t(
                                issue.reason === 'invalid'
                                  ? 'gestureAssignments.fileInvalid'
                                  : 'gestureAssignments.fileUnavailable',
                              )
                            ) : stack.entries.length ? (
                              <TriggerStackCommands entries={stack.entries} commands={known} />
                            ) : (
                              t('commandCenter.unassigned')
                            )}
                          </small>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
              <div
                className="command-target-drop-space"
                tabIndex={-1}
                onContextMenu={(event) => {
                  event.preventDefault();
                  openMenu(event.currentTarget, undefined, {
                    x: event.clientX,
                    y: event.clientY,
                  });
                }}
                onKeyDown={handleMenuKey}
                {...dropTarget('new-trigger-space', chooseInput)}
              >
                {dropReady
                  ? t(
                      over === 'new-trigger-space' || over === 'new-trigger'
                        ? 'management.dropCreate'
                        : 'management.dropNewTrigger',
                    )
                  : !stacks.length && t('management.emptyTargets')}
              </div>
            </div>
          )}
        </div>
      ))}
      {menuAvailable && (
        <ContextMenu
          title={menuStack ? triggerStackTitle(menuStack) : t('gestureAssignments.actions')}
          opener={menu.opener}
          point={menu.point}
          close={() => setMenu(undefined)}
          items={(menuStack ? triggerActions(menuStack) : [createTrigger]).map(
            ({ onClick, ...action }) => ({ ...action, run: onClick }),
          )}
        />
      )}
      {editor && (
        <TriggerStackDialog
          {...editor}
          settings={settings}
          releaseSwipes={releaseSwipes}
          inheritedMode={inheritedModes?.[editor.initial.kind]}
          commands={commands}
          applets={applets}
          onChange={onChange}
          unavailableInput={(input) => fileIssues.has(input)}
          resolveReturnFocus={() => {
            const input = editor.initialStep === 'commands' && rememberedView.inputs[kind];
            return (input && pane.current?.querySelector<HTMLElement>(
              'input[type="radio"]:enabled[value="' + CSS.escape(input) + '"]',
            )) || newButton.current;
          }}
          onSaved={(input) => {
            select(editor.initial.kind, input);
            focusInput(input);
          }}
          onClose={() => setEditor(undefined)}
        />
      )}
    </div>
  );
  return (
    <SplitScrollContainer
      ratioBasis="body"
      keepNaturalBodiesVisible
      labels={{
        split: t('management.split'),
        merge: t('management.merge'),
        resize: (section) => t('management.boundary', { section }),
      }}
      boundaries={{ 'command-bindings': bindingsBoundary, 'trigger-targets': targetBoundary }}
      onBoundaryChange={onBoundaryChange}
      collapse={collapse}
      column={column}
      sections={[
        {
          id: 'command-details',
          label: t('commandCenter.details'),
          collapsible: true,
          actions: detailActions,
          children: details,
        },
        {
          id: 'command-bindings',
          label: t('management.commandBindings'),
          children: bindings(!blocked ? reveal : undefined),
        },
        { id: 'trigger-targets', label: t('management.triggerTargets'), children: targets },
      ]}
    />
  );
}
