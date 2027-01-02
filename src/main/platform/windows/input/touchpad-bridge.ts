import { hostText } from '../../../../shared/i18n';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { Settings } from '../../../../shared/contracts';
import {
  defaultTouchpadGestures,
  touchpadGestureTypes,
  touchpadInputTypes,
  firstTouchpadInput,
  type TouchpadInputId,
  touchpadInputId,
  touchpadTitle,
  touchpadWindowsId,
  touchpadWindowsEnabled,
  type TouchpadGestureId,
  type TouchpadGestureStatus,
  type TouchpadSnapshot,
} from '../../../../shared/touchpad-gestures';
import type { InputCaptureManager, TouchpadPress } from './gestures';
import { atomicWrite } from '../../../core/settings/settings';
import type { WarningEpisode, WarningReporter } from '../../../core/notifications/warning-reporter';

interface WindowsGesture {
  gesture: TouchpadInputId;
  key: string | null;
  action: number;
  mode: number;
  supported: boolean;
  keyValue: number;
}
export interface TouchpadWindowsSnapshot {
  generation: number;
  revision: string;
  gestures: WindowsGesture[];
  values: Record<string, { exists: boolean; value: number }>;
  effective: Record<string, number>;
}
interface Action {
  action: number;
  keyValue: number;
}
interface WindowsPlan {
  revision: string;
  changes: {
    name: string;
    before: { exists: boolean; value: number };
    after: { exists: boolean; value: number };
  }[];
  before: WindowsGesture[];
  targets: Partial<Record<TouchpadInputId, Action>>;
  restoreModes: Record<string, number>;
}
type Originals = Partial<Record<TouchpadInputId, WindowsGesture>>;
interface History {
  schemaVersion: 1;
  originals: Originals;
  groups: Record<string, WindowsGesture[]>;
  pending?: { id: string; plan: WindowsPlan; originals: Originals; groups: History['groups'] };
}
const text = (error: unknown) => (error instanceof Error ? error.message : String(error));
const groupOf = (id: string) => (id.endsWith('.tap') ? id : id.split('.')[0] + '.slide');
const modeOf = (id: string) =>
  (id.startsWith('three.') ? 'Three' : 'Four') +
  'Finger' +
  (id.endsWith('.tap') ? 'Tap' : 'Slide') +
  'Enabled';
const sameAction = (a: WindowsGesture | undefined, b: Action) =>
  !!a?.supported && a.action === b.action && a.keyValue === b.keyValue;

