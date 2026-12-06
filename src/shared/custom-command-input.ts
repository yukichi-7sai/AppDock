import { hostText } from './i18n';
import { commandCategory } from './command-category';
import {
  customCommandTitle,
  customDescription,
  jsonObject,
  validateJson,
  type CustomCommandField,
  type CustomCommandType,
  type JsonObject,
} from './custom-commands';
import { inputValidationMessage, jsonInputMessage, type InputValidation } from './input-validation';
import { OperationIssueError } from './operation-issue';

export function commandMetadataInputRules() {
  const text = (validator: (value: unknown) => string) => (value: string) => {
    try {
      validator(value);
    } catch (error) {
      return (error as Error).message;
    }
  };
  return {
    title: {
      required: true,
      check: (value: string) =>
        customCommandTitle(value) ? undefined : hostText('inputValidation.commandTitle'),
    },
    description: { check: text(customDescription) },
    category: { check: text(commandCategory) },
  } satisfies Record<string, InputValidation>;
}

export function customCommandJson(value: unknown): boolean {
  try {
    validateJson(value);
    return true;
  } catch {
    return false;
  }
}

export const customCommandConfig = (value: unknown) =>
  jsonObject(value) && customCommandJson(value);

export function requiredConfigKeys(schema: JsonObject): string[] {
  return Array.isArray(schema.required)
    ? schema.required.filter((key): key is string => typeof key === 'string')
    : [];
}

export function customFieldRule(
  type: CustomCommandType,
  field: CustomCommandField,
  value: unknown,
): InputValidation {
  const required = requiredConfigKeys(type.configSchema).includes(field.key);
  const property =
    jsonObject(type.configSchema.properties) && type.configSchema.properties[field.key];
  const bounds = jsonObject(property) ? property : {};
  if (field.type === 'select')
    return { required: required && hostText('settings.customCommandsSettings.select') };
  if (field.type === 'number') {
    const numberRule = {
      number: true,
      integer: bounds.type === 'integer',
      minimum: typeof bounds.minimum === 'number' ? bounds.minimum : undefined,
      maximum: typeof bounds.maximum === 'number' ? bounds.maximum : undefined,
    };
    return {
      required,
      check: (value) => (value.trim() ? inputValidationMessage(value, numberRule) : undefined),
    };
  }
  // A schema may require the property while explicitly allowing a stored empty string.
  if (field.type === 'string' && typeof value === 'string' && !value.trim())
    return {
      required: required && typeof bounds.minLength === 'number' && value.length < bounds.minLength,
    };
  return { required };
}

export function customCommandInputRules() {
  return {
    ...commandMetadataInputRules(),
    config: {
      check: (value: string) =>
        jsonInputMessage(
          value,
          customCommandConfig,
          hostText('services.customCommands.configObject'),
        ),
    },
    json: {
      check: (value: string) =>
        jsonInputMessage(value, customCommandJson, hostText('settings.custom-commands.jsonValue')),
    },
  } satisfies Record<string, InputValidation>;
}

/** Only a single editor save opts in; other management operations retain their errors. */
export function customCommandEdit(request: unknown) {
  if (!jsonObject(request) || !Array.isArray(request.operations) || request.operations.length !== 1)
    return;
  const operation: unknown = request.operations[0];
  if (jsonObject(operation) && (operation.op === 'add' || operation.op === 'update'))
    return operation;
}

export function validateCustomCommandInput(request: unknown) {
  const operation = customCommandEdit(request);
  if (!operation) return;
  const value = operation.op === 'add' ? operation.item : operation.changes;
  if (!jsonObject(value)) return; // The service owns request shape validation.
  const rules = commandMetadataInputRules();
  const reject = (message: string, field: string): never => {
    throw new OperationIssueError({ kind: 'validation', field, message });
  };
  for (const key of ['title', 'description', 'category'] as const) {
    if (!Object.hasOwn(value, key) && (operation.op === 'update' || key !== 'title')) continue;
    const message =
      typeof value[key] === 'string'
        ? inputValidationMessage(value[key], rules[key])
        : hostText('services.customCommands.definitionFormat');
    if (message) reject(message, key);
  }
  if (
    (operation.op === 'add' || Object.hasOwn(value, 'config')) &&
    !customCommandConfig(value.config)
  )
    reject(hostText('services.customCommands.configObject'), 'config');
}
