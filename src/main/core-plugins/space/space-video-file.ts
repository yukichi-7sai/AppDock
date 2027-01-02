import fs, { type FileHandle } from 'node:fs/promises';
import { spaceVideoFormat } from '../../../shared/space-extensions';
import type { SpaceEntry, SpaceTrackMetadata } from '../../../shared/space';
import type { SpaceFiles } from './space-files';
import { originalImageSources, type ImageFileSources } from '../../core/media/image-file-source';

type Span = { start: number; end: number };
type Read = (offset: number, length: number) => Promise<Buffer>;
type ContainerMetadata = SpaceTrackMetadata & {
  duration?: number;
  width?: number;
  height?: number;
};
type Tracks = { video: boolean; audio: boolean; metadata: ContainerMetadata };
const emptyTracks = (): Tracks => ({ video: false, audio: false, metadata: {} });

function invalid(): never {
  throw Error('Invalid video container');
}

async function* mp4Boxes(read: Read, { start, end }: Span) {
  for (let offset = start; offset < end;) {
    if (end - offset < 8) invalid();
    const header = await read(offset, 8);
    const size = header.readUInt32BE();
    const id = header.toString('latin1', 4);
    const headerSize = size === 1 ? 16 : 8;
    if (end - offset < headerSize) invalid();
    const length =
      size === 1 ? Number((await read(offset + 8, 8)).readBigUInt64BE()) : size || end - offset;
    if (!Number.isSafeInteger(length) || length < headerSize || length > end - offset) invalid();
    yield { id, start: offset + headerSize, end: offset + length };
    offset += length;
  }
}

type TrackKind = 'video' | 'audio';

async function mp4Child(read: Read, parent: Span, id: string) {
  for await (const child of mp4Boxes(read, parent)) if (child.id === id) return child;
}

const mp4VideoCodecs = new Map([
  ['avc1', 'H.264'],
  ['avc3', 'H.264'],
  ['hev1', 'HEVC'],
  ['hvc1', 'HEVC'],
  ['av01', 'AV1'],
  ['vp09', 'VP9'],
  ['vp08', 'VP8'],
  ['apco', 'ProRes'],
  ['apcs', 'ProRes'],
  ['apcn', 'ProRes'],
  ['apch', 'ProRes'],
  ['ap4h', 'ProRes'],
  ['ap4x', 'ProRes'],
]);
const mp4AudioCodecs = new Map([
  ['Opus', 'Opus'],
  ['alac', 'ALAC'],
  ['fLaC', 'FLAC'],
  ['ac-3', 'AC-3'],
  ['ec-3', 'E-AC-3'],
  ['lpcm', 'PCM'],
  ['sowt', 'PCM'],
  ['twos', 'PCM'],
  ['in24', 'PCM'],
  ['in32', 'PCM'],
  ['fl32', 'PCM'],
  ['fl64', 'PCM'],
]);

async function mp4Descriptor(read: Read, { start, end }: Span, tag: number) {
  if (start + 2 > end || (await read(start++, 1))[0] !== tag) return;
  let length = 0;
  for (let count = 0; count < 4 && start < end; count++) {
    const value = (await read(start++, 1))[0];
    length = length * 128 + (value & 0x7f);
    if (!(value & 0x80)) return start + length <= end ? { start, end: start + length } : undefined;
  }
}

async function mp4Aac(read: Read, extensions: Span) {
  const esds = await mp4Child(read, extensions, 'esds');
  if (!esds) return;
  const stream = await mp4Descriptor(read, { start: esds.start + 4, end: esds.end }, 3);
  if (!stream || stream.end - stream.start < 3) return;
  // Support the common ES descriptor without optional dependency, URL, or OCR fields.
  if ((await read(stream.start + 2, 1))[0] & 0xe0) return;
  const decoder = await mp4Descriptor(read, { start: stream.start + 3, end: stream.end }, 4);
  if (!decoder || decoder.end - decoder.start < 13 || (await read(decoder.start, 1))[0] !== 0x40)
    return;
  const config = await mp4Descriptor(read, { start: decoder.start + 13, end: decoder.end }, 5);
  if (config && config.end - config.start >= 2) {
    const objectType = (await read(config.start, 1))[0] >> 3;
    if ([1, 2, 3, 4, 5, 17, 23, 29].includes(objectType)) return 'AAC';
  }
}

async function mp4FrameRate(read: Read, table: Span, header?: Span) {
  if (!header || header.end - header.start < 16) return;
  const version = (await read(header.start, 1))[0];
  const offset = version === 0 ? 12 : 20;
  if (version > 1 || header.start + offset + 4 > header.end) return;
  const timing = await mp4Child(read, table, 'stts');
  if (!timing || timing.end - timing.start !== 16) return;
  const entries = await read(timing.start, 16);
  if (entries.readUInt32BE(0) !== 0 || entries.readUInt32BE(4) !== 1 || !entries.readUInt32BE(8))
    return;
  const interval = entries.readUInt32BE(12);
  const timescale = (await read(header.start + offset, 4)).readUInt32BE();
  if (interval && timescale) return timescale / interval;
}

