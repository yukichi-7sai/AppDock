import { useHostTranslation } from '../HostTranslation';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { InputValidationOptions } from './input-validation';
import { SettingsInput } from './SettingsInput';
import { trackPopoverPosition } from '../ui/popover/position';

/** Editable suggestions rendered inside the settings surface, including its top layer. */
export function SettingsCombobox({
  label,
  value,
  options,
  onChange,
  ...validation
}: InputValidationOptions & {
  label: string;
  value: string;
  options: { id: string; name: string }[];
  onChange(value: string): void;
}) {
  const { t: translate } = useHostTranslation();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const [confirmation, setConfirmation] = useState<{ value: string }>();
  const matches = options.filter((option) =>
    `${option.id} ${option.name}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const visible = open && matches.length > 0;
  const show = () => {
    setQuery('');
    setActive(-1);
    setOpen(true);
  };
  const choose = (index: number) => {
    if (!matches[index]) return;
    setConfirmation({ value: matches[index].id });
    onChange(matches[index].id);
    setOpen(false);
    input.current?.focus();
  };
  useLayoutEffect(() => {
    const list = popup.current;
    if (!visible || !list) return;
    list.showPopover();
    const position = trackPopoverPosition(input.current!, list, {
      matchAnchorWidth: true,
      maxHeight: 220,
      constrainToSide: true,
      onUnavailable: () => setOpen(false),
    });
    if (!position.active) {
      if (list.isConnected && list.matches(':popover-open')) list.hidePopover();
      return;
    }
    const outside = (event: PointerEvent) => {
      if (
        !list.contains(event.target as Node) &&
        !input.current?.parentElement?.contains(event.target as Node)
      )
        setOpen(false);
    };
    window.addEventListener('scroll', position.update, true);
    document.addEventListener('pointerdown', outside);
    return () => {
      if (list.isConnected && list.matches(':popover-open')) list.hidePopover();
      position.dispose();
      window.removeEventListener('scroll', position.update, true);
      document.removeEventListener('pointerdown', outside);
    };
  }, [visible, matches.length]);
  useLayoutEffect(() => {
    if (visible && active >= 0)
      popup.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [visible, active]);
  return (
    <div className="settings-combobox control-focus-frame">
      <SettingsInput
        {...validation}
        ref={input}
        role="combobox"
        aria-label={label}
        aria-expanded={visible}
        aria-controls={visible ? id : undefined}
        aria-autocomplete="list"
        aria-activedescendant={visible && matches[active] ? `${id}-${active}` : undefined}
        autoComplete="off"
        placeholder={label}
        value={value}
        confirmation={confirmation}
        onClick={() => {
          if (!visible) show();
        }}
        onInput={(event) => {
          setQuery(event.currentTarget.value);
          setActive(-1);
          setOpen(true);
        }}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!visible) show();
            else
              setActive((current) =>
                current < 0
                  ? event.key === 'ArrowDown'
                    ? 0
                    : matches.length - 1
                  : (current + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) %
                    matches.length,
              );
          } else if (event.key === 'Enter' && visible && active >= 0) {
            event.preventDefault();
            choose(active);
          } else if (event.key === 'Escape' && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            setQuery(value);
          } else if (event.key === 'Tab') setOpen(false);
        }}
      />
      <button
        type="button"
        className="settings-combobox-toggle"
        aria-label={translate('settings.settingsCombobox.showOptions', { label: label })}
        aria-expanded={visible}
        disabled={options.length === 0}
        tabIndex={-1}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          input.current?.focus();
          if (visible) setOpen(false);
          else show();
        }}
      >
        ▾
      </button>
      <div
        ref={popup}
        id={id}
        popover="manual"
        role="listbox"
        aria-label={translate('settings.settingsCombobox.options', { label: label })}
        className="settings-combobox-options"
      >
        {matches.map((option, index) => (
          <div
            key={option.id}
            id={`${id}-${index}`}
            role="option"
            aria-selected={active === index}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(index)}
          >
            <span>{option.id}</span>
            {option.name !== option.id && <small>{option.name}</small>}
          </div>
        ))}
      </div>
    </div>
  );
}
