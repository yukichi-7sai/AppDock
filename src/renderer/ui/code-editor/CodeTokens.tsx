import type { CSSProperties } from 'react';
import type { SpaceCodeHighlight } from '../../../shared/space-code-highlight';

export function CodeTokens({
  line,
  runs,
  palette,
}: {
  line: string;
  runs?: number[];
  palette?: SpaceCodeHighlight['palette'];
}) {
  if (!runs || !palette) return line;
  const spans = [];
  for (let i = 0; i < runs.length; i += 2) {
    spans.push(
      <span key={i} style={palette[runs[i + 1]] as CSSProperties}>
        {line.slice(runs[i - 2] ?? 0, runs[i])}
      </span>,
    );
  }
  return spans;
}
