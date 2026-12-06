import {
  createContext,
  useCallback,
  forwardRef,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useId,
  type InputHTMLAttributes,
  type TextareaHTMLAttributes,
  type SelectHTMLAttributes,
  type SyntheticEvent,
  type ForwardedRef,
  type RefObject,
} from 'react';
import { SettingsFieldInput } from './SettingsFieldInput';
import { completeNumber, stepDecimalValue } from '../../shared/input-validation';
import {
  attachInputValidation,
  type InputValidationOptions,
  type ValidatedInput,
} from './input-validation';

type CommitOn = 'blur-or-enter' | 'input';
type Confirmation = InputValidationOptions & {
  commitOn?: CommitOn;
  confirmation?: { value: string };
};
/** Grouped dialogs edit a local record; only their OK action writes settings. */
export const SettingsInputMode = createContext<CommitOn>('blur-or-enter');

type TextElement = HTMLInputElement | HTMLTextAreaElement;
type ValidationController = ReturnType<typeof attachInputValidation>;
export function useInputValidation<T extends ValidatedInput>(
  props: InputValidationOptions,
  forwarded: ForwardedRef<T>,
) {
  const options = useRef(props);
  options.current = props;
  const controller = useRef<ValidationController | null>(null);
  const enabled = !!props.validation;
  const ref = useCallback(
    (element: T | null) => {
      controller.current?.dispose();
      controller.current =
        element && enabled ? attachInputValidation(element, () => options.current) : null;
      if (typeof forwarded === 'function') forwarded(element);
      else if (forwarded) forwarded.current = element;
    },
    [forwarded, enabled],
  );
  return { ref, controller };
}
export function useConfirmedText<T extends TextElement>(
  props: (InputHTMLAttributes<T> | TextareaHTMLAttributes<T>) & Confirmation,
  enterAction: 'confirm' | 'newline',
  validation?: RefObject<ValidationController | null>,
) {
  const mode = useContext(SettingsInputMode);
  const input = props as InputHTMLAttributes<T>;
  const search = input.type === 'search';
  const numeric = input.type === 'number';
  const deferred = (props.commitOn ?? (search ? 'input' : mode)) === 'blur-or-enter';
  const initial = String(props.value ?? props.defaultValue ?? '');
  const [raw, setRaw] = useState(initial);
  const field = useContext(SettingsFieldInput);
  const inputId = useId();
  const report = field?.report;
  const resetVersion = field?.resetVersion;
  const previousReset = useRef(resetVersion);
  useEffect(() => {
    report?.(inputId, { dirty: raw !== initial, disabled: !!(props.disabled || props.readOnly) });
  }, [report, inputId, raw, initial, props.disabled, props.readOnly]);
  useEffect(() => () => report?.(inputId), [report, inputId]);
  const composing = useRef(false);
  const focused = useRef(false);
  // Undo can bring a draft back to its original text. Its redo is still a draft
  // until Enter or blur ends the edit.
  const edit = useRef<'draft' | 'history' | null>(null);
  const confirmed = useRef(initial);
  const previousValue = useRef(props.value);
  const previousConfirmation = useRef(props.confirmation);
  // Synchronize explicit restoration before displaying completion or accepting more input.
  useLayoutEffect(() => {
    if (previousReset.current !== resetVersion) {
      previousReset.current = resetVersion;
      previousValue.current = props.value;
      confirmed.current = initial;
      edit.current = null;
      composing.current = false;
      setRaw(initial);
      validation?.current?.reset();
      return;
    }
    if (props.confirmation && previousConfirmation.current !== props.confirmation) {
      previousConfirmation.current = props.confirmation;
      previousValue.current = props.value;
      confirmed.current = props.confirmation.value;
      edit.current = null;
      setRaw(props.confirmation.value);
      validation?.current?.reset();
      return;
    }
    if (previousValue.current === props.value) return;
    previousValue.current = props.value;
    const next = String(props.value ?? '');
    // A local dialog echoes typing. Keep its confirmation point until Enter/blur.
    if (!deferred && focused.current && edit.current && raw !== confirmed.current) {
      const sameNumber = numeric && raw.trim() !== '' && Number(raw) === Number(props.value);
      if (next !== raw && !sameNumber) setRaw(next);
      return;
    }
    confirmed.current = next;
    edit.current = null;
    if (!composing.current) setRaw(next);
    // A live draft can echo its original value. That is still typing,
    // not an external reset of the touched/error state.
    if (deferred || next !== raw) validation?.current?.reset();
  }, [props.value, props.confirmation, resetVersion]);
  const commit = (event: SyntheticEvent<T>) => {
    if (composing.current || props.readOnly) return;
    if (validation?.current && !validation.current.validate()) return;
    if (!edit.current) return;
    edit.current = null;
    if (event.currentTarget.value === confirmed.current) return;
    confirmed.current = event.currentTarget.value;
    if (deferred) props.onChange?.(event as unknown as React.ChangeEvent<T>);
  };
  return {
    currentValue: search && !composing.current ? String(props.value ?? '') : raw,
    props: {
      value:
        search && !composing.current
          ? props.value
          : props.value !== undefined || props.defaultValue !== undefined
            ? raw
            : undefined,
      onFocus(event: React.FocusEvent<T>) {
        focused.current = true;
        if (!validation?.current?.invalid) {
          confirmed.current = event.currentTarget.value;
          edit.current = null;
        }
        setRaw(event.currentTarget.value);
        props.onFocus?.(event);
      },
      onBlur(event: React.FocusEvent<T>) {
        focused.current = false;
        commit(event);
        props.onBlur?.(event);
      },
      onCompositionStart(event: React.CompositionEvent<T>) {
        composing.current = true;
        validation?.current?.hide();
        props.onCompositionStart?.(event);
      },
      onCompositionEnd(event: React.CompositionEvent<T>) {
        composing.current = false;
        setRaw(event.currentTarget.value);
        edit.current = 'draft';
        props.onCompositionEnd?.(event);
        if (!deferred) props.onChange?.(event as unknown as React.ChangeEvent<T>);
        validation?.current?.change();
        if (!focused.current) commit(event);
      },
      onChange(event: React.ChangeEvent<T>) {
        const native = event.nativeEvent;
        // Chromium can deliver history input before returning focus to this field.
        const confirmHistory =
          deferred &&
          edit.current !== 'draft' &&
          native instanceof InputEvent &&
          !native.isComposing &&
          (native.inputType === 'historyUndo' || native.inputType === 'historyRedo');
        edit.current = confirmHistory ? 'history' : 'draft';
        setRaw(event.currentTarget.value);
        if (!composing.current) validation?.current?.change();
        if (!deferred && !composing.current) props.onChange?.(event);
        if (confirmHistory) commit(event);
      },
      onKeyDown(event: React.KeyboardEvent<T>) {
        const ime =
          composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
        if (
          !ime &&
          !search &&
          !props.readOnly &&
          event.key === 'Escape' &&
          edit.current &&
          event.currentTarget.value !== confirmed.current
        ) {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.value = confirmed.current;
          setRaw(confirmed.current);
          edit.current = null;
          validation?.current?.reset();
          // Only local, explicitly live inputs need their caller's value restored.
          if (!deferred) props.onChange?.(event as unknown as React.ChangeEvent<T>);
          props.onKeyDown?.(event);
          return;
        }
        props.onKeyDown?.(event);
        if (ime || props.readOnly || event.defaultPrevented) return;
        if (event.key === 'Enter' && enterAction === 'confirm' && !search) {
          event.preventDefault();
          commit(event);
        } else if (numeric && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
          event.preventDefault();
          const next = stepDecimalValue(
            event.currentTarget.value,
            input.step,
            event.key === 'ArrowUp' ? 1 : -1,
            input.min,
            input.max,
          );
          event.currentTarget.value = next;
          setRaw(next);
          edit.current = 'draft';
          validation?.current?.change();
          if (!deferred) props.onChange?.(event as unknown as React.ChangeEvent<T>);
        }
      },
    },
  };
}

