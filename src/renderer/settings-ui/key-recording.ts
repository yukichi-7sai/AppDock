import { useContext, useMemo } from 'react';
import type { KeyStroke } from '../../shared/commands';
import type { HostTextKey } from '../../shared/i18n';
import { KeyRecordingProviderId, type SettingsControlsApi } from './api';
import { windowsKeyRecordingProfile } from '../core-plugins/windows-desktop/key-recording';

export type KeyRecordingMode = 'shortcut' | 'gesture' | 'send';

export function useKeyRecordingProfile(mode: KeyRecordingMode): KeyRecordingProfile | undefined {
  const provider = useContext(KeyRecordingProviderId);
  return useMemo(
    () => provider === 'windows-desktop' ? windowsKeyRecordingProfile(mode) : undefined,
    [provider, mode],
  );
}

export interface KeyRecordingProfile {
  modifiers: readonly string[];
  alphanumeric: readonly string[];
  groups: readonly (readonly [HostTextKey, readonly string[]])[];
  restartOnClick: boolean;
  /** Undefined ignores an intermediate event; null reports an unsupported combination. */
  fromEvent(event: KeyStroke & { keyCode?: number }): string | null | undefined;
  normalize(value: string): string;
  begin(
    controls: SettingsControlsApi,
    receive: (value: string) => void,
  ): { ready: Promise<void>; close(): Promise<void> };
}
