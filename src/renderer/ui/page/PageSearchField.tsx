import { useRef, type Ref } from 'react';
import { Icon } from '../../Icon';
import { SettingsInput } from '../../settings-ui/SettingsInput';
import './page-ui.css';

/** Search uses immediate, IME-aware input rather than settings' blur-to-save mode. */
export function PageSearchField({
  value,
  onSearch,
  label,
  placeholder = label,
  disabled,
  maxLength,
  clearOnEscape = false,
  className = '',
  inputRef,
}: {
  value: string;
  onSearch(value: string): void;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  maxLength?: number;
  clearOnEscape?: boolean;
  className?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const composing = useRef(false);
  return (
    <label className={`page-search control-focus-frame ${className}`}>
      <Icon name="search" size={16} />
      <SettingsInput
        ref={inputRef}
        type="search"
        value={value}
        aria-label={label}
        placeholder={placeholder}
        disabled={disabled}
        maxLength={maxLength}
        onChange={(event) => onSearch(event.target.value)}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
        onKeyDown={(event) => {
          if (
            clearOnEscape &&
            event.key === 'Escape' &&
            !composing.current &&
            !event.nativeEvent.isComposing &&
            event.nativeEvent.keyCode !== 229
          ) {
            event.preventDefault();
            event.stopPropagation();
            onSearch('');
          }
        }}
      />
    </label>
  );
}
