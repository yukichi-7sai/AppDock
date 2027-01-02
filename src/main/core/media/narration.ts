import { freemem } from 'node:os';
import { setImmediate } from 'node:timers/promises';
import { hostText } from '../../../shared/i18n';
import type { NarrationClip } from '../../../shared/narration-plan';
import { validTiming, type NarrationTiming } from '../../../shared/space-generation';
import { inspectTtsWave } from '../../core-plugins/generation-ai/tts-wave';
import { TtsError } from '../../core-plugins/generation-ai/tts-error';

export function narrationLines(text: string) {
  const lines: NarrationClip[] = [];
  let blanks = 0;
  for (const row of text.split(/\r\n?|\n/)) {
    if (!row.trim()) {
      blanks++;
      continue;
    }
    lines.push({ continuation: false, text: row.trim(), blanks: lines.length ? blanks : 0 });
    blanks = 0;
  }
  return lines;
}

export function narrationSample(lines: ReturnType<typeof narrationLines>) {
  const split = lines.findIndex((line) => line.blanks > 0);
  return lines.slice(Math.max(0, split - 1), split < 0 ? 3 : split + 2);
}

// One output buffer for the existing atomic Space writer. Only one source WAV
// at a time is needed. The first pass checks all lengths before allocating.
export async function joinNarration(
  lines: ReturnType<typeof narrationLines>,
  timing: NarrationTiming,
  read: (index: number) => Buffer,
  signal: AbortSignal,
) {
  if (!lines.length || !validTiming(timing)) throw Error('INVALID_NARRATION');
  const { fmt, rate, align, bits } = inspectTtsWave(read(0));
  const offset = 28 + fmt.length + (fmt.length % 2);
  const positions: number[] = [];
  let size = offset;
  for (const [i, line] of lines.entries()) {
    signal.throwIfAborted();
    const wave = inspectTtsWave(read(i));
    if (!fmt.equals(wave.fmt))
      throw new TtsError('TTS_INVALID_AUDIO', hostText('spaceGeneration.waveMismatch'));
    const gap = line.continuation
      ? (timing.splitGap ?? 0)
      : line.blanks
        ? timing.blank * (timing.multiply ? line.blanks : 1)
        : timing.line;
    if (i) size += Math.round(rate * gap) * align;
    positions.push(size);
    size += wave.frames * align;
    await setImmediate();
  }
  const length = size + (size % 2);
  if (!Number.isSafeInteger(length) || length - 8 > 0xffffffff || length > freemem())
    throw new TtsError('TTS_INVALID_AUDIO', hostText('spaceGeneration.waveLarge'));
  signal.throwIfAborted();
  const out = Buffer.alloc(length);
  out.write('RIFF', 0);
  out.writeUInt32LE(length - 8, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(fmt.length, 16);
  fmt.copy(out, 20);
  out.write('data', offset - 8);
  out.writeUInt32LE(size - offset, offset - 4);
  if (bits === 8) out.fill(128, offset, size);
  for (const [i, position] of positions.entries()) {
    signal.throwIfAborted();
    let next = position;
    for (const chunk of inspectTtsWave(read(i)).chunks) next += chunk.copy(out, next);
    await setImmediate();
  }
  signal.throwIfAborted();
  return out;
}
