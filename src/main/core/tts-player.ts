import { audioPlayback } from './audio-service';
export function playTtsWave(
  bytes: Buffer,
  duration: number,
  signal: AbortSignal,
  beforePlay?: () => void,
  onStarted?: () => void,
): Promise<void> {
  return audioPlayback.play({
    kind: 'speech',
    bytes,
    signal,
    beforePlay,
    onStarted,
    playbackTimeoutMs: null,
  });
}
