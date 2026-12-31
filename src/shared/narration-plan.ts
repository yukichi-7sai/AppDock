export interface NarrationSplit {
  enabled: boolean;
  target: number;
  maximum: number;
  comma: boolean;
}

export const defaultNarrationSplit: NarrationSplit = {
  enabled: true,
  target: 80,
  maximum: 100,
  comma: true,
};

export function validSplit(value: NarrationSplit) {
  return (
    !!value &&
    typeof value.enabled === 'boolean' &&
    typeof value.comma === 'boolean' &&
    Number.isSafeInteger(value.target) &&
    Number.isSafeInteger(value.maximum) &&
    value.target >= 1 &&
    value.target <= value.maximum
  );
}

type Boundary = 'sentence' | 'comma' | 'space' | 'limit' | 'line' | 'end';
export type NarrationClip = { text: string; blanks: number; continuation: boolean };
export type NarrationPiece = NarrationClip & {
  row: number;
  characters: number;
  reason: Boundary;
  start: number;
  end: number;
};

const graphemes = new Intl.Segmenter('ja', { granularity: 'grapheme' });
export function narrationSummary(text: string) {
  let characters = 0;
  let lines = 0;
  for (const line of text.split(/\r\n?|\n/)) {
    const row = line.trim();
    if (!row) continue;
    lines++;
    for (const _ of graphemes.segment(row)) characters++;
  }
  return { characters, lines };
}

const sentence = /^[。！？!?．｡.]$/u;
const comma = /^[、，,､]$/u;
const closing = /^[」』）】〉》〕］｝〗”’)\]}]$/u;
const space = /^\s+$/u;

// Prefer a complete phrase near the target. Distant punctuation still beats
// cutting inside a word when no natural boundary is close enough.
function boundary(chars: string[], start: number, split: NarrationSplit) {
  const end = start + split.maximum;
  let best: { after: number; reason: Boundary; score: number } | undefined;
  for (let i = start; i < end; i++) {
    const token = chars[i];
    let reason: Boundary;
    if (
      (token === '.' || token === ',') &&
      /\d/u.test(chars[i - 1] ?? '') &&
      /\d/u.test(chars[i + 1])
    )
      continue;
    if (sentence.test(token)) reason = 'sentence';
    else if (split.comma && comma.test(token)) reason = 'comma';
    else if (space.test(token)) reason = 'space';
    else continue;
    if (reason !== 'space') {
      while (i + 1 < end && sentence.test(chars[i + 1])) i++;
      while (i + 1 < end && closing.test(chars[i + 1])) i++;
      if (closing.test(chars[i + 1]) || sentence.test(chars[i + 1])) continue;
    }
    const count = i + 1 - start;
    const distance = Math.abs(count - split.target);
    const priority = reason === 'sentence' ? 0 : reason === 'comma' ? 1 : 2;
    const score = (distance > split.target / 2 ? 3 : 0) + priority + distance / (split.maximum + 1);
    if (!best || score < best.score) best = { after: i + 1, reason, score };
  }
  if (best) return best;
  // Keep terminal punctuation and closing quotes with the preceding character
  // when the whole group would otherwise cross the hard limit.
  let after = end;
  while (
    after > start + 1 &&
    (closing.test(chars[after]) || sentence.test(chars[after]) || comma.test(chars[after]))
  )
    after--;
  return { after, reason: 'limit' as const };
}

export function narrationPlan(text: string, split: NarrationSplit) {
  if (!validSplit(split)) throw Error('INVALID_NARRATION_SPLIT');
  const pieces: NarrationPiece[] = [];
  let blanks = 0;
  let rows = 0;
  let characters = 0;
  let rowNumber = 0;
  for (const match of text.matchAll(/([^\r\n]*)(?:\r\n?|\n|$)/g)) {
    rowNumber++;
    const raw = match[1];
    const row = raw.trim();
    const begin = match.index + raw.length - raw.trimStart().length;
    if (!row) {
      blanks++;
      continue;
    }
    rows++;
    const chars = Array.from(graphemes.segment(row), (part) => part.segment);
    characters += chars.length;
    let start = 0;
    let cursor = begin;
    while (start < chars.length) {
      const cut =
        split.enabled && chars.length - start > split.maximum
          ? boundary(chars, start, split)
          : { after: chars.length, reason: 'line' as const };
      let end = cut.after;
      while (end > start && space.test(chars[end - 1])) end--;
      const value = chars.slice(start, end).join('');
      pieces.push({
        row: rowNumber,
        text: value,
        characters: end - start,
        reason: cut.reason,
        blanks: pieces.length ? blanks : 0,
        continuation: start > 0,
        start: cursor,
        end: cursor + value.length,
      });
      blanks = 0;
      cursor += value.length;
      start = end;
      while (start < chars.length && space.test(chars[start])) cursor += chars[start++].length;
    }
  }
  if (pieces.length) pieces[pieces.length - 1].reason = 'end';
  return { pieces, rows, characters };
}

// UTF-16 offsets refer to the immutable decoded source. Rejoining and resuming
// must not depend on the current segmentation rules or ICU version.
export type NarrationRange = [start: number, end: number, gap: number];
export function freezePlan(pieces: NarrationPiece[]): NarrationRange[] {
  return pieces.map((p) => [p.start, p.end, p.continuation ? -1 : p.blanks]);
}
export function restorePlan(text: string, ranges: NarrationRange[]): NarrationClip[] {
  return ranges.map(([start, end, gap]) => {
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      start >= end ||
      end > text.length ||
      !Number.isSafeInteger(gap) ||
      gap < -1
    )
      throw Error('INVALID_NARRATION_RANGE');
    return { text: text.slice(start, end), continuation: gap === -1, blanks: Math.max(0, gap) };
  });
}
