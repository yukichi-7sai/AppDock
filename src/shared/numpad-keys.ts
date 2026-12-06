/** Physical keypad identities. The ordinary fallback follows the event's NumLock mode. */
export const numpadKeys = [
  ...Array.from({ length: 10 }, (_, i) => `Numpad${i}`),
  'NumpadDecimal',
  'NumpadAdd',
  'NumpadSubtract',
  'NumpadMultiply',
  'NumpadDivide',
  'NumpadEnter',
] as const;
const names = new Map(numpadKeys.map((key) => [key.toLowerCase(), key]));
export const normalizeNumpadKey = (key: string) => names.get(key.toLowerCase());
export const isNumpadShortcut = (key: string) => !!normalizeNumpadKey(key.split('+').at(-1) ?? '');

/** Used for ownership as well as execution: either path owns the entire physical press. */
export function numpadFallbacks(shortcut: string): string[] {
  const parts = shortcut.split('+');
  const key = parts.pop()!;
  const fallbacks: Record<string, string[]> = {
    Numpad0: ['0', 'Insert'],
    Numpad1: ['1', 'End'],
    Numpad2: ['2', 'Down'],
    Numpad3: ['3', 'PageDown'],
    Numpad4: ['4', 'Left'],
    Numpad5: ['5', 'Clear'],
    Numpad6: ['6', 'Right'],
    Numpad7: ['7', 'Home'],
    Numpad8: ['8', 'Up'],
    Numpad9: ['9', 'PageUp'],
    NumpadDecimal: ['.', 'Delete'],
    NumpadAdd: ['Plus'],
    NumpadSubtract: ['-'],
    NumpadMultiply: ['*'],
    NumpadDivide: ['/'],
    NumpadEnter: ['Enter'],
  };
  return (fallbacks[key] ?? []).map((name) => [...parts, name].join('+'));
}

/** Only a physical keypad key followed by one of its logical meanings is a fallback pair. */
export function isNumpadFallbackPair(keys: readonly string[]): boolean {
  return keys.length === 2 && numpadFallbacks(keys[0]).includes(keys[1]);
}
