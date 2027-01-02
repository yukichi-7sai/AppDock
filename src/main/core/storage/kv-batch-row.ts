import { createHash } from 'node:crypto';

export type BatchRow = { revision: string | null; json: string };
export type BatchWrite = BatchRow & { key: string; expected: string };

export function rowDigest(row: BatchRow | undefined): string {
  return row
    ? createHash('sha256')
        .update(JSON.stringify([row.revision, row.json]))
        .digest('base64url')
    : '-';
}
