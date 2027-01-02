import type { SettingAssetRef as AssetRef, AudioPreviewState } from '../../../shared/setting-assets';
import { hostText } from '../../../shared/i18n';
import { audioPlayback } from './audio-service';

/** Only manual previews are replaced; notification/TTS jobs retain their queue positions. */
export interface AudioPreviewFiles {
  readFile(
    ref: AssetRef,
    generation?: string,
    options?: { active?: () => boolean },
  ): Promise<{ file: string; hash: string }>;
  entry(ref: AssetRef): { durationMs?: number } | undefined;
}
export class AudioPreview {
  private active?: { owner: string; controller: AbortController; status: AudioPreviewState };
  error = '';
  private errorOwner?: string;
  constructor(
    private files: AudioPreviewFiles,
    private changed: () => void,
    private failed: () => void,
    private playAudio = audioPlayback.play.bind(audioPlayback),
    private timeout: (duration?: number) => number | null = () => null,
  ) {}
  snapshot(owner?: string) {
    return this.active && (!owner || owner === this.active.owner)
      ? { ...this.active.status }
      : undefined;
  }
  errorFor(owner: string) {
    return owner === this.errorOwner ? this.error : '';
  }
  async play(
    ref: AssetRef,
    owner: string,
    generation?: string,
    kind: 'general' | 'notification' = 'general',
  ) {
    this.stop();
    this.error = '';
    this.errorOwner = owner;
    const current = {
      owner,
      controller: new AbortController(),
      status: { file: ref.file, state: 'loading' as AudioPreviewState['state'] },
    };
    this.active = current;
    this.changed();
    const live = () => this.active === current && !current.controller.signal.aborted;
    try {
      const saved = await this.files.readFile(ref, generation, { active: live });
      if (!live()) return;
      current.status.state = 'waiting';
      this.changed();
      const duration = this.files.entry(ref)?.durationMs;
      void this.playAudio({
        kind,
        file: saved.file,
        hash: saved.hash,
        signal: current.controller.signal,
        playbackTimeoutMs: this.timeout(duration),
        beforePlay: () => {
          if (live()) {
            current.status.state = 'playing';
            this.changed();
          }
        },
      })
        .catch(() => {
          if (live()) {
            this.error = hostText('audio.playFailed');
            this.failed();
          }
        })
        .finally(() => {
          if (this.active === current) {
            this.active = undefined;
            this.changed();
          }
        });
    } catch (error) {
      if (!live()) return;
      this.active = undefined;
      this.error = hostText('audio.playFailed');
      this.changed();
      throw error;
    }
  }
  stop(owner?: string) {
    if (this.active && (!owner || owner === this.active.owner)) {
      this.active.controller.abort();
      this.active = undefined;
      this.changed();
    }
  }
}
