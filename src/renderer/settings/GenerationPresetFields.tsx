import type { GenerationPresetField } from '../../shared/generation-presets';
import { validGenerationFieldValue } from '../../shared/generation-fields';
import { inputValidationMessage } from '../../shared/input-validation';
import { generationValue } from '../../shared/generation-json';
import { useEffect, useRef, useState } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { SettingsInput, SettingsTextarea } from '../settings-ui/SettingsInput';
import { SettingsField } from '../settings-ui/SettingsSections';

export function GenerationPresetFields({
  body,
  fields,
  identity,
  updateValue,
  hasConflict,
  settingKey = 'extraBody',
  extraBodyValid,
  onValidityChange,
  onValidationReveal,
}: {
  body: Record<string, unknown>;
  fields: GenerationPresetField[];
  identity: string;
  settingKey?: string;
  updateValue(key: string, text: string): void;
  hasConflict?(key: string): boolean;
  extraBodyValid: boolean;
  onValidityChange?(valid: boolean): void;
  onValidationReveal?(): void;
}) {
  const { t } = useHostTranslation();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const previousBody = useRef(body);
  useEffect(() => setErrors({}), [identity]);
  useEffect(() => {
    const previous = previousBody.current;
    previousBody.current = body;
    setErrors((current) =>
      Object.fromEntries(
        Object.entries(current).filter(
          ([key]) =>
            JSON.stringify(generationValue(previous, key)) ===
            JSON.stringify(generationValue(body, key)),
        ),
      ),
    );
  }, [JSON.stringify(body)]);
  useEffect(
    () => onValidityChange?.(!Object.values(errors).some(Boolean)),
    [errors, onValidityChange],
  );
  return fields.map((field) => {
    const stored = generationValue(body, field.key);
    const jsonOnly = stored !== undefined && !validGenerationFieldValue(field, stored);
    const conflict = hasConflict?.(field.key) ?? false;
    const label = `${field.labelKey ? t(field.labelKey, undefined, field.label) : field.label} (${field.key})`;
    const Input =
      field.type === 'textarea' || field.type === 'string-list' || field.type === 'json'
        ? SettingsTextarea
        : SettingsInput;
    const text =
      field.type === 'json' && stored !== undefined
        ? JSON.stringify(stored, null, 2)
        : jsonOnly
          ? JSON.stringify(stored)
          : Array.isArray(stored)
            ? stored.join('\n')
            : stored === undefined
              ? ''
              : String(stored);
    const disabled = !extraBodyValid || jsonOnly || conflict;
    const update = (text: string) => {
      try {
        updateValue(field.key, text);
        setErrors((current) => ({ ...current, [field.key]: '' }));
      } catch {
        setErrors((current) => ({
          ...current,
          [field.key]: t('settings.ttsEditor.parameterInvalid'),
        }));
      }
    };
    return (
      <SettingsField
        key={identity + ':' + field.key}
        className="server-editor-full"
        settingKey={settingKey}
        title={label}
        hint={
          field.descriptionKey
            ? t(field.descriptionKey, undefined, field.description)
            : field.description
        }
        error={errors[field.key]}
        description={
          !extraBodyValid
            ? t('settings.ttsEditor.presetFieldInvalidJson')
            : jsonOnly || conflict
              ? t('settings.ttsEditor.presetFieldJsonOnly')
              : undefined
        }
      >
        {field.type === 'boolean' || field.type === 'select' ? (
          <select
            aria-label={label}
            value={text}
            disabled={disabled}
            onChange={(event) => update(event.target.value)}
          >
            <option value="">{t('settings.ttsEditor.parameterDefault')}</option>
            {jsonOnly && <option value={text}>{text}</option>}
            {(field.type === 'boolean'
              ? [
                  { value: 'true', label: t('settings.ttsEditor.parameterTrue') },
                  { value: 'false', label: t('settings.ttsEditor.parameterFalse') },
                ]
              : (field.options ?? [])
            ).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : (
          <Input
            aria-label={label}
            value={text}
            disabled={disabled}
            spellCheck={false}
            {...(field.type === 'json'
              ? { rows: 8 }
              : field.type === 'textarea' || field.type === 'string-list'
                ? { rows: 3 }
                : {})}
            {...(field.type === 'number' || field.type === 'integer'
              ? {
                  type: 'number',
                  min: field.minimum,
                  max: field.maximum,
                  step: field.type === 'integer' ? 1 : 'any',
                  commitOn: 'blur-or-enter' as const,
                  validation: {
                    check: (value: string) =>
                      value === ''
                        ? undefined
                        : inputValidationMessage(value, {
                            number: true,
                            integer: field.type === 'integer',
                            minimum: field.minimum,
                            maximum: field.maximum,
                          }),
                  },
                  validationKey: `${settingKey}.${field.key}`,
                  onValidationReveal,
                }
              : {})}
            onChange={(event) => update(event.target.value)}
          />
        )}
      </SettingsField>
    );
  });
}
