import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { atomicWrite } from '../settings/settings';
import { jsonObject, validateJson } from '../../../shared/custom-commands';
import { ProviderError } from '../../../shared/providers';
import { hostText } from '../../../shared/i18n';

export type ProviderJobState =
  'running' | 'succeeded' | 'tool-error' | 'failed' | 'cancelled' | 'outcome-unknown';
export interface ProviderJobMetadata {
  jobId: string;
  state: ProviderJobState;
  createdAt: number;
  finishedAt?: number;
  serverId: string;
  toolName: string;
  effectVerified: false;
  error?: { code: string; message: string };
}
interface RecordFile {
  version: 1;
  metadata: ProviderJobMetadata;
  sent: boolean;
  resultHash?: string;
  retired?: boolean;
}

const uuid = (v: string) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const hash = (v: string) => createHash('sha256').update(v).digest('hex');
/** Host-owned recovery records; authorization handles never reach disk. */
export class ProviderJobs {
  private owners = new Map<string, { owner: string; generation: string; authorization: string }>();
  private unsaved = new Map<string, unknown>();
  private exported = new Set<string>();
  constructor(
    readonly root: string,
    private encryption: import('../../platform/contracts').CredentialCipher,
  ) {}
  private folder(provider: string, jobId: string) {
    if (!/^[a-z0-9][a-z0-9.-]{0,100}$/.test(provider) || !uuid(jobId))
      throw new ProviderError('INVALID_ARGUMENT', hostText('services.providers.invalidJob'));
    const folder = path.join(this.root, provider, jobId);
    for (const part of [this.root, path.dirname(folder), folder])
      if (fs.existsSync(part) && fs.lstatSync(part).isSymbolicLink())
        throw new ProviderError('INVALID_ARGUMENT', hostText('services.providers.invalidJob'));
    return folder;
  }
  private read(provider: string, jobId: string): RecordFile {
    const file = this.file(provider, jobId, 'manifest.json');
    const record: RecordFile = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (
      record.version !== 1 ||
      record.metadata?.jobId !== jobId ||
      !['running', 'succeeded', 'tool-error', 'failed', 'cancelled', 'outcome-unknown'].includes(
        record.metadata.state,
      ) ||
      typeof record.sent !== 'boolean' ||
      !uuid(record.metadata.serverId) ||
      typeof record.metadata.toolName !== 'string' ||
      !record.metadata.toolName ||
      !Number.isFinite(record.metadata.createdAt) ||
      record.metadata.effectVerified !== false ||
      (record.resultHash !== undefined && !/^[a-f0-9]{64}$/.test(record.resultHash)) ||
      (record.retired !== undefined && typeof record.retired !== 'boolean')
    )
      throw new ProviderError('CONFIGURATION_REQUIRED', hostText('services.providers.invalidJob'));
    return record;
  }
  private write(provider: string, record: RecordFile) {
    atomicWrite(
      this.file(provider, record.metadata.jobId, 'manifest.json'),
      JSON.stringify(record),
    );
  }
  private file(provider: string, jobId: string, name: 'manifest.json' | 'result.dat') {
    const file = path.join(this.folder(provider, jobId), name);
    if (fs.existsSync(file) && fs.lstatSync(file).isSymbolicLink())
      throw new ProviderError('CONFIGURATION_REQUIRED', hostText('services.providers.invalidJob'));
    return file;
  }
  pending() {
    return [...this.unsaved.keys()]
      .filter((key) => !this.exported.has(key))
      .map((key) => {
        const split = key.indexOf('/');
        return { provider: key.slice(0, split), jobId: key.slice(split + 1) };
      });
  }
  confirmExport(provider: string, jobId: string) {
    this.exported.add(provider + '/' + jobId);
  }
  async create(
    provider: string,
    generation: string,
    authorization: string,
    owner: string,
    input: { serverId: string; toolName: string },
    check?: () => void,
  ) {
    if (!uuid(input.serverId) || typeof input.toolName !== 'string' || !input.toolName)
      throw new ProviderError('INVALID_ARGUMENT', hostText('services.providers.invalidJob'));
    // Fail before sending when the platform cannot protect received results.
    await this.encryption.encrypt('');
    check?.();
    const jobId = randomUUID();
    const metadata: ProviderJobMetadata = {
      jobId,
      serverId: input.serverId,
      toolName: input.toolName,
      state: 'running',
      createdAt: Date.now(),
      effectVerified: false,
    };
    this.write(provider, { version: 1, metadata, sent: false });
    this.owners.set(provider + '/' + jobId, { generation, authorization, owner });
    return structuredClone(metadata);
  }
  assertOwner(provider: string, generation: string, jobId: string, owner: string) {
    const identity = this.owners.get(provider + '/' + jobId);
    if (!identity || identity.generation !== generation || identity.owner !== owner)
      throw new ProviderError('NOT_FOUND', hostText('services.providers.jobMissing'));
    return identity;
  }
  assertAuthorization(provider: string, generation: string, jobId: string, authorization: string) {
    const identity = this.owners.get(provider + '/' + jobId);
    if (!identity || identity.generation !== generation || identity.authorization !== authorization)
      throw new ProviderError('NOT_FOUND', hostText('services.providers.jobMissing'));
    return identity;
  }
  sent(provider: string, jobId: string) {
    const record = this.read(provider, jobId);
    if (record.metadata.state !== 'running' || record.retired)
      throw new ProviderError('NOT_FOUND', hostText('services.providers.jobMissing'));
    this.write(provider, { ...record, sent: true });
  }
  async retain(provider: string, jobId: string, result: unknown) {
    validateJson(result);
    const record = this.read(provider, jobId);
    if (record.retired)
      throw new ProviderError('NOT_FOUND', hostText('services.providers.jobMissing'));
    const key = provider + '/' + jobId;
    this.exported.delete(key);
    this.unsaved.set(key, structuredClone(result));
    const text = JSON.stringify(result);
    const sealed = await this.encryption.encrypt(text);
    // A stop, retry or retirement may have completed during encryption.
    const latest = this.read(provider, jobId);
    if (latest.retired || !this.unsaved.has(key) || JSON.stringify(this.unsaved.get(key)) !== text)
      return;
    atomicWrite(this.file(provider, jobId, 'result.dat'), sealed);
    this.write(provider, { ...latest, resultHash: hash(text) });
    this.unsaved.delete(key);
  }
  finish(
    provider: string,
    jobId: string,
    state: ProviderJobState,
    error?: { code: string; message: string },
  ) {
    const record = this.read(provider, jobId);
    if (
      record.retired ||
      !['succeeded', 'tool-error', 'failed', 'cancelled', 'outcome-unknown'].includes(state)
    )
      throw new ProviderError('INVALID_ARGUMENT', hostText('services.providers.invalidJob'));
    if (record.metadata.state !== 'running') return structuredClone(record.metadata);
    if (['succeeded', 'tool-error'].includes(state) && !record.resultHash)
      throw new ProviderError('SAVE_FAILED', hostText('services.providers.resultNotSaved'));
    if (
      error &&
      (!jsonObject(error) || typeof error.code !== 'string' || typeof error.message !== 'string')
    )
      throw new ProviderError('INVALID_ARGUMENT', hostText('services.providers.invalidJob'));
    record.metadata = {
      ...record.metadata,
      state,
      finishedAt: Date.now(),
      ...(error ? { error } : {}),
    };
    this.write(provider, record);
    return structuredClone(record.metadata);
  }
  async result(provider: string, jobId: string) {
    const key = provider + '/' + jobId;
    if (this.unsaved.has(key)) return structuredClone(this.unsaved.get(key));
    const record = this.read(provider, jobId);
    if (record.retired)
      throw new ProviderError('NOT_FOUND', hostText('services.providers.jobMissing'));
    if (!record.resultHash) return undefined;
    const text = await this.encryption.decrypt(
      fs.readFileSync(this.file(provider, jobId, 'result.dat'), 'utf8'),
    );
    const current = this.read(provider, jobId);
    if (current.retired)
      throw new ProviderError('NOT_FOUND', hostText('services.providers.jobMissing'));
    if (hash(text) !== record.resultHash || current.resultHash !== record.resultHash)
      throw new ProviderError('CONFIGURATION_REQUIRED', hostText('services.providers.invalidJob'));
    const value: unknown = JSON.parse(text);
    validateJson(value);
    return value;
  }
  async retry(provider: string, jobId: string) {
    const key = provider + '/' + jobId;
    if (this.unsaved.has(key)) await this.retain(provider, jobId, this.unsaved.get(key));
  }
  list(provider: string) {
    // Validate the provider even when its directory does not exist.
    this.folder(provider, '00000000-0000-0000-0000-000000000000');
    const directory = path.join(this.root, provider);
    if (!fs.existsSync(directory)) return [];
    return fs
      .readdirSync(directory)
      .filter(uuid)
      .flatMap((id) => {
        try {
          const record = this.read(provider, id);
          return record.retired
            ? []
            : [
                {
                  ...record.metadata,
                  retained: !!record.resultHash,
                  saveRequired: this.unsaved.has(provider + '/' + id),
                },
              ];
        } catch {
          return [
            {
              jobId: id,
              serverId: '',
              toolName: '',
              state: 'failed' as const,
              createdAt: 0,
              effectVerified: false as const,
              error: {
                code: 'CONFIGURATION_REQUIRED',
                message: hostText('services.providers.invalidJob'),
              },
              retained: false,
              saveRequired: this.unsaved.has(provider + '/' + id),
            },
          ];
        }
      });
  }
  async recover(provider: string) {
    this.folder(provider, '00000000-0000-0000-0000-000000000000');
    const directory = path.join(this.root, provider);
    if (!fs.existsSync(directory)) return [];
    const ids = fs.readdirSync(directory).filter(uuid);
    for (const jobId of ids) {
      try {
        const record = this.read(provider, jobId),
          file = this.file(provider, jobId, 'result.dat');
        if (record.retired) {
          if (fs.existsSync(file)) fs.unlinkSync(file);
          continue;
        }
        // A complete encrypted result can precede its manifest update during an interrupted save.
        if (!record.resultHash && fs.existsSync(file)) {
          const text = await this.encryption.decrypt(fs.readFileSync(file, 'utf8'));
          validateJson(JSON.parse(text));
          const latest = this.read(provider, jobId);
          if (!latest.retired && !latest.resultHash)
            this.write(provider, { ...latest, resultHash: hash(text) });
        }
      } catch {
        /* Preserve damaged records and show their individual recovery error. */
      }
    }
    const recovering = new Set(ids);
    for (const item of this.list(provider)) {
      if (!recovering.has(item.jobId)) continue;
      if (item.error?.code === 'CONFIGURATION_REQUIRED') continue;
      try {
        const record = this.read(provider, item.jobId);
        if (record.metadata.state !== 'running') continue;
        // Receipt alone cannot prove the provider finished validating the response.
        this.finish(
          provider,
          item.jobId,
          record.sent || record.resultHash ? 'outcome-unknown' : 'cancelled',
        );
      } catch {
        /* One damaged record must not prevent recovery of other jobs. */
      }
    }
    return this.list(provider);
  }
  retire(provider: string, jobId: string) {
    const record = this.read(provider, jobId);
    if (record.metadata.state === 'running')
      throw new ProviderError('BUSY', hostText('services.providers.jobRunning'));
    this.write(provider, { ...record, retired: true });
    const file = this.file(provider, jobId, 'result.dat');
    if (fs.existsSync(file)) fs.unlinkSync(file);
    const key = provider + '/' + jobId;
    this.unsaved.delete(key);
    this.exported.delete(key);
    this.owners.delete(key);
  }
  stop(provider: string, generation: string) {
    // Keep delivery identities for a response already in flight; broker revocation
    // still prevents API access and all further network sends from this generation.
    return this.recover(provider);
  }
}
