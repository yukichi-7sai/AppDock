/** Shortcut labels use key names, '+' modifiers and ' / ' alternatives. */
export function matchesMenuShortcut(shortcut: string, event: KeyboardEvent): boolean {
  const normalize = (key: string) => (key === ' ' ? 'space' : key.toLowerCase());
  return shortcut.split(' / ').some((alternative) => {
    const parts = alternative.toLowerCase().split('+');
    const key = parts.pop();
    if (!key || parts.some((part) => !['ctrl', 'alt', 'shift', 'meta'].includes(part)))
      return false;
    return (
      normalize(event.key) === key &&
      event.ctrlKey === parts.includes('ctrl') &&
      event.altKey === parts.includes('alt') &&
      event.shiftKey === parts.includes('shift') &&
      event.metaKey === parts.includes('meta')
    );
  });
}
