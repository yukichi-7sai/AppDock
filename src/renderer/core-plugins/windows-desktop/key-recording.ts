import { normalizeShortcut, shortcutFromEvent } from '../../../shared/commands';
import { inputKeysFromEvent, normalizeInputKeys } from '../../../shared/input-command';
import { hostText } from '../../../shared/i18n';
import {
  shortcutAlphanumericKeys,
  shortcutModifierKeys,
  shortcutSpecialKeyGroups,
} from '../../../shared/shortcut-key-catalog';
import type { KeyRecordingMode, KeyRecordingProfile } from '../../settings-ui/key-recording';
export function windowsKeyRecordingProfile(mode: KeyRecordingMode): KeyRecordingProfile {
  const send = mode === 'send';
  const allowWin = mode !== 'gesture';
  const normalize = (value: string) => {
    const key = send ? normalizeInputKeys(value) : normalizeShortcut(value);
    if (!allowWin && key.split('+').includes('Win'))
      throw Error(hostText('settings.shortcutCaptureField.invalid'));
    return key;
  };
  return {
    modifiers: shortcutModifierKeys.filter((key) => allowWin || key !== 'Win'),
    alphanumeric: shortcutAlphanumericKeys,
    groups: shortcutSpecialKeyGroups
      .map(
        ([name, keys]) =>
          [
            `settings.shortcutCaptureField.${name}`,
            keys.filter((key) => {
              try {
                normalize(key);
                return true;
              } catch {
                return false;
              }
            }),
          ] as const,
      )
      .filter(([, keys]) => keys.length),
    normalize,
    fromEvent(event) {
      // The native recorder masks consumed keys with VK 0xff.
      if (event.keyCode === 255 || ['Control', 'Alt', 'Shift', 'Meta'].includes(event.key))
        return undefined;
      return send ? inputKeysFromEvent(event) : shortcutFromEvent(event);
    },
    restartOnClick: !send,
    begin(controls, receive) {
      if (send)
        return {
          ready: controls.setShortcutRecording(true),
          close: () => controls.setShortcutRecording(false),
        };
      const token = crypto.randomUUID();
      const unsubscribe = controls.onShortcutCaptured((event) => {
        if (event.token === token) receive(event.key);
      });
      return {
        ready: controls.setShortcutCapture({ token, active: true, allowWin }),
        close() {
          unsubscribe();
          return controls.setShortcutCapture({ token, active: false, allowWin });
        },
      };
    },
  };
}
