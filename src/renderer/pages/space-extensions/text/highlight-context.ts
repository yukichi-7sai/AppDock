import { createContext } from 'react';
import type { SpaceCodeHighlight } from '../../../../shared/space-code-highlight';
import type { SpaceCodeLanguage } from '../../../../shared/space-text-formats';

export type LoadHighlight = (
  source: string,
  language: SpaceCodeLanguage,
  block: number,
  lines: readonly string[],
  signal: AbortSignal,
) => Promise<SpaceCodeHighlight | undefined>;
export const HighlightContext = createContext<LoadHighlight | undefined>(undefined);
