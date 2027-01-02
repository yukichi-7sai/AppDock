import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { safeDirectory } from '../../core/storage/asset-directories';
import { AutomationError } from '../../core/automation/appdock-api';
import { hostText } from '../../../shared/i18n';
import { aiString } from '../../../shared/ai';
import { textGenerationInput, type GenerationCreate } from '../../../shared/generation-api';
import {
  emptySpaceGenerationDraft,
  type SpaceGenerationDraft,
} from '../../../shared/space-generation';

export type GenerationOwner = { principal: string; session: string };
export type GenerationConsumer = GenerationOwner & {
  requestId: string;
  displayTitle?: string;
  fingerprint: string;
  retain: boolean;
  defaultPrompt: boolean;
};
export function generationArguments(value: GenerationCreate) {
  const { kind, input } = value;
  const allowed =
    kind === 'text'
      ? ['text', 'instructions', 'attachments', 'maxOutputTokens']
      : kind === 'image'
        ? ['text', 'options']
        : ['text', 'instructions'];
  if (
    Object.keys(input).some((key) => !allowed.includes(key)) ||
    !aiString(value.requestId) ||
    /[\r\n\t]/.test(value.requestId) ||
    (value.displayTitle !== undefined &&
      (!aiString(value.displayTitle) ||
        !value.displayTitle.trim() ||
        /[\r\n\t]/.test(value.displayTitle))) ||
    !aiString(input.text ?? '') ||
    ('instructions' in input && !aiString(input.instructions)) ||
    (kind !== 'text' && !input.text?.trim())
  )
    throw new AutomationError('INVALID_ARGUMENT', hostText('services.aiService.requestFormat'));
  const draft: SpaceGenerationDraft = emptySpaceGenerationDraft();
  if (value.kind === 'text') {
    const attachments = value.input.attachments ?? [];
    if (attachments.some(({ name, text }) => !aiString(name) || !name.trim() || !aiString(text)))
      throw new AutomationError('INVALID_ARGUMENT', hostText('services.aiService.requestFormat'));
    draft.text = value.input.instructions ?? '';
    draft.input = textGenerationInput(
      value.input.text ?? '',
      attachments.map(({ name, text }) => ({ name, text })),
    );
    draft.maxOutputTokens = value.input.maxOutputTokens;
  } else {
    draft.text = value.input.text;
    if (value.kind === 'image') draft.options = value.input.options;
    else draft.instructions = value.input.instructions;
  }
  const sorted = (_key: string, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item;
  const identity = [kind, value.connectionId ?? null, value.retain ?? false, input];
  if (value.displayTitle !== undefined) identity.push(value.displayTitle.trim());
  const fingerprint = createHash('sha256').update(JSON.stringify(identity, sorted)).digest('hex');
  return { draft, fingerprint };
}

/** Explicit binary reads produce disposable copies. The private directory contains only host-issued names. */
export class GenerationResultCache {
  private copies = new Map<string, { name: string; jobId: string; session: string }>();
  constructor(
    private root: string,
    private diagnostic: (error: unknown) => void,
  ) {
    if (!fs.existsSync(root)) return;
    try {
      for (const name of fs.readdirSync(safeDirectory(root, ''))) {
        if (!/^[a-f0-9-]{36}\.(?:png|jpg|webp|wav)$/.test(name)) continue;
        try {
          this.unlink(name);
        } catch (error) {
          diagnostic(error);
        }
      }
    } catch (error) {
      diagnostic(error);
    }
  }
  private unlink(name: string) {
    const file = path.join(safeDirectory(this.root, ''), name);
    if (fs.existsSync(file) && fs.lstatSync(file).isFile()) fs.unlinkSync(file);
  }
  materialize(session: string, jobId: string, resultId: string, ext: string, bytes: Buffer) {
    const directory = safeDirectory(this.root, '', true);
    const key = JSON.stringify([session, jobId, resultId]);
    const copy = this.copies.get(key);
    if (copy) {
      const file = path.join(directory, copy.name);
      if (fs.existsSync(file) && fs.lstatSync(file).isFile() && fs.readFileSync(file).equals(bytes))
        return file;
      this.unlink(copy.name);
    }
    const name = randomUUID() + ext;
    const file = path.join(directory, name);
    fs.writeFileSync(file, bytes, { flag: 'wx' });
    this.copies.set(key, { jobId, session, name });
    return file;
  }
  clear(matches: (jobId: string, session: string) => boolean, required = false) {
    for (const [key, copy] of this.copies)
      if (matches(copy.jobId, copy.session)) {
        try {
          this.unlink(copy.name);
          this.copies.delete(key);
        } catch (error) {
          this.diagnostic(error);
          if (required) throw error;
        }
      }
  }
}
