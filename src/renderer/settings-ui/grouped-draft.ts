import { createContext, useContext, useLayoutEffect, useState } from 'react';

/** A grouped editor can retain local field text while its settings connection is reopened. */
export const GroupedDraft = createContext<Map<string, unknown> | undefined>(undefined);
export function useDraftField<T>(key: string, initial: T | (() => T)) {
  const draft = useContext(GroupedDraft);
  const state = useState<T>(() =>
    draft?.has(key)
      ? (draft.get(key) as T)
      : typeof initial === 'function'
        ? (initial as () => T)()
        : initial,
  );
  const [value] = state;
  useLayoutEffect(() => {
    draft?.set(key, value);
  }, [draft, key, value]);
  return state;
}
