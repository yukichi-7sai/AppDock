import { hostText } from '../../../../shared/i18n';
import { effectiveGestureExclusions } from '../../../../shared/gesture-exclusions';
import { resolveGestureHtml, gestureHtmlStyle } from '../../../../shared/gesture-html';
import {
  readGestureIndicatorNotice,
  type GestureIndicatorModel,
} from '../../../../shared/gesture-indicator';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHash } from 'node:crypto';
import { JsonLinePeer } from '../../../core/extensions/rpc';
import type { InputPaletteEvents } from '../../../core/workspace/input-palette-platform';
import { createInterface } from 'node:readline';
import { nativeLogLine, nativeRpcMessage } from '../native-messages';
import {
  getGestureSettings,
  nativeGestureRows,
  planGestureCommands,
  type GestureContext,
} from '../../../../shared/gestures';
import {
  readCommandTarget,
  type CommandTarget,
  type ConditionEnvironment,
} from '../../../../shared/command-conditions';
import type { ExecutionPrivilege, GlobalHotKeyStatus, Settings } from '../../../../shared/contracts';
import type { CommandDispatcher } from '../../../core/commands/command-dispatcher';
import {
  touchpadGestureTypes,
  defaultTouchpadGestures,
  type TouchpadGestureId,
  type TouchpadSnapshot,
} from '../../../../shared/touchpad-gestures';
import { getCommandTriggerOptions } from '../../../../shared/command-trigger-options';
import { inputDiagnostic } from './input-diagnostics';
import {
  dialogNavigationShortcuts,
  isDialogNavigationShortcut,
  normalizeShortcutInput,
} from '../../../../shared/commands';
import type { CommandCatalogEntry } from '../../../../shared/command-execution';
import { readTouchpadIndicatorSnapshot } from '../../../../shared/touchpad-indicator';
import { touchpadIndicatorModel } from './touchpad-indicator';
import { GestureIndicatorSessions } from '../../../core-plugins/gestures/gesture-indicator-sessions';
import { practicePhases, type GesturePracticeEvent, type GesturePracticeRegion, type GesturePracticeNotice } from '../../../../shared/gesture-practice';

const configurationKey = (settings: Settings['gestures'], commands: unknown) =>
  createHash('sha256')
    .update(JSON.stringify([settings, commands]))
    .digest('hex');