async function mp4Sample(read: Read, table: Span) {
  const descriptions = await mp4Child(read, table, 'stsd');
  if (
    !descriptions ||
    descriptions.end - descriptions.start < 8 ||
    (await read(descriptions.start + 4, 4)).readUInt32BE() !== 1
  )
    return;
  for await (const sample of mp4Boxes(read, {
    start: descriptions.start + 8,
    end: descriptions.end,
  }))
    return sample;
}

async function mp4TrackMetadata(
  read: Read,
  kind: TrackKind,
  info?: Span,
  header?: Span,
  readDimensions = false,
): Promise<ContainerMetadata> {
  const table = info && (await mp4Child(read, info, 'stbl'));
  if (!table) return {};
  const sample = await mp4Sample(read, table);
  if (kind === 'video') {
    let width: number | undefined, height: number | undefined;
    if (readDimensions && sample && sample.end - sample.start >= 28) {
      const size = await read(sample.start + 24, 4);
      width = size.readUInt16BE(0) || undefined;
      height = size.readUInt16BE(2) || undefined;
    }
    return {
      width,
      height,
      videoCodec: sample && mp4VideoCodecs.get(sample.id),
      frameRate: await mp4FrameRate(read, table, header),
    };
  }
  if (!sample || sample.end - sample.start < 28) return {};
  const audio = await read(sample.start, 28);
  const audioCodec = mp4AudioCodecs.get(sample.id);
  if (audio.readUInt16BE(8) !== 0) return { audioCodec };
  const sampleRate = audio.readUInt32BE(24) / 65536;
  return {
    audioCodec:
      sample.id === 'mp4a'
        ? await mp4Aac(read, { start: sample.start + 28, end: sample.end })
        : audioCodec,
    sampleRate: sampleRate || undefined,
  };
}

/** Unreadable optional track data does not invalidate the media probe. */
async function optionalMetadata(read: () => Promise<ContainerMetadata>, active: () => boolean) {
  try {
    return await read();
  } catch (error) {
    if (!active()) throw error;
    return {};
  }
}

async function quickTimeMovieDuration(read: Read, movie: Span): Promise<ContainerMetadata> {
  const header = await mp4Child(read, movie, 'mvhd');
  if (!header || header.end - header.start < 20) return {};
  const version = (await read(header.start, 1))[0];
  const offset = version === 0 ? 12 : 20;
  const length = version === 0 ? 8 : 12;
  if (version > 1 || header.start + offset + length > header.end) return {};
  const bytes = await read(header.start + offset, length);
  const scale = bytes.readUInt32BE();
  const ticks = version === 0 ? bytes.readUInt32BE(4) : Number(bytes.readBigUInt64BE(4));
  if (!scale || !ticks || !Number.isSafeInteger(ticks) || (version === 0 && ticks === 0xffffffff))
    return {};
  return { duration: (ticks / scale) * 1000 };
}

async function mp4Tracks(
  read: Read,
  file: Span,
  metadata: boolean,
  active: () => boolean,
  quicktime: boolean,
): Promise<Tracks> {
  let fileType = false;
  const tracks = emptyTracks();
  for await (const box of mp4Boxes(read, file)) {
    if (box.id === 'ftyp') fileType = box.end - box.start >= 8;
    if (box.id !== 'moov') continue;
    if (metadata && quicktime)
      Object.assign(
        tracks.metadata,
        await optionalMetadata(() => quickTimeMovieDuration(read, box), active),
      );
    for await (const track of mp4Boxes(read, box)) {
      if (track.id !== 'trak') continue;
      for await (const media of mp4Boxes(read, track)) {
        if (media.id !== 'mdia') continue;
        let kind: TrackKind | undefined;
        let info: Span | undefined, header: Span | undefined;
        for await (const field of mp4Boxes(read, media)) {
          if (field.id === 'mdhd') header = field;
          if (field.id === 'minf') info = field;
          if (field.id !== 'hdlr') continue;
          if (field.end - field.start < 12) invalid();
          const type = (await read(field.start + 8, 4)).toString('latin1');
          if (type === 'vide') kind = 'video';
          if (type === 'soun') kind = 'audio';
        }
        if (kind && !tracks[kind]) {
          tracks[kind] = true;
          if (metadata) {
            const trackKind = kind;
            Object.assign(
              tracks.metadata,
              await optionalMetadata(
                () => mp4TrackMetadata(read, trackKind, info, header, quicktime),
                active,
              ),
            );
          }
        }
      }
    }
    if (fileType || quicktime) return tracks;
  }
  if (!fileType) invalid();
  return tracks;
}

