import { hostText } from '../../../shared/i18n';
import { TtsError } from './tts-error';

export function inspectTtsWave(b: Buffer) {
  const invalid = (): never => {
    throw new TtsError('TTS_INVALID_AUDIO', hostText('services.ttsService.invalidWav'));
  };
  if (
    b.length < 44 ||
    b.toString('ascii', 0, 4) !== 'RIFF' ||
    b.toString('ascii', 8, 12) !== 'WAVE' ||
    b.readUInt32LE(4) + 8 !== b.length
  )
    return invalid();
  let format = 0,
    channels = 0,
    rate = 0,
    byteRate = 0,
    align = 0,
    bits = 0,
    data = 0,
    fmt: Buffer | undefined;
  const chunks: Buffer[] = [];
  for (let i = 12; i < b.length;) {
    if (i + 8 > b.length) return invalid();
    const size = b.readUInt32LE(i + 4),
      end = i + 8 + size,
      tag = b.toString('ascii', i, i + 4);
    if (end > b.length) return invalid();
    if (tag === 'fmt ') {
      if (size < 16 || fmt) return invalid();
      fmt = b.subarray(i + 8, end);
      format = b.readUInt16LE(i + 8);
      channels = b.readUInt16LE(i + 10);
      rate = b.readUInt32LE(i + 12);
      byteRate = b.readUInt32LE(i + 16);
      align = b.readUInt16LE(i + 20);
      bits = b.readUInt16LE(i + 22);
      if (format === 65534) {
        if (
          size < 40 ||
          b.readUInt16LE(i + 24) < 22 ||
          b.subarray(i + 34, i + 48).toString('hex') !== '000000001000800000aa00389b71'
        )
          return invalid();
        format = b.readUInt16LE(i + 32);
      }
    } else if (tag === 'data') {
      data += size;
      chunks.push(b.subarray(i + 8, end));
    }
    i = end + (size % 2);
    if (i > b.length) return invalid();
  }
  if (
    !fmt ||
    ![1, 3].includes(format) ||
    channels < 1 ||
    channels > 8 ||
    rate < 8000 ||
    rate > 192000 ||
    ![8, 16, 24, 32].includes(bits) ||
    (format === 3 && bits !== 32) ||
    align !== (channels * bits) / 8 ||
    byteRate !== rate * align ||
    !data ||
    data % align
  )
    return invalid();
  return {
    fmt,
    format,
    channels,
    rate,
    align,
    bits,
    chunks,
    frames: data / align,
    seconds: data / byteRate,
  };
}

export function waveDuration(bytes: Buffer): number {
  return inspectTtsWave(bytes).seconds;
}
