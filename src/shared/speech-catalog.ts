import { generationPath, generationValue } from './generation-json';
import type { GenerationAdapterSelection } from './generation-presets';

export interface SpeechCatalogResponse {
  itemsPath: string;
  idPath: string;
  namePath?: string;
  fallbackIdPath?: string;
  availablePath?: string;
}
export interface SpeechCatalog {
  path: string;
  responses: SpeechCatalogResponse[];
}
export type SpeechCatalogs = Partial<Record<'models' | 'voices', SpeechCatalog | null>>;
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
export function parseSpeechRuntime(value: Record<string, unknown>): { catalogs?: SpeechCatalogs } {
  if (Object.keys(value).some((key) => key !== 'catalogs'))
    throw Error('Invalid speech adapter settings');
  if (value.catalogs === undefined) return {};
  if (
    !object(value.catalogs) ||
    Object.keys(value.catalogs).some((key) => !['models', 'voices'].includes(key))
  )
    throw Error('Invalid catalogs');
  for (const catalog of Object.values(value.catalogs)) {
    if (catalog === null) continue;
    if (
      !object(catalog) ||
      Object.keys(catalog).some((key) => !['path', 'responses'].includes(key)) ||
      typeof catalog.path !== 'string' ||
      !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(catalog.path) ||
      !Array.isArray(catalog.responses) ||
      !catalog.responses.length
    )
      throw Error('Invalid catalog');
    for (const response of catalog.responses) {
      if (
        !object(response) ||
        typeof response.itemsPath !== 'string' ||
        typeof response.idPath !== 'string' ||
        Object.keys(response).some(
          (key) =>
            !['itemsPath', 'idPath', 'namePath', 'fallbackIdPath', 'availablePath'].includes(key),
        )
      )
        throw Error('Invalid catalog response');
      for (const path of Object.values(response)) {
        if (typeof path !== 'string') throw Error('Invalid catalog path');
        generationPath(path);
      }
    }
  }
  return structuredClone(value) as { catalogs: SpeechCatalogs };
}
export const defaultSpeechCatalogs: Record<'models' | 'voices', SpeechCatalog> = {
  models: {
    path: 'models',
    responses: [
      { itemsPath: 'data', idPath: 'id', namePath: 'name' },
      {
        itemsPath: 'models',
        idPath: 'id',
        fallbackIdPath: 'name',
        namePath: 'name',
        availablePath: 'downloaded',
      },
    ],
  },
  voices: {
    path: 'audio/voices',
    responses: [{ itemsPath: 'voices', idPath: 'id', namePath: 'name' }],
  },
};
export function speechCatalog(
  settings: { adapter?: GenerationAdapterSelection; voicesPath: string },
  kind: 'models' | 'voices',
): SpeechCatalog | null {
  if (
    settings.adapter &&
    (settings.adapter.id !== 'openai-speech' || settings.adapter.schemaVersion !== 1)
  )
    return null;
  const configured = (settings.adapter?.config.catalogs as SpeechCatalogs | undefined)?.[kind];
  const catalog = configured === undefined ? defaultSpeechCatalogs[kind] : configured;
  return catalog && { ...catalog, path: kind === 'voices' ? settings.voicesPath : catalog.path };
}
export function parseSpeechCatalog(
  value: unknown,
  catalog: SpeechCatalog,
): { id: string; name: string }[] {
  const response = catalog.responses.find(
    (mapping) => generationValue(value, mapping.itemsPath) !== undefined,
  );
  if (!response) throw Error('Missing catalog array');
  const rows = generationValue(value, response.itemsPath);
  if (!Array.isArray(rows)) throw Error('Invalid catalog array');
  const ids = new Set<string>();
  return rows.flatMap((row) => {
    const id =
      generationValue(row, response.idPath) ??
      (response.fallbackIdPath ? generationValue(row, response.fallbackIdPath) : undefined);
    const name = response.namePath ? generationValue(row, response.namePath) : undefined;
    const available = response.availablePath
      ? generationValue(row, response.availablePath)
      : undefined;
    if (
      typeof id !== 'string' ||
      !id.trim() ||
      (name !== undefined && typeof name !== 'string') ||
      ids.has(id) ||
      (available !== undefined && typeof available !== 'boolean')
    )
      throw Error('Invalid catalog item');
    ids.add(id);
    return available === false ? [] : [{ id, name: (name as string | undefined) ?? id }];
  });
}
