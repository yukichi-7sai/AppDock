import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { parentPort } from 'node:worker_threads';

type Request = { id: number; file: string; format?: 'text' | 'sha256' };
parentPort!.on('message', ({ id, file, format }: Request) => {
  try {
    // Open, read and close in this thread. A synchronous save on the main thread
    // must not prevent the reader from releasing a Windows replacement lock.
    if (format === 'sha256') {
      // Gesture files may have been replaced while this request waited in the queue.
      const directory = path.dirname(file);
      if (!fs.lstatSync(path.dirname(directory)).isDirectory() ||
          !fs.lstatSync(directory).isDirectory() || !fs.lstatSync(file).isFile())
        throw Error('Invalid gesture file');
    }
    const fd = fs.openSync(file, 'r');
    let text: string;
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile()) throw Error('Invalid observed file');
      // Read a snapshot plus one byte to detect concurrent growth. The observer
      // rechecks identity and metadata before publishing the complete value.
      const bytes = Buffer.alloc(stat.size + 1);
      let length = 0;
      while (length < bytes.length) {
        const count = fs.readSync(
          fd,
          bytes,
          length,
          Math.min(64 * 1024, bytes.length - length),
          null,
        );
        if (!count) break;
        length += count;
      }
      if (length === bytes.length) throw Error('Observed file changed while reading');
      text = format === 'sha256'
        ? createHash('sha256').update(bytes.subarray(0, length)).digest('hex')
        : bytes.toString('utf8', 0, length);
    } finally {
      fs.closeSync(fd);
    }
    parentPort!.postMessage({ id, text });
  } catch (error) {
    const e = error as NodeJS.ErrnoException;
    parentPort!.postMessage({ id, error: { message: e.message, code: e.code } });
  }
});