export interface GestureInvocation {
  session: string;
  window: string;
  process: string;
  source: string;
}
export interface ShortcutInput {
  shortcut: string;
  blockOriginalInput: boolean;
  owner?: string;
  touchpadGeneration?: number;
  localOnly?: boolean;
  keypadFallbackOnly?: boolean;
  conditions?: {
    when: {
      scope: string;
      appletIds: string[];
      processes: string[];
      excludeDesktop: boolean;
      excludedProcesses?: string[];
    };
    blockOriginalInput: boolean;
  }[];
  environment?: ConditionEnvironment;
}
export type NativeShortcutStatus = Omit<GlobalHotKeyStatus, 'commandId'>;
export interface ShortcutPress {
  shortcuts: string[];
  keys?: string[];
  window: string;
  context: string;
  revision: number;
  pressId: number;
  target?: CommandTarget;
}
export interface TouchpadPress extends ShortcutPress {
  gesture: TouchpadGestureId;
}
export interface RawTouchpadConfiguration {
  enabled: boolean;
  gestures: TouchpadGestureId[];
  revision: number;
  windowsGeneration: number;
  moveMm: number;
  preMoveMm: number;
  tapMs: number;
  swipeTiming: 'immediate' | 'release';
}
export class InputCaptureManager {
  private practiceRegion?: GesturePracticeRegion;
  private appliedPractice?: string;
  private practiceFingerprint = '';
  practiceChanged?: (notice: GesturePracticeEvent) => void;
  private practiceApplied(token?: string) {
    if (token === this.appliedPractice) return;
    if (this.appliedPractice) this.practiceChanged?.({ token: this.appliedPractice, available: false });
    this.appliedPractice = token;
    if (token) this.practiceChanged?.({ token, available: true });
  }
  async setPractice(token: string, region?: GesturePracticeRegion) {
    if (!region && this.practiceRegion?.token !== token) return false;
    this.practiceRegion = region;
    await this.refresh();
    return !!region && this.appliedPractice === token && !!this.peer && !this.faultSettings;
  }
  clearPractice() {
    if (!this.practiceRegion) return;
    this.practiceRegion = undefined;
    this.requestRefresh();
  }
  inputPalette?: InputPaletteEvents;
  private paletteControls: Promise<void> = Promise.resolve();
  paletteRequest<T>(method: string, params: unknown): Promise<T> {
    if (method === 'capture' && !this.stopped && (!this.peer || this.peer.closed)) this.connect();
    const peer = this.peer;
    if (!peer || peer.closed || this.stopped)
      return Promise.reject(Error(hostText('services.gestures.disconnected')));
    const request = () => peer.request('palette.' + method, params) as Promise<T>;
    if (method === 'paste' || method === 'history') return request();
    // Native RPC handlers run concurrently. A click must claim its selection before the next capture.
    const result = this.paletteControls.then(request);
    this.paletteControls = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  indicator?: { show(model: GestureIndicatorModel, followCursor?: boolean): void; hide(): void };
  private indicatorSessions = new GestureIndicatorSessions(() => this.indicator);
  private touchpadIndicatorSequence = 0;
  private touchpadIndicatorFingerprint = '';
  private peer?: JsonLinePeer;
  private privilege?: ExecutionPrivilege;
  privilegeChanged?: () => void;
  get executionPrivilege() {
    return this.privilege;
  }
  private setPrivilege(value?: ExecutionPrivilege) {
    if (this.privilege === value) return;
    this.privilege = value;
    this.privilegeChanged?.();
  }
  private child?: ChildProcessWithoutNullStreams;
  private fingerprint = '';
  private gestureFingerprint = '';
  private queue: Promise<unknown> = Promise.resolve();
  private stopped = false;
  private revision = 0;
  private shortcutRevision = 0;
  private inputs: ShortcutInput[] = [];
  private rawTouchpad?: RawTouchpadConfiguration;
  touchpadCallbacks?: {
    changed(): void;
    failed(): void;
    pressed(press: TouchpadPress): void;
    status(status: NonNullable<TouchpadSnapshot['receiver']>): void;
  };
  private statuses: NativeShortcutStatus[] = [];
  private recording?: { token: string; window: string; allowWin: boolean };
  private faultSettings?: string;
  private captureReady = false;
  private recoverOnResume = false;
  private inputErrorCount = 0;
  private mouseEnabled = false;
  private refreshScheduled = false;
  private refreshRequested = false;
  private active = new Map<string, AbortController>();
  private recordSequence = 0;
  private endedRecordings = new Set<string>();
  private sessionPaused = false;
  paused = false;
  private keyboardPaused = false;
  private touchpadPaused = false;
  private foregroundWindow?: string;
  constructor(
    private executable: string,
    private readState: (foregroundWindow?: string) => {
      settings: Settings;
      context: GestureContext;
      commands: (CommandCatalogEntry & { title: string })[];
      recording: boolean;
      quitting?: boolean;
      dialogWindow?: string;
      dialogHasConfirm?: boolean;
    },
    private dispatcher: CommandDispatcher,
    private execute: (id: string, invocation: GestureInvocation) => Promise<unknown>,
    private cancelCommand: (session: string) => void,
    private report: (message: string, level?: 'info' | 'error') => void,
    private shortcuts: {
      pressed(event: ShortcutPress): void;
      applied(statuses: NativeShortcutStatus[]): void;
      failed(error: Error): void;
      ownership(keys: string[]): Promise<void>;
      recorded(event: { token: string; key: string; sequence: number }): void;
      recordingEnded?(): void;
    },
    private diagnostic: (message: string) => void = () => {},
    private elevatedSpawn?: () => ChildProcessWithoutNullStreams,
    private readonly backgroundInputEnabled = true,
  ) {}
  private state() {
    return this.readState(this.foregroundWindow);
  }
  get recordingActive() {
    return !!this.recording;
  }
  async start() {
    this.mouseEnabled = true;
    try {
      await this.refresh();
    } catch (error) {
      this.mouseEnabled = false;
      throw error;
    }
  }
  requestRefresh() {
    if (this.stopped || (!this.mouseEnabled && !this.peer && !this.inputs.length && !this.rawTouchpad)) return;
    this.refreshRequested = true;
    if (this.refreshScheduled) return;
    this.refreshScheduled = true;
    queueMicrotask(() => {
      this.refreshRequested = false;
      void this.refresh()
        .catch(() => {})
        .finally(() => {
          this.refreshScheduled = false;
          if (this.refreshRequested) this.requestRefresh();
        });
    });
  }
  togglePause() {
    this.paused = !this.paused;
    void this.refresh().catch(() => {});
  }
  async setInputPaused(mouse: boolean, keyboard: boolean, touchpad: boolean) {
    if (
      this.paused === mouse &&
      this.keyboardPaused === keyboard &&
      this.touchpadPaused === touchpad
    )
      return;
    if (this.keyboardPaused !== keyboard || this.touchpadPaused !== touchpad)
      this.shortcutRevision++;
    this.paused = mouse;
    this.keyboardPaused = keyboard;
    this.touchpadPaused = touchpad;
    if (mouse) this.indicatorSessions.hide('mouse');
    if (touchpad) this.indicatorSessions.hide('touchpad/');
    await this.refresh(true);
  }
  setSessionPaused(paused: boolean) {
    if (this.stopped || paused === this.sessionPaused) return;
    this.sessionPaused = paused;
    if (paused) this.indicatorSessions.hide('touchpad/');
    this.requestRefresh();
  }
  refresh(force = false): Promise<NativeShortcutStatus[]> {
    const work = this.queue.then(() => this.sync(force));
    this.queue = work.catch(() => {});
    return work;
  }
  async syncShortcuts(inputs: ShortcutInput[], force = false) {
    if (JSON.stringify(inputs) !== JSON.stringify(this.inputs) || force) {
      this.inputs = structuredClone(inputs);
      this.shortcutRevision++;
    }
    return this.refresh(force);
  }
  async syncRawTouchpad(configuration: RawTouchpadConfiguration | undefined) {
    if (JSON.stringify(configuration) !== JSON.stringify(this.rawTouchpad))
      this.indicatorSessions.hide('touchpad/');
    this.rawTouchpad = configuration;
    return this.refresh();
  }
  async touchpadRequest<T = unknown>(method: string, params: unknown): Promise<T> {
    if (this.stopped) throw Error(hostText('services.gestures.closing'));
    if (!this.peer || this.peer.closed) this.connect();
    return this.peer!.request(method, params) as Promise<T>;
  }
  async record(request: { token: string; active: boolean; allowWin: boolean }, window: string) {
    if (request.active && !this.endedRecordings.has(request.token))
      this.recording = { token: request.token, window, allowWin: request.allowWin };
    else if (!request.active) {
      this.endedRecordings.add(request.token);
      if (this.endedRecordings.size > 256)
        this.endedRecordings.delete(this.endedRecordings.values().next().value!);
      if (this.recording?.token === request.token) this.recording = undefined;
    }
    await this.refresh();
  }
  async endRecording() {
    this.recording = undefined;
    await this.refresh();
  }
  async activate(pressId: number, window: string) {
    if (!this.peer || this.peer.closed || this.stopped) return false;
    return !!(await this.peer.request('capture.activate', { pressId, window }));
  }
  async activateGesture(
    invocation: Pick<GestureInvocation, 'session' | 'window'>,
    window: string,
    show: () => void,
  ) {
    const peer = this.peer;
    const active = this.active.get(invocation.session);
    if (
      invocation.window === window ||
      this.stopped ||
      this.paused ||
      !peer ||
      peer.closed ||
      !active ||
      active.signal.aborted
    ) {
      show();
      return false;
    }
    const request = {
      session: invocation.session,
      source: invocation.window,
      window,
    };
    let prepared: unknown;
    try {
      prepared = await peer.request('gestures.prepareActivation', request);
    } finally {
      show();
    }
    return !!prepared && !!(await peer.request('gestures.activate', request));
  }
  private updateTouchpadIndicator(value: unknown) {
    const snapshot = readTouchpadIndicatorSnapshot(value);
    if (
      !snapshot ||
      this.stopped ||
      snapshot.revision !== this.rawTouchpad?.revision ||
      snapshot.sequence <= this.touchpadIndicatorSequence
    )
      return;
    this.touchpadIndicatorSequence = snapshot.sequence;
    const state = this.state();
    if (!this.rawTouchpad.enabled || this.touchpadPaused || this.sessionPaused || state.quitting) {
      this.indicatorSessions.hide('touchpad/');
      return;
    }
    const settings = state.settings.touchpadGestures ?? defaultTouchpadGestures();
    const entries: [string, { model: GestureIndicatorModel; followCursor: boolean }][] = [];
    for (const item of snapshot.items.sort((a, b) => a.session - b.session)) {
      if (
        !(item.phase === 'neutral'
          ? this.rawTouchpad.gestures.some(
              (id) =>
                id.startsWith(item.gesture.split('.')[0] + '.') &&
                !id.endsWith('.tap') &&
                !id.endsWith('.click'),
            )
          : this.rawTouchpad.gestures.includes(item.gesture)) ||
        (this.foregroundWindow !== undefined && this.foregroundWindow !== item.window)
      )
        continue;
      const model = touchpadIndicatorModel(
        item,
        settings,
        state.context,
        state.commands,
        getCommandTriggerOptions(state.settings),
      );
      if (model)
        entries.push([
          'touchpad/' + item.session,
          { model, followCursor: settings.indicatorPosition === 'cursor-follow' },
        ]);
    }
    this.indicatorSessions.replace('touchpad/', entries);
  }
  private async event(method: string, raw: unknown) {
    const p =
      raw && typeof raw === 'object' && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : {};
    if (method === 'palette.key') {
      if (typeof p.session === 'string' && typeof p.key === 'string')
        this.inputPalette?.key(p.session, p.key);
      return;
    }
    if (method === 'gestures.indicator') {
      const notice = readGestureIndicatorNotice(p);
      if (!notice || notice.revision !== this.revision || this.stopped) return;
      if (!notice.visible || !this.mouseEnabled || this.paused) {
        this.indicatorSessions.hide('mouse');
        return;
      }
      const settings = this.state().settings?.gestures;
      this.indicatorSessions.show(
        'mouse',
        {
          ...notice,
          html: resolveGestureHtml(settings?.indicatorHtml, notice.style),
          theme: settings?.indicatorTheme,
        },
        settings?.indicatorPosition === 'cursor-follow',
      );
      return;
    }
    if (method === 'gestures.practice') {
      if (p.token === this.practiceRegion?.token && typeof p.token === 'string' &&
          practicePhases.includes(p.phase as GesturePracticeNotice['phase']) && typeof p.gesture === 'string' &&
          [p.fingers, p.distance, p.threshold, p.count].every((n) => typeof n === 'number' && Number.isFinite(n)))
        this.practiceChanged?.(p as unknown as GesturePracticeNotice);
      return;
    }
    if (method === 'touchpad.changed') {
      this.touchpadCallbacks?.changed();
      return;
    }
    if (method === 'touchpad.indicator') {
      this.updateTouchpadIndicator(p);
      return;
    }
    if (method === 'touchpad.status') {
      if (
        typeof p.registered === 'boolean' &&
        typeof p.devices === 'number' &&
        Number.isInteger(p.devices) &&
        p.devices >= 0
      )
        this.touchpadCallbacks?.status({ registered: p.registered, devices: p.devices });
      return;
    }
    if (method === 'touchpad.pressed') {
      // Terminal state also travels with execution, so an older display cannot reappear afterward.
      this.updateTouchpadIndicator(p.indicator);
      const press =
        p.press && typeof p.press === 'object' && !Array.isArray(p.press)
          ? (p.press as Record<string, unknown>)
          : undefined;
      if (
        this.stopped ||
        this.touchpadPaused ||
        this.sessionPaused ||
        this.state().quitting ||
        !this.rawTouchpad?.enabled ||
        !press ||
        press.revision !== this.rawTouchpad.revision ||
        typeof p.gesture !== 'string' ||
        !touchpadGestureTypes.some(([id]) => id === p.gesture) ||
        !this.rawTouchpad.gestures.includes(p.gesture as (typeof this.rawTouchpad.gestures)[number]) ||
        typeof press.pressId !== 'number' ||
        !Number.isSafeInteger(press.pressId) ||
        typeof press.window !== 'string' ||
        typeof press.context !== 'string'
      )
        return;
      const target = readCommandTarget(press.target);
      if (target?.window !== press.window) return;
      this.touchpadCallbacks?.pressed({
        ...(press as unknown as TouchpadPress),
        gesture: p.gesture as TouchpadGestureId,
        target,
      });
      return;
    }
    if (method === 'capture.foreground') {
      if (typeof p.window !== 'string' || !/^\d{1,20}$/.test(p.window) || this.stopped) return;
      this.foregroundWindow = p.window;
      this.indicatorSessions.hide('touchpad/');
      await this.refresh();
      return;
    }
    if (method === 'gestures.prepare') {
      if (!this.mouseEnabled) return false;
      if (typeof p.window !== 'string' || typeof p.hostWindow !== 'boolean') return false;
      // Wait only for the focus event caused by this press, then synchronize its actual conditions.
      const deadline = Date.now() + 500;
      do {
        if (this.stopped || this.paused) return false;
        const context = this.state().context;
        if (p.hostWindow ? context.window === p.window : !context.window) {
          await this.refresh();
          return !this.stopped && !this.paused;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      } while (Date.now() < deadline);
      return false;
    }
    if (method === 'shortcuts.pressed') {
      if (
        this.stopped ||
        p.revision !== this.shortcutRevision ||
        !Array.isArray(p.shortcuts) ||
        !p.shortcuts.length ||
        !p.shortcuts.every((key): key is string => typeof key === 'string') ||
        typeof p.window !== 'string' ||
        typeof p.context !== 'string'
      )
        return;
      const state = this.state();
      let choices: string[] | undefined;
      try {
        choices = p.keys == null ? undefined : normalizeShortcutInput(p.keys);
      } catch {
        return;
      }
      const keys = p.shortcuts.filter(
        (key) =>
          !this.keyboardPaused &&
          this.statuses.some((s) => s.registered && s.shortcut === key) &&
          !(state.recording || this.recording) &&
          !(
            state.dialogWindow === p.window &&
            isDialogNavigationShortcut(key, state.dialogHasConfirm)
          ),
      );
      const conditional = this.inputs.some(
        (input) => keys.includes(input.shortcut) && (input.owner || input.conditions?.length),
      );
      const target = p.target == null ? undefined : readCommandTarget(p.target);
      if ((conditional && !target) || (p.target != null && (!target || target.window !== p.window)))
        return;
      if (keys.length)
        this.shortcuts.pressed({
          ...(p as unknown as ShortcutPress),
          shortcuts: keys,
          keys: choices,
          target,
        });
      return;
    }
    if (method === 'shortcuts.applied') {
      if (p.revision === this.shortcutRevision && Array.isArray(p.statuses)) {
        const statuses = p.statuses as NativeShortcutStatus[];
        if (statuses.some((status) => status.error)) {
          this.statuses = statuses;
          this.faultSettings = JSON.stringify(this.state().settings);
          await this.shortcuts.ownership([]);
          this.shortcuts.applied(this.statuses);
          return;
        }
        this.fingerprint = '';
        await this.refresh(true);
      }
      return;
    }
    if (method === 'shortcuts.recorded') {
      if (
        typeof p.token === 'string' &&
        this.recording?.token === p.token &&
        typeof p.key === 'string'
      )
        this.shortcuts.recorded({ token: p.token, key: p.key, sequence: ++this.recordSequence });
      return;
    }
    if (method === 'shortcuts.recordEnded') {
      if (this.recording?.token === p.token) {
        this.recording = undefined;
        this.requestRefresh();
        this.shortcuts.recordingEnded?.();
      }
      return;
    }
    if (method === 'input.error') {
      this.inputErrorCount++;
      this.report(
        typeof p.message === 'string' ? p.message : hostText('services.gestures.inputFailed'),
      );
      return;
    }
    if (method === 'input.diagnostic') {
      inputDiagnostic(this.diagnostic, p);
      return;
    }
    if (method === 'gestures.cancel') {
      if (typeof p.session === 'string') {
        this.active.get(p.session)?.abort();
        this.cancelCommand(p.session);
      }
      return;
    }
    if (method !== 'gestures.invoke') throw Error('Unknown input event.');
    if (p.revision !== this.revision || this.stopped || this.paused) return;
    const current = this.state();
    const gestureSettings = getGestureSettings(current.settings);
    if (
      !this.mouseEnabled ||
      p.settingsKey !== configurationKey(gestureSettings, current.commands) ||
      JSON.stringify(current.context) !== p.context ||
      typeof p.gesture !== 'string' ||
      typeof p.process !== 'string' ||
      !p.process.length ||
      p.process.length > 120 ||
      typeof p.session !== 'string' ||
      !p.session.length ||
      p.session.length > 180 ||
      this.active.has(p.session) ||
      !Array.isArray(p.rowIds) ||
      !p.rowIds.length ||
      p.rowIds.some((id: unknown) => typeof id !== 'string' || id.length > 180) ||
      new Set(p.rowIds).size !== p.rowIds.length
    )
      return;
    const target = readCommandTarget(p.target);
    if (!target || target.window !== p.window || target.processName !== p.process) return;
    const plan = planGestureCommands(
      gestureSettings,
      p.gesture,
      current.context,
      target,
      current.commands,
    );
    if (JSON.stringify(plan.rowIds) !== JSON.stringify(p.rowIds)) return;
    const session = p.session;
    const windowId = target.window;
    const processName = p.process;
    const controller = new AbortController();
    this.active.set(session, controller);
    const peer = this.peer!;
    try {
      await this.dispatcher.dispatch('gesture:' + p.gesture, plan, {
        valid: async () => {
          const latest = this.state();
          return (
            !controller.signal.aborted &&
            !this.stopped &&
            !this.paused &&
            p.revision === this.revision &&
            configurationKey(getGestureSettings(latest.settings), latest.commands) ===
              p.settingsKey &&
            JSON.stringify(latest.context) === p.context &&
            !!(await peer.request('gestures.valid', { session, window: windowId }))
          );
        },
        execute: async (id) => {
          try {
            return await this.execute(id, {
              session,
              window: windowId,
              process: processName,
              source: 'gesture',
            });
          } catch (error) {
            if (!controller.signal.aborted) throw error;
          }
        },
      });
    } finally {
      this.active.delete(session);
    }
  }
  private connect() {
    this.captureReady = false;
    this.foregroundWindow = undefined;
    this.touchpadIndicatorSequence = 0;
    const child =
      this.elevatedSpawn?.() ??
      spawn(this.executable, [], {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    const peer = new JsonLinePeer(
      child.stdout,
      child.stdin,
      (method, p) => this.event(method, p),
      undefined,
      nativeRpcMessage,
    );
    this.child = child;
    this.peer = peer;
    this.setPrivilege(undefined);
    child.stderr.setEncoding('utf8');
    const diagnostics = createInterface({ input: child.stderr });
    diagnostics.on('line', (line) => this.report(nativeLogLine(line).slice(0, 2000).trim()));
    peer.once('closed', () => diagnostics.close());
    child.on('error', (error) => {
      this.report(error.message);
      peer.close();
    });
    child.on('exit', () => peer.close());
    peer.on('closed', () => {
      try {
        if (child.exitCode === null && !child.killed) child.kill();
      } catch {
        /* Process already exited. */
      }
      if (this.peer !== peer) return;
      this.peer = undefined;
      this.setPrivilege(undefined);
      if (this.child === child) this.child = undefined;
      this.practiceApplied();
      this.practiceFingerprint = '';
      this.inputPalette?.disconnected();
      this.indicatorSessions.clear();
      if (this.stopped) return;
      for (const [session, controller] of this.active) {
        inputDiagnostic(this.diagnostic, {
          component: 'capture-bridge',
          stage: 'cancelled',
          session,
          reason: 'capture-disconnected',
        });
        controller.abort();
        this.cancelCommand(session);
      }
      if (this.recording) {
        this.recording = undefined;
        this.shortcuts.recordingEnded?.();
      }
      this.faultSettings = JSON.stringify(this.state().settings);
      this.statuses = this.statuses.map((s) => ({
        ...s,
        registered: false,
        error: hostText('services.gestures.disconnected'),
      }));
      this.shortcuts.failed(new Error(hostText('services.gestures.stopped')));
      this.touchpadCallbacks?.failed();
      void this.shortcuts.ownership([]).catch(() => {});
    });
    // The capture worker can run behind a proxy. Read the worker's own token once per connection.
    void peer.request('capture.executionPrivilege', {}).then((value) => {
      if (this.peer === peer && !peer.closed && (value === 'normal' || value === 'administrator'))
        this.setPrivilege(value);
    }).catch(() => {}); // Privilege remains unknown if the worker cannot report it.
    return peer;
  }
  private async sync(force: boolean, recovering = false): Promise<NativeShortcutStatus[]> {
    if (this.stopped) return [];
    const state = this.state();
    if (this.recoverOnResume) {
      if (state.quitting || (this.sessionPaused && !force)) return this.statuses;
      this.recoverOnResume = false;
      recovering = true;
      force = true;
    }
    if (this.faultSettings && !force && this.faultSettings === JSON.stringify(state.settings))
      return this.statuses;
    const settings = getGestureSettings(state.settings);
    const context = JSON.stringify(state.context);
    const touchpadIndicatorFingerprint = JSON.stringify([
      this.rawTouchpad,
      state.settings.touchpadGestures,
      context,
      state.commands,
      state.settings.commandTriggerOptions,
      state.settings.host.language,
    ]);
    if (touchpadIndicatorFingerprint !== this.touchpadIndicatorFingerprint) {
      if (this.touchpadIndicatorFingerprint) this.indicatorSessions.hide('touchpad/');
      this.touchpadIndicatorFingerprint = touchpadIndicatorFingerprint;
    }
    const gesture = {
      ...settings,
      excludedProcesses: effectiveGestureExclusions(settings),
      indicatorStyle: gestureHtmlStyle(settings.indicatorHtml, settings.indicatorStyle),
      indicatorNoActionText: hostText('services.gestures.indicatorNoAction'),
      indicatorMoreText: hostText('services.gestures.indicatorMore', { count: '{count}' }),
      rows: this.mouseEnabled
        ? nativeGestureRows(settings, state.context, state.commands, settings.activateOnStart)
        : [],
      context,
      settingsKey: configurationKey(settings, state.commands),
      hostProcessId: process.pid,
      enabled: this.backgroundInputEnabled && this.mouseEnabled && !this.paused && !state.quitting,
    };
    const inputs =
      this.backgroundInputEnabled && !state.quitting && !state.recording && !this.keyboardPaused
        ? this.inputs
        : [];
    const config = {
      gestures: gesture,
      shortcuts: inputs,
      shortcutRevision: this.shortcutRevision,
      hostProcessId: process.pid,
      context,
      recording: this.recording ?? null,
      dialogWindow: state.dialogWindow ?? '',
      dialogHasConfirm: !!state.dialogHasConfirm,
      dialogShortcuts: dialogNavigationShortcuts,
      assistancePaused: this.sessionPaused,
      touchpad:
        this.backgroundInputEnabled && this.rawTouchpad
          ? {
              ...this.rawTouchpad,
              indicatorEnabled:
                (state.settings.touchpadGestures ?? defaultTouchpadGestures()).indicatorPosition !==
                'none',
              enabled:
                this.rawTouchpad.enabled &&
                !state.quitting &&
                !this.touchpadPaused &&
                !this.sessionPaused,
            }
          : null,
    };
    const region = this.practiceRegion;
    const practice = region && !state.dialogWindow && !this.sessionPaused && !this.recording && !state.recording &&
      (region.kind === 'mouse' ? gesture.enabled : config.touchpad?.enabled) ? region : null;
    const fingerprint = JSON.stringify([config, state.settings.host.language]);
    const practiceFingerprint = JSON.stringify(practice);
    if (!force && fingerprint === this.fingerprint && !this.faultSettings) {
      if (this.practiceFingerprint === practiceFingerprint) return this.statuses;
      if (this.peer && !this.peer.closed) {
        const applied = await this.peer.request('capture.practice', { practice });
        this.practiceApplied(applied ? practice?.token : undefined);
        this.practiceFingerprint = practiceFingerprint;
        return this.statuses;
      }
    }
    if (
      !recovering &&
      !this.peer &&
      !inputs.length &&
      !this.recording &&
      !practice &&
      !config.touchpad?.enabled &&
      (!gesture.enabled || !gesture.rows.length)
    ) {
      this.fingerprint = fingerprint;
      this.practiceFingerprint = practiceFingerprint;
      return [];
    }
    let attemptedPeer: JsonLinePeer | undefined;
    let syncingCapture = false;
    const errorsBeforeSync = this.inputErrorCount;
    try {
      if (recovering) this.report(hostText('services.gestures.recoveryStarted'), 'info');
      if (!this.peer || this.peer.closed) {
        this.connect();
      }
      const peer = this.peer!;
      attemptedPeer = peer;
      this.faultSettings = undefined;
      const gestureFingerprint = JSON.stringify(gesture);
      if (this.gestureFingerprint !== gestureFingerprint) {
        const previousGesture = this.gestureFingerprint
          ? JSON.parse(this.gestureFingerprint)
          : undefined;
        const reason = !gesture.enabled
          ? 'gestures-disabled'
          : previousGesture?.settingsKey !== gesture.settingsKey
            ? 'settings-or-commands-changed'
            : 'context-changed';
        this.gestureFingerprint = gestureFingerprint;
        this.indicatorSessions.hide('mouse');
        this.revision++;
        for (const [session, controller] of this.active) {
          inputDiagnostic(this.diagnostic, {
            component: 'capture-bridge',
            stage: 'cancelled',
            session,
            reason,
            revision: this.revision,
          });
          controller.abort();
          this.cancelCommand(session);
        }
      }
      const payload = { ...config, practice, gestures: { ...gesture, revision: this.revision } };
      let statuses: NativeShortcutStatus[];
      {
        syncingCapture = true;
        statuses = await peer.request('capture.sync', { ...payload, shortcutsActive: false });
        syncingCapture = false;
        await this.shortcuts.ownership(
          statuses.filter((s) => s.registered).flatMap((s) => s.inputKeys ?? [s.shortcut]),
        );
        this.statuses = statuses;
        this.shortcuts.applied(statuses);
        if (inputs.length) {
          syncingCapture = true;
          statuses = await peer.request('capture.sync', { ...payload, shortcutsActive: true });
          syncingCapture = false;
        }
      }
      this.statuses = statuses;
      this.fingerprint = fingerprint;
      const practiceReady = practice && await peer.request('capture.practice', { practice });
      this.practiceFingerprint = practiceFingerprint;
      this.practiceApplied(practiceReady ? practice?.token : undefined);
      this.shortcuts.applied(statuses);
      this.captureReady = true;
      if (recovering) {
        this.touchpadCallbacks?.changed();
        if (
          !this.stopped && this.peer === peer && !peer.closed && !this.faultSettings &&
          this.inputErrorCount === errorsBeforeSync &&
          statuses.length === inputs.length && statuses.every((status) => status.registered)
        )
          this.report(hostText('services.gestures.recoverySucceeded'), 'info');
      }
      return statuses;
    } catch (error) {
      this.faultSettings = JSON.stringify(state.settings);
      this.practiceApplied();
      this.practiceFingerprint = '';
      const alreadyDisconnected = !!attemptedPeer && this.peer !== attemptedPeer;
      if (!alreadyDisconnected) {
        const failedPeer = this.peer;
        const recover = !recovering && this.captureReady && syncingCapture &&
          (error as NodeJS.ErrnoException)?.code === 'RPC_TIMEOUT' && !this.stopped && !state.quitting;
        const child = this.child;
        const exited = recover && child && child.exitCode === null && child.signalCode === null
          ? new Promise<boolean>((resolve) => {
              child.once('exit', () => resolve(true));
              child.once('error', () => resolve(false));
            })
          : undefined;
        this.peer = undefined;
        this.setPrivilege(undefined);
        this.child = undefined;
        this.statuses = inputs.map((row) => ({
          shortcut: row.shortcut,
          registered: false,
          error: hostText('services.gestures.applyFailed'),
        }));
        if (failedPeer) {
          this.inputPalette?.disconnected();
          this.indicatorSessions.clear();
          for (const [session, controller] of this.active) {
            inputDiagnostic(this.diagnostic, {
              component: 'capture-bridge',
              stage: 'cancelled',
              session,
              reason: 'capture-disconnected',
            });
            controller.abort();
            this.cancelCommand(session);
          }
          if (this.recording) {
            this.recording = undefined;
            this.shortcuts.recordingEnded?.();
          }
          failedPeer.close();
        }
        if (recover && (!exited || (child?.killed && await exited))) {
          // Stay on the sync queue. Only reapply configuration, never replay input.
          this.touchpadCallbacks?.failed();
          await this.shortcuts.ownership([]);
          if (this.stopped || this.state().quitting) return [];
          if (this.sessionPaused) {
            this.recoverOnResume = true;
            return this.statuses;
          }
          return this.sync(true, true);
        }
        this.shortcuts.failed(error instanceof Error ? error : new Error(String(error)));
        this.touchpadCallbacks?.failed();
      }
      await this.shortcuts.ownership([]);
      throw error;
    }
  }
  async close() {
    this.indicatorSessions.clear();
    this.stopped = true;
    for (const [session, controller] of this.active) {
      inputDiagnostic(this.diagnostic, {
        component: 'capture-bridge',
        stage: 'cancelled',
        session,
        reason: 'host-stopped',
      });
      controller.abort();
      this.cancelCommand(session);
    }
    this.peer?.close();
    this.child?.kill();
    await this.shortcuts.ownership([]);
  }
}
export { InputCaptureManager as GestureManager };