function vintWidth(first: number) {
  if (!first) invalid();
  return Math.clz32(first) - 23;
}

async function* webmElements(read: Read, { start, end }: Span, stopAtCluster = false) {
  for (let offset = start; offset < end;) {
    const header = await read(offset, Math.min(end - offset, 12));
    const idWidth = vintWidth(header[0]);
    if (idWidth > 4 || header.length <= idWidth) invalid();
    const id = header.readUIntBE(0, idWidth);
    if (stopAtCluster && id === 0x1f43b675) return;
    const sizeWidth = vintWidth(header[idWidth]);
    const headerSize = idWidth + sizeWidth;
    if (header.length < headerSize) invalid();
    const sizeBytes = header.subarray(idWidth, headerSize);
    const mask = 0xff >> sizeWidth;
    let size = BigInt(sizeBytes[0] & mask);
    for (const byte of sizeBytes.subarray(1)) size = (size << 8n) + BigInt(byte);
    const data = offset + headerSize;
    const unknown = size === (1n << BigInt(sizeWidth * 7)) - 1n;
    // WebM permits an unknown Segment size, including files recorded before finalization.
    if (unknown ? id !== 0x18538067 : size > BigInt(end - data)) invalid();
    const next = unknown ? end : data + Number(size);
    yield { id, start: data, end: next };
    offset = next;
  }
}

const webmVideoCodecs = new Map([
  ['V_VP8', 'VP8'],
  ['V_VP9', 'VP9'],
  ['V_AV1', 'AV1'],
  ['V_MPEG4/ISO/AVC', 'H.264'],
  ['V_MPEGH/ISO/HEVC', 'HEVC'],
  ['V_MPEG2', 'MPEG-2'],
]);
const webmAudioCodecs = new Map([
  ['A_OPUS', 'Opus'],
  ['A_VORBIS', 'Vorbis'],
  ['A_AAC', 'AAC'],
  ['A_FLAC', 'FLAC'],
  ['A_MPEG/L3', 'MP3'],
  ['A_AC3', 'AC-3'],
  ['A_EAC3', 'E-AC-3'],
  ['A_PCM/INT/LIT', 'PCM'],
  ['A_PCM/INT/BIG', 'PCM'],
  ['A_PCM/FLOAT/IEEE', 'PCM'],
]);
type WebmTrackFields = { codec?: Span; duration?: Span; audio?: Span; video?: Span };