export const SettingsInput = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & Confirmation
>(function SettingsInput(props, ref) {
  const { commitOn, confirmation, validation, validationKey, onValidationReveal, ...inputProps } =
    props;
  const checked = useInputValidation(props, ref);
  const text = useConfirmedText<HTMLInputElement>(props, 'confirm', checked.controller);
  const numeric = props.type === 'number';
  const editable =
    !props.type ||
    ['text', 'number', 'password', 'search', 'url', 'email', 'tel'].includes(props.type);
  if (!editable) return <input {...inputProps} ref={ref} />;
  const valueNow =
    numeric && completeNumber(text.currentValue) ? Number(text.currentValue) : undefined;
  return (
    <input
      {...inputProps}
      {...text.props}
      ref={checked.ref}
      type={numeric ? 'text' : props.type}
      inputMode={numeric ? 'decimal' : props.inputMode}
      role={numeric ? 'spinbutton' : props.role}
      aria-valuemin={numeric && props.min !== undefined ? Number(props.min) : undefined}
      aria-valuemax={numeric && props.max !== undefined ? Number(props.max) : undefined}
      aria-valuenow={valueNow}
    />
  );
});

export const SettingsSelect = forwardRef<
  HTMLSelectElement,
  SelectHTMLAttributes<HTMLSelectElement> & InputValidationOptions
>(function SettingsSelect({ validation, validationKey, onValidationReveal, ...props }, ref) {
  const checked = useInputValidation({ validation, validationKey, onValidationReveal }, ref);
  return (
    <select
      {...props}
      ref={checked.ref}
      onChange={(event) => {
        checked.controller.current?.change();
        props.onChange?.(event);
      }}
      onBlur={(event) => {
        checked.controller.current?.validate();
        props.onBlur?.(event);
      }}
    />
  );
});

export const SettingsTextarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement> & Confirmation
>(function SettingsTextarea(props, ref) {
  const {
    commitOn,
    confirmation,
    validation,
    validationKey,
    onValidationReveal,
    ...textareaProps
  } = props;
  const checked = useInputValidation(props, ref);
  const text = useConfirmedText<HTMLTextAreaElement>(props, 'newline', checked.controller);
  return <textarea {...textareaProps} {...text.props} ref={checked.ref} />;
});
/** URL normalization waits for confirmation even inside a grouped dialog. */
export const SettingsUrlInput = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> &
    InputValidationOptions &
    Pick<Confirmation, 'confirmation'>
>((props, ref) => <SettingsInput {...props} ref={ref} commitOn="blur-or-enter" />);
export const SettingsUrlTextarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement> & InputValidationOptions
>((props, ref) => <SettingsTextarea {...props} ref={ref} commitOn="blur-or-enter" />);
/** Incomplete numbers remain text, never NaN; validation runs on confirmation. */
export function numberInput(text: string): number {
  return (completeNumber(text) ? Number(text) : text) as number;
}
