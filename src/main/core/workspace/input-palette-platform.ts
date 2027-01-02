import type { BrowserWindow, Point } from 'electron';

export interface InputPaletteEvents {
  key(session: string, key: string): void;
  disconnected(): void;
}

export interface PaletteHistory {
  status: 'ok' | 'disabled' | 'denied';
  rows: { id: string; kind: 'image' | 'text'; preview: string; thumbnail?: string }[];
}

export type PaletteContent = { text: string; includeHistory: boolean } | { item: string };
export type PasteResult = 'verified' | 'submitted' | 'unconfirmed' | 'modifiers' | 'cancelled' | 'deleted' | 'denied';

/** The host owns the UI. The platform binds input and paste to the original editor. */
export interface InputPalettePlatform {
  subscribe(events: InputPaletteEvents): () => void;
  capture(session: string, expected?: string): Promise<{ window: string; anchor: Point } | null>;
  history(session: string): Promise<PaletteHistory | null>;
  setPopup(session: string, popup: BrowserWindow, count: number, horizontal: boolean): Promise<boolean>;
  confirm(session: string): Promise<boolean>;
  paste(session: string, content: PaletteContent, current: () => boolean): Promise<PasteResult>;
  close(session: string): Promise<unknown>;
  openClipboardSettings(): Promise<void>;
}
