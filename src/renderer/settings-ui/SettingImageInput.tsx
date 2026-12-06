import { useEffect, useRef, useState } from 'react';
import { settingImageReference } from '../../shared/setting-assets';
import type { RegisteredImageRef } from '../../shared/registered-images';
import { hostText } from '../../shared/i18n';
import { Icon } from '../Icon';
import './setting-image.css';

export function SettingImagePreview({
  value,
  label = '',
  className = '',
}: {
  value: unknown;
  label?: string;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const file = settingImageReference(value) ? value.file : '';
  useEffect(() => {
    let live = true;
    setUrl(null);
    if (file)
      void window.dock.settingAssets
        .previewImage({ file })
        .then((source) => {
          if (live) setUrl(source);
        })
        .catch(() => {
          if (live) setUrl(null);
        });
    return () => {
      live = false;
    };
  }, [file]);
  return url ? (
    <img className={'registered-image-preview ' + className} src={url} alt={label} />
  ) : file ? (
    <span
      className="registered-image-missing"
      aria-label={hostText('settings.registeredImagePicker.empty')}
    >
      {hostText('settings.registeredImagePicker.empty')}
    </span>
  ) : null;
}

export function SettingImageInput({
  testId,
  value,
  onChange,
  label = hostText('settings.registeredImagePicker.image'),
  disabled = false,
}: {
  testId?: string;
  value: unknown;
  onChange(image: RegisteredImageRef | null): void;
  label?: string;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const live = useRef(true);
  const valueKey = JSON.stringify(value);
  const current = useRef(valueKey);
  current.current = valueKey;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const ref = settingImageReference(value) ? value : null;
  const hasValue = value != null;
  return (
    <div className="registered-image-input" role="group" aria-label={label} aria-busy={busy}>
      <button
        type="button"
        className="registered-image-input-preview"
        data-testid={testId ? testId + ':choose' : undefined}
        aria-label={hostText(
          ref
            ? 'settings.registeredImagePicker.changeLabel'
            : 'settings.registeredImagePicker.chooseLabel',
          { label },
        )}
        title={hostText(
          ref
            ? 'settings.registeredImagePicker.changeImage'
            : 'settings.registeredImagePicker.chooseImage',
        )}
        disabled={disabled}
        aria-disabled={disabled || busy}
        onClick={async () => {
          if (busy) return;
          const before = current.current;
          setBusy(true);
          setError('');
          try {
            const selected = await window.dock.settingAssets.pickImage();
            if (live.current && current.current === before && !selected.cancelled)
              await onChange(selected.image);
          } catch {
            if (live.current) setError(hostText('assets.selectionFailed'));
          } finally {
            if (live.current) setBusy(false);
          }
        }}
      >
        {ref ? (
          <SettingImagePreview
            value={ref}
            label={hostText('settings.registeredImagePicker.preview', { label })}
          />
        ) : (
          <span
            className="registered-image-empty"
            role="img"
            aria-label={hostText('settings.registeredImagePicker.none')}
          >
            <Icon name="image" size={28} />
          </span>
        )}
      </button>
      <button
        type="button"
        className="registered-image-action"
        data-testid={testId ? testId + ':clear' : undefined}
        aria-label={hostText('settings.registeredImagePicker.remove', { label })}
        title={hostText('settings.registeredImagePicker.removeImage')}
        disabled={disabled || busy || !hasValue}
        onClick={() => {
          setError('');
          onChange(null);
        }}
      >
        <Icon name="close" size={20} />
      </button>
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
