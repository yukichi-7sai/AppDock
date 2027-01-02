import { constants, renameSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  automaticGenerationName,
  generationFilename,
  validGenerationName,
} from '../../../shared/generation-filename';
import type { SpeechArchiveOptions } from '../../../shared/tts-sequences';
import { joinSpeechWaves } from './join-speech-waves';

export interface SpeechRecordingTarget extends SpeechArchiveOptions {
  space: string;
  server: string;
  createdAt: string;
  failed(error: unknown): void;
}

function serverFolder(name: string) {
  if (validGenerationName(name) && name.length <= 255) return name;
  // Different illegal names can have the same readable Windows spelling.
  const suffix = createHash('sha256').update(name).digest('hex').slice(0, 12);
  return generationFilename(automaticGenerationName(name), '.' + suffix, 0, true);
}
function timeStamp(value: string) {
  const d = new Date(value);
  const two = (n: number) => String(n).padStart(2, '0');
  const date = [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-');
  const time = [two(d.getHours()), two(d.getMinutes()), two(d.getSeconds())].join('-');
  return `${date} ${time}`;
}

/** While recording, the local spool also holds the originals for disk failure or interrupted writes. */
export class SpeechRecording {
  private played = new Map<number, string>();
  private failed = false;
  private pending = Promise.resolve();
  private date: string;
  private title: string;
  private partDigits: number;
  constructor(
    private target: SpeechRecordingTarget,
    private spool: string,
    segments: string[],
  ) {
    this.date = timeStamp(target.createdAt);
    this.title = automaticGenerationName(segments[0]);
    this.partDigits = segments.length > 1 ? Math.max(2, String(segments.length).length) : 0;
  }
  started(index: number, file: string) {
    if (this.played.has(index)) return;
    const name = 'played-' + String(index + 1).padStart(2, '0') + '.wav';
    const retained = path.join(this.spool, name);
    try {
      renameSync(file, retained);
      this.played.set(index, retained);
    } catch {
      // The complete source still exists. Keep it available under its original spool name.
      this.played.set(index, file);
    }
  }
  private report(error: unknown) {
    const first = !this.failed;
    this.failed = true;
    if (first) this.target.failed(error);
  }
  private async publish(file: string, stem: string) {
    const root = this.target.directory || this.target.space;
    if (!path.isAbsolute(root)) throw Error('INVALID_DIRECTORY');
    if (!this.target.directory) await fs.mkdir(root, { recursive: true });
    let directory = await fs.realpath(root);
    if (this.target.byServer) {
      const folder = path.join(directory, serverFolder(this.target.server));
      try {
        await fs.mkdir(folder);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
      if (
        !(await fs.lstat(folder)).isDirectory() ||
        path.relative(folder, await fs.realpath(folder)) !== ''
      )
        throw Error('INVALID_SERVER_DIRECTORY');
      directory = folder;
    }
    for (let serial = 0; ; serial++) {
      const destination = path.join(directory, generationFilename(stem, '.wav', serial, true));
      try {
        // Same-volume links publish complete bytes immediately. Windows also supports
        // archives on volumes without hard links or across network shares.
        try {
          await fs.link(file, destination);
        } catch (error) {
          if (
            ![
              'EXDEV',
              'EPERM',
              'EACCES',
              'ENOTSUP',
              'EOPNOTSUPP',
              'EINVAL',
              'EMLINK',
              'ENOSYS',
            ].includes((error as NodeJS.ErrnoException).code ?? '')
          )
            throw error;
          await fs.copyFile(file, destination, constants.COPYFILE_EXCL);
        }
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
  }
  finishPart(index: number) {
    const file = this.played.get(index);
    if (!file || this.target.combine) return;
    this.pending = this.pending
      .then(async () => {
        const part = this.partDigits ? String(index + 1).padStart(this.partDigits, '0') + ' ' : '';
        await this.publish(file, `${this.date} ${part}${this.title}`);
        await fs.unlink(file);
        this.played.delete(index);
      })
      .catch((error) => this.report(error));
  }
  async finish(): Promise<boolean> {
    await this.pending;
    if (this.target.combine && this.played.size) {
      try {
        const files = [...this.played.values()];
        let source = files[0];
        if (files.length > 1) {
          source = path.join(this.spool, 'combined.wav');
          const partial = source + '.partial';
          await joinSpeechWaves(files, partial);
          await fs.rename(partial, source);
        }
        await this.publish(source, `${this.date} ${this.title}`);
      } catch (error) {
        this.report(error);
      }
    }
    return !this.failed;
  }
  retainedFiles() {
    return new Set(this.played.values());
  }
}
