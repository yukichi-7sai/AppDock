import { createContext } from 'react';

export type FieldInputState = { dirty: boolean; disabled: boolean };
/** Local text belongs to the input; the Field coordinates explicit restoration. */
export const SettingsFieldInput = createContext<{
  resetVersion: number;
  report(id: string, state?: FieldInputState): void;
} | null>(null);
