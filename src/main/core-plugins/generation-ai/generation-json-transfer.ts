import { parseAiSettings } from '../../../shared/ai';
import { validateJson } from '../../../shared/custom-commands';
import { parseImageAiSettings } from '../../../shared/image-ai';
import {
  assertTtsServerNameChanges,
  parseTtsConfiguration,
  type TtsServer,
} from '../../../shared/tts';
import { hostText } from '../../../shared/i18n';
import { generationSettingKeys, generationSettingKind } from '../../../shared/generation-setting-keys';
import { sameSetting, settingsObject } from '../../../shared/settings-defaults';
import type { SettingsJsonImportChange } from '../../../shared/settings-json-transfer';
import type { SettingsJsonPageTransfer } from '../../core/settings/settings-json-transfer';

const parsers = {
  text: parseAiSettings,
  image: parseImageAiSettings,
  speech: parseTtsConfiguration,
};
type GenerationSettings = ReturnType<(typeof parsers)[keyof typeof parsers]>;
type Connection = GenerationSettings['connections'][number];

function hasDefault(settings: GenerationSettings) {
  return settings.connections.some((server) => server.id === settings.defaultConnectionId);
}

const credentialFields = new Set([
  'authorization',
  'proxyauthorization',
  'accesstoken',
  'refreshtoken',
  'clientsecret',
  'password',
  'credentials',
]);

/** Credential stores never reach this projection. Omit explicitly named credentials in free-form payloads too. */
function portable<T>(input: T): { value: T; omitted: boolean } {
  let omitted = false;
  const text = JSON.stringify(input, (key, value: unknown) => {
    const name = key.replace(/[-_\s]/g, '').toLowerCase();
    if (name.includes('apikey') || credentialFields.has(name)) {
      omitted = true;
      return undefined;
    }
    return value;
  });
  return { value: JSON.parse(text) as T, omitted };
}

function connectionChange(
  before: Connection | undefined,
  after: Connection,
): SettingsJsonImportChange {
  const next = portable(after).value;
  const common = { label: after.name, id: after.id };
  if (!before) return { ...common, kind: 'add', after: next };
  const previous = portable(before).value;
  const changed = (value: Connection, other: Connection) =>
    Object.fromEntries(
      Object.entries(value).filter(
        ([key, part]) => !sameSetting(part, (other as unknown as Record<string, unknown>)[key]),
      ),
    );
  return {
    ...common,
    kind: 'update',
    before: changed(previous, next),
    after: changed(next, previous),
  };
}

export function generationJsonTransfer(
  pageId: string,
  hasSavedSpeechKey: (server: TtsServer) => boolean,
): SettingsJsonPageTransfer | undefined {
  const kind = generationSettingKind(pageId);
  if (!kind) return;
  const key = generationSettingKeys[kind];
  const parse = parsers[kind];
  return {
    fileName: `appdock-generation-${kind}.json`,
    schemaVersion: 2,
    export(value) {
      const settings = portable(parse(value[key]));
      const data = parse(settings.value);
      if (!hasDefault(data)) delete data.defaultConnectionId;
      if (kind === 'speech') {
        // Existing speech profiles can infer authentication from a matching local key.
        data.connections = (data.connections as TtsServer[]).map((server) =>
          server.authentication === undefined && hasSavedSpeechKey(server)
            ? { ...server, authentication: 'bearer' }
            : server,
        );
      }
      return { values: { [kind]: data }, omittedCredentials: settings.omitted };
    },
    prepare(current, values) {
      const raw = values[kind];
      if (
        Object.keys(values).length !== 1 ||
        !settingsObject(raw) ||
        !Array.isArray(raw.connections)
      )
        throw Error(hostText('settings.jsonTransfer.invalidFile'));
      validateJson(raw);
      if (portable(raw).omitted) throw Error(hostText('settings.jsonTransfer.credentialsInFile'));
      const before = parse(current[key]);
      const incoming = parse(raw);
      if (incoming.defaultConnectionId !== undefined && !hasDefault(incoming))
        throw Error(hostText('settings.jsonTransfer.invalidDefault'));
      const currentById = new Map(before.connections.map((server) => [server.id, server]));
      const importedById = new Map(incoming.connections.map((server) => [server.id, server]));
      const changes = incoming.connections.flatMap((server) => {
        const previous = currentById.get(server.id);
        return sameSetting(previous, server) ? [] : [connectionChange(previous, server)];
      });
      const merged = parse({
        connections: [
          ...before.connections.map((server) => importedById.get(server.id) ?? server),
          ...incoming.connections.filter((server) => !currentById.has(server.id)),
        ],
        defaultConnectionId: incoming.defaultConnectionId ?? before.defaultConnectionId,
      });
      if (kind === 'speech')
        assertTtsServerNameChanges(
          before.connections as TtsServer[],
          merged.connections as TtsServer[],
        );
      if (merged.defaultConnectionId !== before.defaultConnectionId) {
        const labelOf = (server?: Connection) => server && `${server.name} (${server.id})`;
        changes.push({
          kind: 'update',
          label: hostText('settings.jsonTransfer.defaultServer'),
          before: labelOf(
            before.connections.find((server) => server.id === before.defaultConnectionId),
          ),
          after: labelOf(
            merged.connections.find((server) => server.id === merged.defaultConnectionId),
          ),
        });
      }
      return { values: { [kind]: merged }, changes };
    },
  };
}
