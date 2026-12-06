import { hostText } from './i18n';

/** Synchronous rules that depend only on the text in one control. */
export interface InputValidation {
  required?: boolean | string;
  number?: boolean;
  integer?: boolean;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: { expression: RegExp; message: string };
  check?(value: string): string | undefined;
}

/** Keep parser excerpts out of messages, including JSON containing credentials. */
export function jsonInputMessage(
  text: string,
  accepts: (value: unknown) => boolean,
  shapeMessage: string,
): string | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return hostText('inputValidation.json');
  }
  return accepts(value) ? undefined : shapeMessage;
}

export function completeNumber(value: string) {
  return (
    /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) &&
    !value.endsWith('.') &&
    Number.isFinite(Number(value))
  );
}

function decimalPlaces(value: string): number {
  const match = value.trim().match(/^[+-]?(?:\d+\.?(\d*)|\.(\d+))(?:e([+-]?\d+))?$/i);
  if (!match) return 0;
  const fraction = (match[1] ?? match[2] ?? '').length;
  const exponent = match[3] ? Number(match[3]) : 0;
  return Math.max(0, Math.min(12, fraction - exponent));
}

export function stepDecimalValue(
  rawValue: string,
  stepInput: string | number | undefined,
  direction: 1 | -1,
  min?: string | number,
  max?: string | number,
): string {
  const stepText = stepInput === undefined || stepInput === 'any' ? '1' : String(stepInput);
  const parsedStep = completeNumber(stepText) ? Number(stepText) : 0;
  const step = parsedStep > 0 ? parsedStep : 1;
  const currentText = rawValue.trim();
  const hasCurrent = completeNumber(currentText);
  const current = hasCurrent ? Number(currentText) : 0;
  const precision = Math.max(
    parsedStep > 0 ? decimalPlaces(stepText) : 0,
    hasCurrent ? decimalPlaces(currentText) : 0,
  );
  const rawNext = current + direction * step;
  const stepped = precision > 0 ? Number(rawNext.toFixed(precision)) : rawNext;
  const lower =
    min !== undefined && min !== '' && Number.isFinite(Number(min)) ? Number(min) : -Infinity;
  const upper =
    max !== undefined && max !== '' && Number.isFinite(Number(max)) ? Number(max) : Infinity;
  const clamped = Math.min(upper, Math.max(lower, stepped));
  return String(Object.is(clamped, -0) ? 0 : clamped);
}

export function inputValidationMessage(value: string, rules: InputValidation): string | undefined {
  if (rules.required && !value.trim())
    return typeof rules.required === 'string'
      ? rules.required
      : hostText('inputValidation.required');
  if (rules.number) {
    if (!completeNumber(value)) return hostText('inputValidation.number');
    if (rules.integer && !Number.isInteger(Number(value)))
      return hostText('inputValidation.integer');
    if (rules.minimum !== undefined && Number(value) < rules.minimum)
      return hostText('inputValidation.minimum', { value: rules.minimum });
    if (rules.maximum !== undefined && Number(value) > rules.maximum)
      return hostText('inputValidation.maximum', { value: rules.maximum });
  }
  if (rules.minLength !== undefined && value.trim().length < rules.minLength)
    return hostText('inputValidation.minLength', { value: rules.minLength });
  if (rules.maxLength !== undefined && value.length > rules.maxLength)
    return hostText('inputValidation.maxLength', { value: rules.maxLength });
  if (rules.pattern) {
    // Global/sticky expressions must give the same answer on every validation.
    const expression = new RegExp(rules.pattern.expression.source, rules.pattern.expression.flags);
    if (!expression.test(value)) return rules.pattern.message;
  }
  return rules.check?.(value);
}
