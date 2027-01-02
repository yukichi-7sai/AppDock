import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv-provider.js';
import {
  generationAdapterSchemas,
  generationPresetEnvelopeSchema,
  type GenerationAdapterSchema,
} from '../../../shared/generation-adapters';
import { generationPath, generationPathsOverlap } from '../../../shared/generation-json';
import type { GenerationPresetDefinition } from '../../../shared/generation-presets';

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const id = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[a-z0-9][a-z0-9._-]*$/.test(value) &&
  !['constructor', 'prototype', '__proto__'].includes(value);
function jsonValue(value: unknown): boolean {
  if (Array.isArray(value)) return value.every(jsonValue);
  if (object(value))
    return Object.entries(value).every(
      ([key, child]) =>
        !['constructor', 'prototype', '__proto__'].includes(key) && jsonValue(child),
    );
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}
function speechFields(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  const keys = new Set<string>();
  return value.every((field) => {
    if (
      !object(field) ||
      Object.keys(field).some(
        (key) =>
          ![
            'key',
            'type',
            'label',
            'labelKey',
            'description',
            'descriptionKey',
            'options',
            'minimum',
            'maximum',
          ].includes(key),
      ) ||
      typeof field.key !== 'string' ||
      ![
        'text',
        'textarea',
        'integer',
        'number',
        'boolean',
        'select',
        'string-list',
        'json',
      ].includes(String(field.type)) ||
      [...keys].some((key) => generationPathsOverlap(key, field.key as string)) ||
      typeof field.label !== 'string' ||
      !field.label.trim() ||
      ['labelKey', 'description', 'descriptionKey'].some(
        (key) => field[key] !== undefined && typeof field[key] !== 'string',
      )
    )
      return false;
    try {
      generationPath(field.key);
    } catch {
      return false;
    }
    if ((field.type === 'select') !== (field.options !== undefined)) return false;
    if (
      Array.isArray(field.options) &&
      new Set(
        field.options.map((option: unknown) => (object(option) ? option.value : undefined)),
      ).size !== field.options.length
    )
      return false;
    if (
      (field.minimum !== undefined || field.maximum !== undefined) &&
      !['number', 'integer'].includes(String(field.type))
    )
      return false;
    if (
      typeof field.minimum === 'number' &&
      typeof field.maximum === 'number' &&
      field.minimum > field.maximum
    )
      return false;
    keys.add(field.key);
    return true;
  });
}
export function createGenerationPresetParser(
  adapters: GenerationAdapterSchema[] = generationAdapterSchemas,
) {
  const validator = new AjvJsonSchemaValidator();
  const envelope = validator.getValidator(generationPresetEnvelopeSchema);
  const registry = new Map(
    adapters.map((adapter) => [
      adapter.id,
      {
        ...adapter,
        validate: validator.getValidator(adapter.configSchema),
      },
    ]),
  );
  if (registry.size !== adapters.length) throw Error('Duplicate generation adapter');
  return (value: unknown): GenerationPresetDefinition => {
    if (!object(value) || !envelope(value).valid || !jsonValue(value) || !id(value.id))
      throw Error('Invalid generation preset definition');
    const selection = value.adapter as {
      id: string;
      schemaVersion: number;
      config: Record<string, unknown>;
    };
    const adapter = registry.get(selection.id);
    if (
      !adapter ||
      adapter.kind !== value.kind ||
      adapter.schemaVersion !== selection.schemaVersion ||
      !adapter.validate(selection.config).valid
    )
      throw Error('Unsupported generation adapter or invalid config');
    const projected = adapter.project(selection.config);
    if (projected.speechFields !== undefined && !speechFields(projected.speechFields))
      throw Error('Invalid preset fields');
    if (projected.fields !== undefined && !speechFields(projected.fields))
      throw Error('Invalid preset fields');
    return structuredClone({
      ...value,
      protocol: adapter.id,
      ...projected,
    }) as unknown as GenerationPresetDefinition;
  };
}
export const parseGenerationPreset = createGenerationPresetParser();
// Formerly shipped filenames. Both the replacement's ID and the unmodified old content must
// match before removing anything from an updated installation.
const renamedPresets = [
  {
    kind: 'text',
    id: 'custom',
    old: 'custom.json',
    current: 'openai-chat-completions-compatible.json',
    sha256: '8b561c4f202fe34be5777165b307a5a1d5e8c2d42f6dbd1e879cef1a575c1580',
  },
  {
    kind: 'text',
    id: 'openai',
    old: 'openai.json',
    current: 'openai-chat-completions-official.json',
    sha256: '0a78200e1f1eebde0979d291acf238d14b91e65741b76e68291dd2dcaf52f7a1',
  },
  {
    kind: 'image',
    id: 'openai',
    old: 'openai.json',
    current: 'openai-images-official.json',
    sha256: 'a9dce0af6d2bd12335906014378b8c5289eb0d12d0a432f23c77289587065a9e',
  },
  {
    kind: 'speech',
    id: 'custom',
    old: 'custom.json',
    current: 'openai-speech-compatible.json',
    sha256: '4e6dbb315f6b8c2d97b4ded476550038b886abdcf7aa9f6a6faa305f7a73b310',
  },
  {
    kind: 'speech',
    id: 'openai-speech',
    old: 'openai-speech.json',
    current: 'openai-speech-official.json',
    sha256: 'c790ca5341e77e95af13bdce2cb4fe9fff943cb5476c6b750d980b36d14b2250',
  },
];
/** Only ordinary JSON files in the three known directories are read. Never follow links. */
export function readGenerationPresetDirectory(
  directory: string,
  report: (detail: string) => void = () => {},
  cleanDistribution = false,
): GenerationPresetDefinition[] {
  const definitions: GenerationPresetDefinition[] = [];
  const root = fs.lstatSync(directory);
  if (!root.isDirectory() || root.isSymbolicLink())
    throw Error('Invalid generation preset directory');
  for (const kind of ['text', 'speech', 'image'] as const) {
    const folder = path.join(directory, kind);
    if (!fs.existsSync(folder)) continue;
    const stat = fs.lstatSync(folder);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      report('Invalid preset directory: ' + folder);
      continue;
    }
    const files = new Map<string, GenerationPresetDefinition>();
    for (const entry of fs
      .readdirSync(folder, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
      if (!entry.isFile() || entry.isSymbolicLink() || !entry.name.toLowerCase().endsWith('.json'))
        continue;
      try {
        const definition = parseGenerationPreset(
          JSON.parse(fs.readFileSync(path.join(folder, entry.name), 'utf8').replace(/^\uFEFF/, '')),
        );
        if (definition.kind !== kind) throw Error('Mismatched preset kind');
        files.set(entry.name, definition);
      } catch {
        report('Invalid preset file: ' + path.join(folder, entry.name));
      }
    }
    for (const renamed of renamedPresets) {
      if (
        renamed.kind !== kind ||
        files.get(renamed.current)?.id !== renamed.id ||
        files.get(renamed.old)?.id !== renamed.id
      )
        continue;
      files.delete(renamed.old);
      if (!cleanDistribution) continue;
      const file = path.join(folder, renamed.old);
      try {
        if (fs.realpathSync(file).toLowerCase() !== path.resolve(file).toLowerCase()) continue;
        const content = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
        if (createHash('sha256').update(content).digest('hex') === renamed.sha256)
          fs.unlinkSync(file);
      } catch {
        report('Could not clean retired preset file: ' + file);
      }
    }
    definitions.push(...files.values());
  }
  const counts = new Map<string, number>();
  for (const definition of definitions) {
    const key = definition.kind + ':' + definition.id;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const [key, count] of counts) if (count > 1) report('Duplicate preset ID: ' + key);
  return definitions
    .filter((definition) => counts.get(definition.kind + ':' + definition.id) === 1)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id, 'en'));
}
