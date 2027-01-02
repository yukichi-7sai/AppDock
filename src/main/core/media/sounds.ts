import { hostText } from '../../../shared/i18n';
import fs from 'node:fs/promises';
import path from 'node:path';
import { audioPlayback } from './audio-service';
import { playAudioWave } from './audio-player';
import { NotificationSounds } from '../notifications/notification-sounds';
import { type AppletAudioKind, validLocalAudioPath } from '../../../shared/audio-formats';
import { sameDirectoryPath } from '../storage/asset-directories';
import { inspectSoundFile } from './sound-file';
import { fileHash } from '../storage/file-content';
const windowsOnly = process.platform === 'win32';
async function assertLocalSoundFile(file: string) {
  const stat = await fs.lstat(file);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    !sameDirectoryPath(await fs.realpath(file), file)
  )
    throw Error(hostText('services.registeredImages.redirectedDirectory'));
}
export const notificationSounds = new NotificationSounds({
  concurrent: () => audioPlayback.notificationMode === 'overlay',
  read: readSound,
  play: (bytes, signal, beforePlay) =>
    audioPlayback.play({
      kind: 'notification',
      ...(Buffer.isBuffer(bytes) ? { bytes } : bytes),
      signal,
      beforePlay,
      playbackTimeoutMs: null,
    }),
});
export async function readSound(file: string) {
  if (!path.isAbsolute(file) || !validLocalAudioPath(file, windowsOnly))
    throw Error(hostText('services.sounds.absoluteWavPath'));
  await assertLocalSoundFile(file);
  const hash = await fileHash(file);
  await inspectSoundFile(file);
  if ((await fileHash(file)) !== hash) throw Error(hostText('services.registeredImages.changed'));
  return { file, hash };
}
export async function readWave(file: string): Promise<Buffer> {
  if (
    !path.isAbsolute(file) ||
    !validLocalAudioPath(file, windowsOnly) ||
    path.extname(file).toLowerCase() !== '.wav'
  )
    throw new Error(hostText('services.sounds.absoluteWavPath'));
  await assertLocalSoundFile(file);
  const handle = await fs.open(file, 'r');
  let bytes: Buffer;
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error('Invalid audio file');
    bytes = await handle.readFile();
  } finally {
    await handle.close();
  }
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE')
    throw new Error('Invalid WAV');
  return bytes;
}
/** Short notifications only. Empty selection is silent; no system beep fallback. */
export function queueSound(
  file: string,
  alive: () => boolean,
  failed: () => void,
  signal?: AbortSignal,
  kind: AppletAudioKind = 'notification',
): void {
  if (!file) return;
  if (!path.isAbsolute(file) || !validLocalAudioPath(file, windowsOnly))
    throw new Error(hostText('services.sounds.absoluteWavPath'));
  if (kind === 'notification') {
    notificationSounds.enqueue(file, alive, failed, signal);
    return;
  }
  if (!alive()) return;
  void audioPlayback
    .playInQueue(async (playSignal) => {
      if (!alive()) return;
      const saved = await readSound(file);
      if (!alive() || playSignal.aborted) return;
      await playAudioWave({ ...saved, signal: playSignal, playbackTimeoutMs: null });
    }, signal)
    .catch(() => {
      if (alive() && !signal?.aborted) failed();
    });
}