/** Owns Windows changes; recognition and command selection remain separate. */
export class TouchpadBridgeManager {
  private history: History = { schemaVersion: 1, originals: {}, groups: {} };
  private historyBytes?: Buffer;
  private historyError = '';
  private statuses: TouchpadGestureStatus[] = [];
  private receiver?: TouchpadSnapshot['receiver'];
  private active = new Set<TouchpadGestureId>();
  private episodes = new Map<TouchpadGestureId, WarningEpisode>();
  private queue: Promise<unknown> = Promise.resolve();
  private inspection?: Promise<void>;
  private pendingChanges = 0;
  private busy = false;
  private stopped = false;
  private settingsVisible = false;
  private epoch = 0;
  private requestedSettings = '';
  private published = '';
  private lastPress = 0;
  private leaseRequested = false;
  constructor(
    private options: {
      stateFile: string;
      settings(): Settings;
      input: InputCaptureManager;
      windowsInputEnabled?: boolean;
      changed(): void;
      suspended?(): boolean;
      warnings: WarningReporter;
      open(gesture: TouchpadGestureId): void | Promise<void>;
      report(error: Error): void;
      dispatch(
        gesture: TouchpadGestureId,
        press: TouchpadPress,
        valid: () => Promise<boolean>,
      ): Promise<unknown>;
    },
  ) {
    try {
      if (fs.existsSync(options.stateFile)) {
        this.historyBytes = fs.readFileSync(options.stateFile);
        const history = JSON.parse(this.historyBytes.toString('utf8')) as History;
        const validRows = (rows: Originals) =>
          rows &&
          typeof rows === 'object' &&
          !Array.isArray(rows) &&
          Object.entries(rows).every(
            ([id, row]) =>
              row?.gesture === touchpadInputId(id) &&
              touchpadWindowsId(row.gesture) === row.gesture &&
              row.supported &&
              [row.action, row.mode, row.keyValue].every(
                (value) => Number.isInteger(value) && value >= 0 && value <= 0xffffffff,
              ),
          );
        if (
          history.schemaVersion !== 1 ||
          !validRows(history.originals) ||
          !history.groups ||
          typeof history.groups !== 'object' ||
          Array.isArray(history.groups) ||
          Object.values(history.groups).some(
            (rows) =>
              !Array.isArray(rows) ||
              !validRows(Object.fromEntries(rows.map((row) => [row.gesture, row]))),
          ) ||
          (history.pending &&
            (!history.pending.plan?.before ||
              !Array.isArray(history.pending.plan.changes) ||
              !validRows(history.pending.originals) ||
              !history.pending.groups))
        )
          throw Error('history');
        this.history = history;
      }
    } catch {
      this.historyError = hostText('settings.touchpadRaw.historyUnreadable');
    }
    this.resting();
  }
  private value() {
    return this.options.settings().touchpadGestures ?? defaultTouchpadGestures();
  }
  snapshot(): TouchpadSnapshot {
    return structuredClone({
      statuses: this.statuses,
      busy: this.busy,
      receiver: this.receiver,
      operationId: this.history.pending?.id,
    });
  }
  private save(next: History) {
    atomicWrite(this.options.stateFile, JSON.stringify(next, null, 2) + '\n', {
      previous: this.historyBytes,
    });
    this.historyBytes = fs.readFileSync(this.options.stateFile);
    this.history = next;
  }
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work);
    this.queue = next.catch(() => {});
    return next;
  }
  private resting() {
    const value = this.value();
    this.statuses = touchpadInputTypes.map(([gesture]) => ({
      gesture,
      state:
        this.options.windowsInputEnabled === false || !value.inputs[gesture]
          ? 'off'
          : 'checking',
    }));
  }
  private publish() {
    const state = JSON.stringify(this.snapshot());
    if (state === this.published) return;
    for (const status of this.statuses) {
      if (['conflict', 'error', 'unavailable'].includes(status.state)) {
        let episode = this.episodes.get(status.gesture);
        if (!episode) {
          episode = this.options.warnings.episode();
          this.episodes.set(status.gesture, episode);
        }
        episode.update(
          {
            eventId: 'touchpad/' + status.gesture,
            source: 'touchpad',
            title: hostText('settings.touchpad-bridge.checkConnection', {
              title: touchpadTitle(status.gesture),
            }),
            code: 'TOUCHPAD_' + status.state.toUpperCase(),
            message: status.message ?? hostText('settings.touchpad-bridge.stopped'),
          },
          [
            {
              key: 'settings',
              label: hostText('settings.touchpad-bridge.openSettings'),
              primary: true,
              run: async () => {
                await this.options.open(status.gesture);
              },
            },
          ],
        );
      } else if (
        status.state === 'connected' ||
        ((!this.history.originals[touchpadWindowsId(status.gesture)] || status.state === 'off') &&
          !this.history.pending &&
          !this.historyError)
      ) {
        this.episodes.get(status.gesture)?.resolve();
        this.episodes.delete(status.gesture);
      }
    }
    this.published = state;
    this.options.changed();
  }
  async start() {
    await this.reconcile();
  }
  setSettingsVisible(visible: boolean) {
    if (visible === this.settingsVisible || this.stopped) return;
    this.settingsVisible = visible;
    if (visible) void this.reconcile();
  }
  settingsChanged() {
    const next = JSON.stringify(this.value());
    if (next === this.requestedSettings) return;
    this.requestedSettings = next;
    this.invalidate();
    void this.reconcile();
  }
  invalidate() {
    this.epoch++;
    this.active.clear();
    if (this.options.windowsInputEnabled !== false)
      void this.options.input.syncRawTouchpad(undefined).catch(() => {});
  }
  windowsChanged() {
    this.invalidate();
    void this.reconcile();
  }
  inputFailed() {
    this.invalidate();
    this.lastPress = 0;
    this.leaseRequested = false;
    this.receiver = undefined;
    this.resting();
    this.publish();
  }
  receiverChanged(receiver: NonNullable<TouchpadSnapshot['receiver']>) {
    this.receiver = receiver;
    this.publish();
  }
  reconcile() {
    if (this.options.windowsInputEnabled === false) return Promise.resolve();
    // A local change performs its final inspection after restoring/applying Windows.
    if (this.pendingChanges) return this.queue.then(() => {});
    if (this.inspection) return this.inspection;
    const pending = this.serial(async () => {
      this.inspection = undefined;
      await this.inspect();
    });
    this.inspection = pending;
    return pending;
  }
  private lease(enabled: boolean) {
    this.leaseRequested = enabled;
    return this.options.input.touchpadRequest<boolean>('touchpad.lease', { enabled });
  }
  private recover(snapshot: TouchpadWindowsSnapshot) {
    const pending = this.history.pending;
    if (!pending) return;
    const complete =
      pending.plan.changes.every(
        (change) => JSON.stringify(snapshot.values[change.name]) === JSON.stringify(change.after),
      ) &&
      pending.plan.before.every((before) =>
        sameAction(
          snapshot.gestures.find((row) => row.gesture === before.gesture),
          pending.plan.targets[before.gesture] ?? before,
        ),
      );
    const rolledBack = pending.plan.before.every((before) => {
      const current = snapshot.gestures.find((row) => row.gesture === before.gesture);
      return current && sameAction(current, before) && current.mode === before.mode;
    });
    if (complete)
      this.save({ schemaVersion: 1, originals: pending.originals, groups: pending.groups });
    else if (rolledBack) this.save({ ...this.history, pending: undefined });
  }
  private async inspect() {
    if (this.stopped || this.pendingChanges) return;
    const value = this.value(),
      fingerprint = JSON.stringify(value),
      epoch = this.epoch;
    this.requestedSettings = fingerprint;
    if (
      !Object.values(value.inputs).some(Boolean) &&
      !Object.keys(this.history.originals).length &&
      !this.history.pending
    ) {
      this.active.clear();
      await this.options.input
        .syncRawTouchpad(undefined)
        .catch((error) =>
          this.options.report(error instanceof Error ? error : new Error(text(error))),
        );
      if (this.leaseRequested)
        await this.lease(false).catch((error) =>
          this.options.report(error instanceof Error ? error : new Error(text(error))),
        );
      this.resting();
      this.publish();
      return;
    }
    try {
      const snapshot = await this.options.input.touchpadRequest<TouchpadWindowsSnapshot>(
        'touchpad.read',
        {},
      );
      if (this.stopped || epoch !== this.epoch || fingerprint !== JSON.stringify(this.value()))
        return;
      if (!this.historyError) this.recover(snapshot);
      const enabled = Object.values(value.inputs).some(Boolean);
      const owned = await this.lease(enabled);
      if (this.stopped || epoch !== this.epoch || fingerprint !== JSON.stringify(this.value()))
        return;
      this.active.clear();
      this.statuses = touchpadInputTypes.map(([gesture]) => {
        const windowsId = touchpadWindowsId(gesture);
        const observed = snapshot.gestures.find((row) => row.gesture === windowsId);
        const original = this.history.originals[windowsId];
        if (this.historyError || this.history.pending)
          return {
            gesture,
            state: 'error',
            message: this.historyError || hostText('settings.touchpadRaw.incomplete'),
          };
        if (!value.inputs[gesture])
          return original && !touchpadWindowsEnabled(value.inputs, gesture)
            ? { gesture, state: 'error', message: hostText('settings.touchpadRaw.restorePending') }
            : { gesture, state: 'off' };
        if (!owned)
          return {
            gesture,
            state: 'unavailable',
            message: hostText('settings.touchpad-bridge.owned'),
          };
        if (!observed?.supported)
          return {
            gesture,
            state: 'unavailable',
            message: hostText('settings.touchpad-bridge.unsupported'),
          };
        if (observed.action !== 0)
          return {
            gesture,
            state: 'conflict',
            message: hostText('settings.touchpadRaw.windowsChanged'),
          };
        this.active.add(gesture);
        return { gesture, state: 'connected' };
      });
      if (value.recognition.swipeTiming === 'release') {
        for (const [id] of touchpadGestureTypes) {
          if (id.includes('-') && this.active.has(firstTouchpadInput(id))) this.active.add(id);
        }
      }
      await this.options.input.syncRawTouchpad(
        this.active.size
          ? {
              enabled: true,
              gestures: [...this.active],
              revision: epoch,
              windowsGeneration: snapshot.generation,
              ...value.recognition,
            }
          : undefined,
      );
      this.publish();
    } catch (error) {
      this.active.clear();
      await this.options.input.syncRawTouchpad(undefined).catch(() => {});
      this.statuses = touchpadInputTypes.map(([gesture]) => ({
        gesture,
        state:
          value.inputs[gesture] ||
          (this.history.originals[touchpadWindowsId(gesture)] &&
            !touchpadWindowsEnabled(value.inputs, gesture))
            ? 'unavailable'
            : 'off',
        message:
          value.inputs[gesture] ||
          (this.history.originals[touchpadWindowsId(gesture)] &&
            !touchpadWindowsEnabled(value.inputs, gesture))
            ? text(error)
            : undefined,
      }));
      this.publish();
    }
  }
  async pressed(press: TouchpadPress) {
    if (
      press.pressId <= this.lastPress ||
      press.revision !== this.epoch ||
      !this.active.has(press.gesture) ||
      this.value().inputEnabled?.[press.gesture] === false ||
      this.options.suspended?.() ||
      !press.target
    )
      return;
    this.lastPress = press.pressId;
    const epoch = this.epoch,
      configuration = JSON.stringify(this.value());
    await this.options.dispatch(
      press.gesture,
      press,
      async () =>
        !this.stopped &&
        !this.options.suspended?.() &&
        epoch === this.epoch &&
        configuration === JSON.stringify(this.value()) &&
        this.active.has(press.gesture) &&
        (await this.options.input.touchpadRequest<boolean>('capture.validTarget', {
          window: press.window,
        })),
    );
  }
  /** A local per-input switch is the explicit permission to change Windows. */
  async afterLocalEdit(before: Settings) {
    if (this.options.windowsInputEnabled === false) return;
    const old = before.touchpadGestures ?? defaultTouchpadGestures(),
      next = this.value();
    const on = touchpadInputTypes
      .filter(
        ([id]) => next.inputs[id] && !old.inputs[id] && !touchpadWindowsEnabled(old.inputs, id),
      )
      .map(([id]) => id);
    const off = touchpadInputTypes
      .filter(
        ([id]) => !next.inputs[id] && old.inputs[id] && !touchpadWindowsEnabled(next.inputs, id),
      )
      .map(([id]) => id);
    if (on.length || off.length) return this.changeWindows(on, off);
    if (JSON.stringify(old) === JSON.stringify(next)) return this.queue;
    return this.reconcile();
  }
  connect(ids: TouchpadInputId[]) {
    return this.changeWindows(ids.map(touchpadInputId), []);
  }
  restore(ids: TouchpadInputId[]) {
    return this.changeWindows([], ids.map(touchpadInputId));
  }
  private changeWindows(requestedOn: TouchpadInputId[], requestedOff: TouchpadInputId[]) {
    if (this.options.windowsInputEnabled === false)
      return Promise.reject(new Error(hostText('settings.touchpadRaw.validationInputDisabled')));
    // Announce the operation before queued settings inspection can report its intermediate state.
    this.pendingChanges++;
    this.busy = true;
    this.invalidate();
    this.publish();
    return this.serial(async () => {
      try {
        if (this.stopped) return;
        if (this.historyError) throw Error(this.historyError);
        if (requestedOn.some((id) => !this.value().inputs[id]))
          throw Error(hostText('settings.touchpadRaw.switchRequired'));
        if (requestedOff.some((id) => this.value().inputs[id]))
          throw Error(hostText('settings.touchpadRaw.switchOffRequired'));
        const on = [...new Set(requestedOn.map(touchpadWindowsId))];
        const off = [...new Set(requestedOff.map(touchpadWindowsId))].filter(
          (id) => !touchpadWindowsEnabled(this.value().inputs, id) && !on.includes(id),
        );
        const fingerprint = JSON.stringify(this.value());
        if (!(await this.lease(true))) throw Error(hostText('settings.touchpad-bridge.owned'));
        const snapshot = await this.options.input.touchpadRequest<TouchpadWindowsSnapshot>(
          'touchpad.read',
          {},
        );
        this.recover(snapshot);
        if (this.history.pending) throw Error(hostText('settings.touchpadRaw.incomplete'));
        const originals = structuredClone(this.history.originals),
          groups = structuredClone(this.history.groups);
        const targets: WindowsPlan['targets'] = {},
          restoreModes: Record<string, number> = {};
        for (const id of on) {
          const current = snapshot.gestures.find((row) => row.gesture === id);
          if (!current?.supported) throw Error(hostText('settings.touchpad-bridge.unsupported'));
          originals[id] ??= current;
          groups[groupOf(id)] ??= snapshot.gestures.filter(
            (row) => groupOf(row.gesture) === groupOf(id),
          );
          targets[id] = { action: 0, keyValue: current.keyValue };
        }
        for (const id of off) {
          const original = originals[id];
          if (!original) continue;
          const current = snapshot.gestures.find((row) => row.gesture === id);
          if (sameAction(current, original) && current?.mode === original.mode) {
            delete originals[id];
            continue;
          }
          if (
            !current ||
            !sameAction(current, { action: 0, keyValue: original.keyValue }) ||
            current.mode !== 0xffff
          )
            throw Error(hostText('settings.touchpadRaw.restoreConflict'));
          targets[id] = { action: original.action, keyValue: original.keyValue };
          delete originals[id];
        }
        for (const [group, baseline] of Object.entries(groups)) {
          if (Object.keys(originals).some((id) => groupOf(id) === group)) continue;
          if (
            baseline.every((row) => {
              const actual =
                targets[row.gesture] ??
                snapshot.gestures.find((item) => item.gesture === row.gesture);
              return actual && actual.action === row.action && actual.keyValue === row.keyValue;
            })
          )
            restoreModes[modeOf(baseline[0].gesture)] = baseline[0].mode;
          delete groups[group];
        }
        if (!Object.keys(targets).length) {
          this.save({ schemaVersion: 1, originals, groups });
          return this.snapshot();
        }
        const plan = await this.options.input.touchpadRequest<WindowsPlan>('touchpad.rawPlan', {
          targets,
          restoreModes,
        });
        if (
          plan.revision !== snapshot.revision ||
          fingerprint !== JSON.stringify(this.value()) ||
          this.stopped
        )
          throw Error(hostText('settings.touchpad-bridge.changedDuringAction'));
        // Keep originals before the first write, including the desired post-commit ownership.
        const retained = { ...this.history.originals };
        for (const id of on) retained[id] = originals[id];
        this.save({
          ...this.history,
          originals: retained,
          groups: { ...this.history.groups, ...groups },
          pending: { id: randomUUID(), plan, originals, groups },
        });
        await this.options.input.touchpadRequest('touchpad.rawApply', { plan });
        this.save({ schemaVersion: 1, originals, groups });
      } catch (error) {
        this.options.report(error instanceof Error ? error : new Error(text(error)));
        throw error;
      } finally {
        this.busy = --this.pendingChanges > 0;
        await this.inspect();
      }
      return this.snapshot();
    });
  }
  async close() {
    this.stopped = true;
    if (this.options.windowsInputEnabled === false) return;
    this.invalidate();
    await this.queue;
    await this.options.input.syncRawTouchpad(undefined).catch(() => {});
    await this.options.input.touchpadRequest('touchpad.lease', { enabled: false }).catch(() => {});
  }
}
