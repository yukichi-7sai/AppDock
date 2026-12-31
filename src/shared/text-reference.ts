export const textEncodings = ['utf-8', 'utf-16le', 'utf-16be', 'shift_jis', 'euc-jp'] as const;
export type TextEncoding = (typeof textEncodings)[number];
export interface TextReferenceView {
  id: string;
  name: string;
  encoding?: TextEncoding;
  detected?: TextEncoding;
  readable: boolean;
  summary?: { characters: number; lines: number };
}
