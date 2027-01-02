import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

/** Windows readers can briefly deny replacement. Retry only the already-flushed file,
 * checking for intervening writers before each attempt. After 150 ms of backoff,
 * return the failure to the caller instead of freezing the main thread indefinitely.
 * This is not a lifetime limit for the data; the caller retains recovery data. */
export function atomicReplaceSync(source: string, target: string, check: () => void) {
  for (let attempt = 0; ; attempt++) {
    check();
    try {
      fs.renameSync(source, target);
      return;
    } catch (error) {
      if (
        process.platform !== 'win32' ||
        attempt >= 3 ||
        !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')
      )
        throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * (attempt + 1));
    }
  }
}

/** Write exclusively to a sibling temp file, flush to disk, atomically replace, and clean up without masking primary errors. */
export function atomicWriteFileSync(
  file: string,
  data: string | Uint8Array,
  check: () => void = () => {},
) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  let replaced = false;
  try {
    fs.writeFileSync(tmp, data, { encoding: 'utf8', flag: 'wx', mode: 0o600, flush: true });
    atomicReplaceSync(tmp, file, check);
    replaced = true;
  } finally {
    if (!replaced) {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        /* Preserve the primary write or conflict error rather than masking it during temp cleanup. */
      }
    }
  }
}