async function ebmlUnsigned(read: Read, field: Span) {
  const size = field.end - field.start;
  if (!size || size > 8) return;
  const value = Number(BigInt('0x' + (await read(field.start, size)).toString('hex')));
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

async function ebmlPositiveFloat(read: Read, field: Span) {
  const size = field.end - field.start;
  if (size !== 4 && size !== 8) return;
  const bytes = await read(field.start, size);
  const value = size === 4 ? bytes.readFloatBE() : bytes.readDoubleBE();
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

async function matroskaDuration(read: Read, info: Span): Promise<ContainerMetadata> {
  let scale = 1_000_000;
  let ticks: number | undefined;
  for await (const field of webmElements(read, info)) {
    if (field.id === 0x2ad7b1) scale = (await ebmlUnsigned(read, field)) ?? 0;
    if (field.id === 0x4489) ticks = await ebmlPositiveFloat(read, field);
  }
  if (!scale || !ticks) return {};
  const duration = (ticks * scale) / 1e6;
  return { duration: Number.isFinite(duration) ? duration : undefined };
}

async function webmTrackMetadata(
  read: Read,
  kind: TrackKind,
  { codec, duration, audio, video }: WebmTrackFields,
): Promise<ContainerMetadata> {
  const id =
    codec && codec.end - codec.start <= 32
      ? (await read(codec.start, codec.end - codec.start)).toString('latin1')
      : '';
  if (kind === 'video') {
    const ns = duration && (await ebmlUnsigned(read, duration));
    let width: number | undefined, height: number | undefined;
    if (video)
      for await (const field of webmElements(read, video)) {
        if (field.id === 0xb0) width = await ebmlUnsigned(read, field);
        if (field.id === 0xba) height = await ebmlUnsigned(read, field);
      }
    return {
      width,
      height,
      videoCodec: webmVideoCodecs.get(id),
      frameRate: ns ? 1e9 / ns : undefined,
    };
  }
  let sampleRate: number | undefined, outputSampleRate: number | undefined;
  if (audio) {
    for await (const field of webmElements(read, audio)) {
      if (field.id !== 0xb5 && field.id !== 0x78b5) continue;
      const hz = await ebmlPositiveFloat(read, field);
      if (hz === undefined) continue;
      if (field.id === 0xb5) sampleRate = hz;
      else outputSampleRate = hz;
    }
  }
  return { audioCodec: webmAudioCodecs.get(id), sampleRate: outputSampleRate ?? sampleRate };
}

async function webmTracks(
  read: Read,
  file: Span,
  metadata: boolean,
  active: () => boolean,
  container: 'webm' | 'matroska',
): Promise<Tracks> {
  let verified = false;
  for await (const section of webmElements(read, file)) {
    if (section.id === 0x1a45dfa3) {
      for await (const field of webmElements(read, section)) {
        if (field.id === 0x4282 && field.end - field.start === container.length)
          verified = (await read(field.start, container.length)).toString('ascii') === container;
      }
    }
    if (section.id !== 0x18538067) continue;
    if (!verified) invalid();
    const tracks = emptyTracks();
    let infoSeen = false;
    let tracksSeen = false;
    for await (const element of webmElements(read, section, container === 'matroska')) {
      if (element.id === 0x1549a966 && metadata && container === 'matroska') {
        Object.assign(
          tracks.metadata,
          await optionalMetadata(() => matroskaDuration(read, element), active),
        );
        infoSeen = true;
        if (tracksSeen) return tracks;
      }
      if (element.id !== 0x1654ae6b) continue;
      for await (const track of webmElements(read, element)) {
        if (track.id !== 0xae) continue;
        let kind: TrackKind | undefined;
        const fields: WebmTrackFields = {};
        for await (const field of webmElements(read, track)) {
          if (field.id === 0x86) fields.codec = field;
          if (field.id === 0x23e383) fields.duration = field;
          if (field.id === 0xe1) fields.audio = field;
          if (field.id === 0xe0 && container === 'matroska') fields.video = field;
          if (field.id !== 0x83) continue;
          const size = field.end - field.start;
          if (!size || size > 8) invalid();
          const bytes = await read(field.start, size);
          if (bytes.subarray(0, -1).some((byte) => byte !== 0)) continue;
          if (bytes.at(-1) === 1) kind = 'video';
          if (bytes.at(-1) === 2) kind = 'audio';
        }
        if (kind && !tracks[kind]) {
          tracks[kind] = true;
          if (metadata) {
            const trackKind = kind;
            Object.assign(
              tracks.metadata,
              await optionalMetadata(() => webmTrackMetadata(read, trackKind, fields), active),
            );
          }
        }
      }
      if (container === 'webm' || !metadata || infoSeen) return tracks;
      tracksSeen = true;
    }
    if (tracksSeen) return tracks;
  }
  return invalid();
}

async function inspect(handle: FileHandle, name: string, active: () => boolean, metadata = false) {
  const container = spaceVideoFormat(name)?.container;
  if (!container) return invalid();
  const { size } = await handle.stat();
  const read: Read = async (offset, length) => {
    if (!active()) throw Error('PAGE_CLOSED');
    const bytes = Buffer.alloc(length);
    if ((await handle.read(bytes, 0, length, offset)).bytesRead !== length) invalid();
    return bytes;
  };
  const file = { start: 0, end: size };
  return container === 'webm' || container === 'matroska'
    ? webmTracks(read, file, metadata, active, container)
    : mp4Tracks(read, file, metadata, active, container === 'quicktime');
}

export async function readSpaceVideoHeader(
  files: SpaceFiles,
  entry: SpaceEntry,
  active = () => true,
) {
  const file = await files.verify(entry);
  await files.resolve(entry);
  const handle = await fs.open(file, 'r');
  try {
    await files.verify(entry, false, handle);
    const tracks = await inspect(handle, entry.name, active, true);
    if (!tracks.video && !tracks.audio) invalid();
    await files.verify(entry, false, handle);
    return tracks;
  } finally {
    await handle.close();
  }
}

export async function openSpaceVideo(
  files: SpaceFiles,
  entry: SpaceEntry,
  active: () => boolean,
  metadataSources?: ImageFileSources,
) {
  const mime = spaceVideoFormat(entry.name)?.previewMime;
  if (!mime) throw Error('UNSUPPORTED_PREVIEW');
  const file = await files.verify(entry);
  await files.resolve(entry);
  let tracks = emptyTracks();
  const source = await (metadataSources ?? originalImageSources).open(
    file,
    mime,
    undefined,
    active,
    async (handle) => {
      await files.verify(entry, false, handle);
      tracks = await inspect(handle, entry.name, active, !!metadataSources);
      if (!tracks.video && !tracks.audio) throw Error('UNSUPPORTED_PREVIEW');
      await files.verify(entry, false, handle);
    },
  );
  return { ...source, hasAudio: tracks.audio, hasVideo: tracks.video, metadata: tracks.metadata };
}
