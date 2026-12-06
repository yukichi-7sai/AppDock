export interface SectionBoundary {
  pinned: boolean;
  /** User-selected fraction of the column height. Without it, follow the preceding content. */
  ratio?: number;
}

export function validSectionBoundary(value: unknown): value is SectionBoundary {
  const split = value as SectionBoundary;
  return (
    !!split &&
    typeof split === 'object' &&
    !Array.isArray(split) &&
    Object.keys(split).every((key) => key === 'pinned' || key === 'ratio') &&
    typeof split.pinned === 'boolean' &&
    (split.ratio === undefined ||
      (Number.isFinite(split.ratio) && split.ratio >= 0 && split.ratio <= 1))
  );
}

/** Split an ordered section list at its row or column boundaries. */
export function scrollGroups<T extends { id: string }>(
  sections: readonly T[],
  startsGroup: (id: string) => boolean,
) {
  const groups: T[][] = [];
  for (const section of sections) {
    if (!groups.length || startsGroup(section.id)) groups.push([]);
    groups[groups.length - 1].push(section);
  }
  return groups;
}

/** Reserve each toolbar and footer before allocating space to scrollable bodies. */
export function scrollEdges(
  height: number,
  minimums: number[],
  ratios: (number | undefined)[],
  naturalHeights: number[] = minimums,
  naturalBodyMinimums: number[] = [],
) {
  let remaining = minimums.reduce((a, b) => a + b, 0);
  const extent = Math.max(height, remaining);
  // A content-sized row may grow only into space left by the next saved boundary.
  const naturalLimits: number[] = [];
  let limit = extent;
  for (let i = minimums.length - 1; i > 0; i--) {
    limit -= minimums[i] + (naturalBodyMinimums[i] ?? 0);
    naturalLimits[i - 1] = limit;
    const ratio = ratios[i - 1];
    if (ratio !== undefined) limit = Math.min(limit, ratio * extent);
  }
  const edges = [0];
  minimums.forEach((minimum, i) => {
    remaining -= minimum;
    if (i === minimums.length - 1) {
      edges.push(extent);
      return;
    }
    const ratio = ratios[i];
    const requested =
      ratio === undefined
        ? Math.min(edges[i] + naturalHeights[i], naturalLimits[i])
        : ratio * extent;
    edges.push(Math.max(edges[i] + minimum, Math.min(extent - remaining, requested)));
  });
  return edges;
}

/** Return minimized body space to the preceding open group, or the next one at the top. */
export function minimizedScrollEdges(
  edges: readonly number[],
  minimums: readonly number[],
  minimized: readonly boolean[],
): number[] {
  if (!minimized.includes(true)) return [...edges];
  const heights = minimums.map((_, i) => edges[i + 1] - edges[i]);
  let recipient = minimized.indexOf(false);
  for (const [i, minimum] of minimums.entries()) {
    if (!minimized[i]) {
      recipient = i;
      continue;
    }
    if (recipient >= 0) heights[recipient] += heights[i] - minimum;
    heights[i] = minimum;
  }
  const next = [0];
  for (const height of heights) next.push(next[next.length - 1] + height);
  return next;
}
