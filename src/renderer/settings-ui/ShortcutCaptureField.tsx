import { hostText } from '../../shared/i18n';
import { useHostTranslation } from '../HostTranslation';
import { SettingsField } from './SettingsSections';
import { useInputValidation } from './SettingsInput';
import type { InputValidationOptions } from './input-validation';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useSettingsControls } from './api';
import { useKeyRecordingProfile, type KeyRecordingMode } from './key-recording';

export function ShortcutCaptureField({
  value,
  onChange,
  recordingReady,
  setError,
  label = hostText('settings.shortcutCaptureField.key'),
  mode = 'shortcut',
  showDescription = true,
  validation,
  validationKey,
  onValidationReveal,
}: {
  value: string;
  onChange(value: string): void;
  recordingReady: boolean;
  setError(error: string): void;
  label?: string;
  mode?: KeyRecordingMode;
  showDescription?: boolean;
} & InputValidationOptions) {
  const { t: translate } = useHostTranslation();
  const controls = useSettingsControls();
  const profile = useKeyRecordingProfile(mode);
  const id = useId();
  const recorder = useRef<HTMLButtonElement>(null);
  const checked = useInputValidation({ validation, validationKey, onValidationReveal }, recorder);
  useLayoutEffect(() => {
    checked.controller.current?.change();
  }, [value, checked.controller]);
  const [focused, setFocused] = useState(false);
  const [windowFocused, setWindowFocused] = useState(() => document.hasFocus());
  const [captureReady, setCaptureReady] = useState(false);
  const [captureRequest, setCaptureRequest] = useState(0);
  const callbacks = useRef({ onChange, setError });
  callbacks.current = { onChange, setError };
  const [special, setSpecial] = useState(false);
  const [modifiers, setModifiers] = useState<string[]>(() => {
    try {
      return profile?.normalize(value).split('+').slice(0, -1) ?? [];
    } catch {
      return [];
    }
  });
  useLayoutEffect(() => {
    recorder.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const focus = () => setWindowFocused(true);
    const blur = () => setWindowFocused(false);
    window.addEventListener('focus', focus);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('focus', focus);
      window.removeEventListener('blur', blur);
    };
  }, []);
  useEffect(() => {
    if (!profile || !focused || !windowFocused || !recordingReady) {
      setCaptureReady(false);
      return;
    }
    let active = true;
    setCaptureReady(false);
    const session = profile.begin(controls, (raw) => {
      if (!active || document.activeElement !== recorder.current) return;
      try {
        const key = profile.normalize(raw);
        callbacks.current.onChange(key);
        setModifiers(key.split('+').slice(0, -1));
        callbacks.current.setError('');
      } catch (error) {
        callbacks.current.setError(String(error));
      }
    });
    void session.ready
      .then(() => {
        if (active) setCaptureReady(true);
      })
      .catch((error) => {
        if (active) callbacks.current.setError(String(error));
      });
    return () => {
      active = false;
      setCaptureReady(false);
      void session.close().catch(() => {});
    };
  }, [controls, focused, windowFocused, recordingReady, profile, captureRequest]);
  const choose = (key: string) => {
    onChange(key);
    setModifiers(key.split('+').slice(0, -1));
    setError('');
  };
  const status = !profile
    ? 'corePlugins.unavailable'
    : !recordingReady
      ? 'settings.shortcutCaptureField.preparing'
      : !focused || !windowFocused
        ? 'settings.shortcutCaptureField.click'
        : captureReady
          ? 'settings.shortcutCaptureField.press'
          : 'settings.shortcutCaptureField.preparing';
  return (
    <SettingsField
      title={label}
      hint={translate('settings.shortcutCaptureField.keyboardHint')}
      description={showDescription ? translate(status) : undefined}
    >
      <button
        ref={checked.ref}
        type="button"
        value={value}
        disabled={!profile}
        data-shortcut-recorder="true"
        className="shortcut-capture"
        aria-label={translate('settings.shortcutCaptureField.enter', { label: label })}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          checked.controller.current?.validate();
        }}
        onPointerDown={(event) => {
          // The native mouse hook ends recording before this event. Restart even
          // when the recorder already has DOM focus and no new focus event fires.
          if (profile?.restartOnClick && event.button === 0)
            setCaptureRequest((value) => value + 1);
        }}
        onKeyDown={(event) => {
          if (
            event.key === 'Escape' ||
            (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey)
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          if (
            !profile ||
            !recordingReady ||
            !captureReady ||
            event.repeat ||
            event.nativeEvent.isComposing ||
            event.nativeEvent.keyCode === 229
          )
            return;
          const key = profile.fromEvent(event.nativeEvent);
          if (key) {
            try {
              choose(profile.normalize(key));
            } catch {
              setError(translate('settings.shortcutCaptureField.invalid'));
            }
          } else if (key === null) setError(translate('settings.shortcutCaptureField.invalid'));
        }}
      >
        {!showDescription && <small className="shortcut-capture-status">{translate(status)}</small>}
        {value ? (
          value.split('+').map((part, index) => <kbd key={index}>{part}</kbd>)
        ) : (
          <span>{translate('settings.shortcutCaptureField.recording')}</span>
        )}
      </button>
      <button
        disabled={!profile}
        className="shortcut-special-trigger"
        aria-expanded={special}
        aria-controls={`${id}-special`}
        onClick={() => setSpecial(!special)}
      >
        {translate('settings.shortcutCaptureField.special')}
        <span aria-hidden="true">{special ? '−' : '＋'}</span>
      </button>
      {special && profile && (
        <div className="shortcut-special-picker" id={`${id}-special`}>
          <div
            className="shortcut-modifiers"
            role="group"
            aria-label={translate('settings.shortcutCaptureField.modifiers')}
          >
            {profile.modifiers.map((modifier) => (
              <button
                key={modifier}
                aria-pressed={modifiers.includes(modifier)}
                onClick={() =>
                  setModifiers(
                    modifiers.includes(modifier)
                      ? modifiers.filter((m) => m !== modifier)
                      : [...modifiers, modifier],
                  )
                }
              >
                {modifier}
              </button>
            ))}
            <small>{translate('settings.shortcutCaptureField.combine')}</small>
          </div>
          <SettingsField title={translate('settings.shortcutCaptureField.alphanumeric')}>
            <select
              aria-label={translate('settings.shortcutCaptureField.alphanumericLabel')}
              value=""
              onChange={(event) => {
                if (!event.target.value) return;
                choose(profile.normalize([...modifiers, event.target.value].join('+')));
                setSpecial(false);
                recorder.current?.focus({ preventScroll: true });
              }}
            >
              <option value="">{translate('settings.shortcutCaptureField.select')}</option>
              {profile.alphanumeric.map((key) => (
                <option key={key}>{key}</option>
              ))}
            </select>
          </SettingsField>
          {profile.groups.map(([titleKey, keys]) => (
            <div className="shortcut-special-group" key={titleKey}>
              <small>{translate(titleKey)}</small>
              <div>
                {keys.map((key) => (
                  <button
                    key={key}
                    aria-pressed={value === profile.normalize([...modifiers, key].join('+'))}
                    onClick={() => {
                      choose(profile.normalize([...modifiers, key].join('+')));
                      setSpecial(false);
                      recorder.current?.focus({ preventScroll: true });
                    }}
                  >
                    {key}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </SettingsField>
  );
}
