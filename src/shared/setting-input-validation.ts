import type { SettingDefinition } from './contracts';
import { hostText } from './i18n';
import { inputValidationMessage, type InputValidation } from './input-validation';
import { isObjectFieldEnabled, objectFieldValue, readObjectList } from './object-list';
import { OperationIssueError } from './operation-issue';
import { validateSettingValue } from './setting-definitions';
import { webUrl } from './web-content';

/** Project existing scalar definitions into control rules without adding manifest fields. */
export function settingInputValidation(field: SettingDefinition): InputValidation | undefined {
  if (field.type === 'number')
    return {
      number: true,
      integer: field.integer,
      minimum: field.minimum,
      maximum: field.integer ? (field.maximum ?? Number.MAX_SAFE_INTEGER) : field.maximum,
    };
  if (field.type !== 'string') return undefined;
  return {
    required: field.required || (field.minLength ?? 0) > 0,
    minLength: field.minLength,
    maxLength: field.maxLength,
    check:
      field.format === 'url'
        ? (value) => {
            if (!value.trim()) return;
            try {
              webUrl(value.trim());
            } catch {
              return hostText('services.sharedWebContent.url');
            }
          }
        : undefined,
  };
}

/** Field keys may contain dots; keep the row and key unambiguous. */
export const settingListFieldKey = (index: number, key: string) => JSON.stringify([index, key]);

/** UI-only classification of pure validation; file and provider failures are not caught here. */
export function validateSettingListInput(
  definition: SettingDefinition,
  value: unknown,
  before?: unknown,
) {
  const reject = (error: unknown, field?: string): never => {
    throw new OperationIssueError({
      kind: 'validation',
      field,
      message:
        error instanceof Error
          ? error.message
          : hostText('settings.setting-definitions.value', { title: definition.title }),
    });
  };
  let rows: Record<string, unknown>[];
  let unchanged: Set<string>;
  try {
    rows = readObjectList(value);
    unchanged = new Set(readObjectList(before ?? []).map((row) => JSON.stringify(row)));
  } catch (error) {
    return reject(error);
  }
  for (const [index, row] of rows.entries()) {
    // Reorder/removal must not introduce new control requirements on untouched rows.
    const checkControls = !unchanged.has(JSON.stringify(row));
    for (const field of definition.fields ?? []) {
      try {
        const current = objectFieldValue(row, field);
        const rules = checkControls ? settingInputValidation(field) : undefined;
        if (current === undefined) {
          const missing =
            rules &&
            isObjectFieldEnabled(row, field, definition.fields ?? []) &&
            inputValidationMessage('', rules);
          if (missing) throw Error(missing);
          continue;
        }
        validateSettingValue(field, current);
        const message = rules && inputValidationMessage(String(current), rules);
        if (message) throw Error(message);
      } catch (error) {
        reject(error, settingListFieldKey(index, field.key));
      }
    }
  }
  try {
    validateSettingValue(definition, value);
  } catch (error) {
    reject(error);
  }
}
