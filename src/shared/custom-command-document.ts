import { commandCategory } from './command-category';
import { parseCommandDefaults } from './command-defaults';
import {
  customCommandTitle,
  customDescription,
  jsonObject,
  validateJson,
  type CustomCommandDefinition,
  type CustomCommandDescriptor,
} from './custom-commands';
import { hostText } from './i18n';

/** Compare the content of an existing definition independently of JSON property order. */
export function sameCommandValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right))
    return (
      left.length === right.length && left.every((item, i) => sameCommandValue(item, right[i]))
    );
  if (!jsonObject(left) || !jsonObject(right)) return false;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && sameCommandValue(left[key], right[key]))
  );
}

export function formatCommandDocument(item: CustomCommandDefinition) {
  return JSON.stringify({ version: 1, ...item }, null, 2);
}

function parseDocumentText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (reason) {
    // Native parser messages can include input (including secrets). Only expose a numeric location.
    const message = reason instanceof SyntaxError ? reason.message : '';
    const location = /\(line (\d+) column (\d+)\)$/.exec(message);
    if (location)
      throw Error(
        hostText('settings.customCommandsSettings.jsonLocation', {
          line: location[1],
          column: location[2],
        }),
      );
    if (/unexpected end of JSON input/i.test(message)) {
      const lines = text.split(/\r\n|\r|\n/);
      throw Error(
        hostText('settings.customCommandsSettings.jsonLocation', {
          line: String(lines.length),
          column: String(lines[lines.length - 1].length + 1),
        }),
      );
    }
    throw Error(hostText('inputValidation.json'));
  }
}

/** Read one editable file, including metadata, using the same identity as its open editor. */
export function readCommandDocument(
  text: string,
  base: CustomCommandDefinition,
  types: readonly CustomCommandDescriptor[],
  existing: boolean,
  editableConfig: boolean,
): CustomCommandDefinition {
  const value = parseDocumentText(text);
  const shape = () => Error(hostText('settings.customCommandsSettings.documentShape'));
  const fixed = (field: string) =>
    Error(hostText('settings.customCommandsSettings.documentFixed', { field }));
  if (!jsonObject(value) || !jsonObject(value.config)) throw shape();
  validateJson(value);
  if (
    Object.keys(value).some(
      (key) =>
        ![
          'version',
          'id',
          'typeId',
          'owner',
          'configVersion',
          'enabled',
          'automation',
          'title',
          'description',
          'category',
          'defaults',
          'config',
        ].includes(key),
    )
  )
    throw shape();
  if (value.version !== 1) throw fixed('version');
  if (value.id !== base.id) throw fixed('id');
  const changedType = value.typeId !== base.typeId;
  const type = types.find((item) => item.id === value.typeId);
  if (changedType && (existing || !type)) throw fixed('typeId');
  const owner = changedType && type ? type.owner : base.owner;
  const configVersion = changedType && type ? type.configVersion : base.configVersion;
  // A new type can be selected by editing typeId alone. Its descriptor supplies its own metadata.
  if (
    !sameCommandValue(value.owner, owner) &&
    !(changedType && sameCommandValue(value.owner, base.owner))
  )
    throw fixed('owner');
  if (
    value.configVersion !== configVersion &&
    !(changedType && value.configVersion === base.configVersion)
  )
    throw fixed('configVersion');
  for (const key of ['enabled', 'automation'] as const)
    if (value[key] !== undefined && value[key] !== true) throw fixed(key);
  if (!editableConfig && !changedType && !sameCommandValue(value.config, base.config))
    throw fixed('config');
  if (typeof value.title !== 'string') throw shape();
  // An unfinished name can be completed in the form. Confirmation still requires it.
  if (value.title.trim() && !customCommandTitle(value.title))
    throw Error(hostText('inputValidation.commandTitle'));
  const defaults = parseCommandDefaults(value.defaults);
  return {
    id: base.id,
    typeId: type?.id ?? base.typeId,
    owner,
    configVersion,
    enabled: true,
    automation: true,
    title: value.title,
    description: customDescription(value.description === undefined ? '' : value.description),
    ...(value.category === undefined ? {} : { category: commandCategory(value.category) }),
    ...(defaults ? { defaults } : {}),
    config: editableConfig || changedType ? value.config : base.config,
  };
}
