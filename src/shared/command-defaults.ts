import type { Command } from './contracts';
import { parseKeybindings, type Keybinding } from './keybindings';
import { hostText } from './i18n';

export interface CommandDefaults {
  when: Keybinding['when'];
}

/** Definitions use the same complete condition as a saved assignment. */
export function parseCommandDefaults(value: unknown): CommandDefaults | undefined {
  if (value === undefined) return undefined;
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => key !== 'when') ||
    !('when' in value) ||
    !value.when ||
    typeof value.when !== 'object' ||
    Array.isArray(value.when)
  )
    throw Error(hostText('commands.defaults.invalid'));
  const [binding] = parseKeybindings([
    {
      id: 'command-default',
      command: 'appdock.noop',
      key: 'Enter',
      enabled: true,
      when: { appletIds: [], ...value.when },
    },
  ]);
  return { when: binding.when };
}

/** Each new assignment owns its initial condition; definitions are never edited. */
export function commandDefaultWhen(
  command: Pick<Command, 'defaults'>,
  fallback: Keybinding['when'],
): Keybinding['when'] {
  return structuredClone(command.defaults?.when ?? fallback);
}
