import fs from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { SpeechRecording, type SpeechRecordingTarget } from '../../core/media/speech-recording';
import type { TtsSequenceInput, TtsSequenceProgress } from '../../../shared/tts-sequences';

/** Runs within one TTS queue entry. Only complete validated WAVs enter the spool. */
export async function runTtsSequence(options: {
  plan: TtsSequenceInput;
  directory: string;
  recording?: SpeechRecordingTarget;
  signal: AbortSignal;
  progress: TtsSequenceProgress;
  enabled(): boolean;
  wake(listener: () => void): () => void;
  generate(text: string, signal: AbortSignal): Promise<{ bytes: Buffer; seconds: number }>;
  play(
    file: string,
    seconds: number,
    signal: AbortSignal,
    beforePlay: () => void,
    onStarted?: () => void,
  ): Promise<void>;
  changed(state?: 'generating' | 'waitingPlayback' | 'playing'): void;
}) {
  const { plan, signal, progress } = options;
  await fs.mkdir(options.directory, { recursive: true });
  const directory = await fs.mkdtemp(
    path.join(options.directory, options.recording ? 'recording-' : 'sequence-'),
  );
  const recording =
    options.recording && new SpeechRecording(options.recording, directory, plan.segments);
  const generation = new AbortController();
  let playback: AbortController | undefined,
    playing = false;
  const abortGeneration = () => {
    generation.abort();
    playback?.abort();
  };
  signal.addEventListener('abort', abortGeneration, { once: true });
  if (signal.aborted) generation.abort();
  let notify = () => {};
  const unsubscribe = options.wake(() => notify());
  const wake = () => notify();
  let firstReady: number | undefined, failure: unknown;
  const files: { file: string; seconds: number }[] = [];
  const wait = (milliseconds?: number) =>
    new Promise<void>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = () => {
        if (timer) clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        notify = () => {};
        resolve();
      };
      notify = finish;
      signal.addEventListener('abort', finish, { once: true });
      // Long user delays are elapsed with a monotonic clock, without timer overflow.
      if (milliseconds !== undefined)
        timer = setTimeout(finish, Math.min(2147483647, Math.max(1, milliseconds)));
      if (signal.aborted) finish();
    });
  const producer = (async () => {
    try {
      for (let i = 0; i < plan.segments.length && !generation.signal.aborted; i++) {
        progress.parts[i].generation = 'generating';
        options.changed();
        const audio = await options.generate(plan.segments[i], generation.signal);
        const receivedAt = performance.now();
        if (generation.signal.aborted) break;
        const file = path.join(directory, `${i}.wav`);
        await fs.writeFile(file, audio.bytes, { flag: 'wx' });
        if (firstReady === undefined) firstReady = receivedAt;
        files.push({ file, seconds: audio.seconds });
        progress.parts[i].generation = 'ready';
        progress.generated++;
        options.changed();
        wake();
      }
    } catch (error) {
      failure = error;
      if (!playing) playback?.abort();
      wake();
    }
  })();
  try {
    let started = false;
    for (let i = 0; i < plan.segments.length && !signal.aborted; i++) {
      while (!signal.aborted) {
        if (failure) throw failure;
        const policy = plan.startPolicy;
        const remaining =
          firstReady === undefined || policy.mode !== 'delay'
            ? undefined
            : Math.max(0, policy.seconds - (performance.now() - firstReady) / 1000) * 1000;
        const ready =
          started ||
          !options.enabled() ||
          (firstReady !== undefined &&
            (policy.mode === 'first' ||
              (policy.mode === 'delay' && remaining === 0) ||
              (policy.mode === 'count' &&
                progress.generated >= Math.min(policy.count, plan.segments.length)) ||
              (policy.mode === 'all' && progress.generated === plan.segments.length)));
        if (ready && files[i]) {
          started = true;
          break;
        }
        await wait(files[i] && !ready ? remaining : undefined);
      }
      if (signal.aborted) break;
      if (failure) throw failure;
      const audio = files[i];
      progress.parts[i].playback = 'waiting';
      options.changed('waitingPlayback');
      let played = false;
      playback = new AbortController();
      playing = false;
      if (signal.aborted) playback.abort();
      try {
        await options.play(
          audio.file,
          audio.seconds,
          playback.signal,
          () => {
            if (failure) throw failure;
            playing = true;
            played = true;
            progress.parts[i].playback = 'playing';
            options.changed('playing');
          },
          recording ? () => recording.started(i, audio.file) : undefined,
        );
      } finally {
        if (played) recording?.finishPart(i);
      }
      playing = false;
      playback = undefined;
      if (signal.aborted) break;
      progress.parts[i].playback = played ? 'completed' : 'skipped';
      progress.played++;
      if (!recording || !played) await fs.rm(audio.file);
      options.changed();
      // A generation failure waits for the already playing part, never starts another.
      if (failure) throw failure;
    }
    await producer;
    if (failure && !signal.aborted) throw failure;
  } finally {
    generation.abort();
    await producer;
    unsubscribe();
    signal.removeEventListener('abort', abortGeneration);
    if (!recording || (await recording.finish())) {
      await fs.rm(directory, { recursive: true, force: true });
    } else {
      const retained = recording.retainedFiles();
      for (const { file } of files) if (!retained.has(file)) await fs.rm(file, { force: true });
    }
  }
}
