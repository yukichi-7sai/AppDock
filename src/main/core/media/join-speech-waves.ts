import fs from 'node:fs/promises';
import { inspectTtsWave } from '../../core-plugins/generation-ai/tts-wave';

type Wave = ReturnType<typeof inspectTtsWave>;

function sample(bytes: Buffer, offset: number, wave: Wave): number {
  if (wave.format === 3) return bytes.readFloatLE(offset);
  if (wave.bits === 8) return (bytes[offset] - 128) / 128;
  return bytes.readIntLE(offset, wave.bits / 8) / 2 ** (wave.bits - 1);
}

/** A server can change the sample rate or channel layout between parts. */
function* convertedAudio(source: Wave, target: Wave) {
  const input = source.chunks.length === 1 ? source.chunks[0] : Buffer.concat(source.chunks);
  const frames = Math.max(1, Math.round((source.frames * target.rate) / source.rate));
  const sampleBytes = target.bits / 8;
  const validBits =
    target.fmt.readUInt16LE(0) === 65534 ? target.fmt.readUInt16LE(18) || target.bits : target.bits;
  const precision = 2 ** (Math.min(validBits, target.bits) - 1);
  const amplitude = (frame: number, channel: number) => {
    let total = 0,
      count = 0;
    for (let ch = channel % source.channels; ch < source.channels; ch += target.channels) {
      total += sample(input, frame * source.align + ch * (source.bits / 8), source);
      count++;
    }
    return total / count;
  };
  for (let start = 0; start < frames; start += 8192) {
    const length = Math.min(frames - start, 8192);
    const block = Buffer.allocUnsafe(length * target.align);
    for (let frame = 0; frame < length; frame++) {
      const position = Math.min(((start + frame) * source.rate) / target.rate, source.frames - 1);
      const left = Math.floor(position);
      for (let ch = 0; ch < target.channels; ch++) {
        const a = amplitude(left, ch);
        const b = amplitude(Math.min(left + 1, source.frames - 1), ch);
        const value = a + (b - a) * (position - left);
        const offset = frame * target.align + ch * sampleBytes;
        if (target.format === 3) block.writeFloatLE(value, offset);
        else {
          const scaled =
            Math.max(-precision, Math.min(precision - 1, Math.round((value || 0) * precision))) *
            (2 ** (target.bits - 1) / precision);
          if (target.bits === 8) block[offset] = scaled + 128;
          else block.writeIntLE(scaled, offset, sampleBytes);
        }
      }
    }
    yield block;
  }
}

function header(wave: Wave, size: number) {
  // Reserve ds64 up front so long recordings can grow from RIFF to RF64 in place.
  const fmtEnd = 56 + wave.fmt.length + (wave.fmt.length % 2);
  const dataAt = fmtEnd + (wave.format === 3 ? 12 : 0);
  const bytes = Buffer.alloc(dataAt + 8);
  const riffSize = bytes.length - 8 + size + (size % 2);
  const large = riffSize >= 0xffffffff;
  bytes.write(large ? 'RF64' : 'RIFF');
  bytes.writeUInt32LE(large ? 0xffffffff : riffSize, 4);
  bytes.write('WAVE', 8);
  bytes.write(large ? 'ds64' : 'JUNK', 12);
  bytes.writeUInt32LE(28, 16);
  if (large) {
    bytes.writeBigUInt64LE(BigInt(riffSize), 20);
    bytes.writeBigUInt64LE(BigInt(size), 28);
    bytes.writeBigUInt64LE(BigInt(size / wave.align), 36);
  }
  bytes.write('fmt ', 48);
  bytes.writeUInt32LE(wave.fmt.length, 52);
  wave.fmt.copy(bytes, 56);
  if (wave.format === 3) {
    bytes.write('fact', fmtEnd);
    bytes.writeUInt32LE(4, fmtEnd + 4);
    bytes.writeUInt32LE(Math.min(0xffffffff, size / wave.align), fmtEnd + 8);
  }
  bytes.write('data', dataAt);
  bytes.writeUInt32LE(large ? 0xffffffff : size, dataAt + 4);
  return bytes;
}

/** Keep one part in memory at a time. Matching formats retain the original samples. */
export async function joinSpeechWaves(files: readonly string[], target: string) {
  const output = await fs.open(target, 'wx');
  try {
    let first: Wave | undefined,
      size = 0;
    for (const file of files) {
      const wave = inspectTtsWave(await fs.readFile(file));
      if (!first) {
        first = { ...wave, fmt: Buffer.from(wave.fmt), chunks: [] };
        await output.writeFile(header(first, 0));
      }
      const chunks = wave.fmt.equals(first.fmt) ? wave.chunks : convertedAudio(wave, first);
      for (const chunk of chunks) {
        await output.writeFile(chunk);
        size += chunk.length;
      }
    }
    if (!first) throw Error('No played WAVs');
    if (size % 2) await output.writeFile(Buffer.alloc(1));
    const bytes = header(first, size);
    let offset = 0;
    while (offset < bytes.length) {
      const written = await output.write(bytes, offset, bytes.length - offset, offset);
      offset += written.bytesWritten;
    }
    await output.sync();
  } finally {
    await output.close();
  }
}
