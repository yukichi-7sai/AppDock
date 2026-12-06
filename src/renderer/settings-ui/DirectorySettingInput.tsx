import { useEffect, useRef, useState } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { useSettingsControls } from './api';
import { ActionButton } from '../ui/controls/ActionButton';
import { SettingsInput } from './SettingsInput';
import { useSettingsFeedback } from './SettingsStatus';

export function DirectorySettingInput({
  label,
  describedBy,
  value,
  base,
  editable = false,
  invalid,
  onChange,
}: {
  label: string;
  describedBy?: string;
  value: string;
  base?: 'space';
  editable?: boolean;
  invalid?: boolean;
  onChange(value: string): void | Promise<unknown>;
}) {
  const { t } = useHostTranslation();
  const controls = useSettingsControls();
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState('');
  const current = useRef({ value, onChange });
  current.current = { value, onChange };
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useSettingsFeedback({ error });
  const choose = async () => {
    setChoosing(true);
    setError('');
    try {
      const selected = await controls.chooseDirectory({ current: value, base });
      if (active.current && selected && value === current.current.value)
        await current.current.onChange(selected);
    } catch (reason) {
      if (active.current) setError(String(reason instanceof Error ? reason.message : reason));
    } finally {
      if (active.current) setChoosing(false);
    }
  };
  return (
    <div className="source-folder">
      <SettingsInput
        aria-label={label}
        aria-describedby={describedBy}
        value={value}
        placeholder={base === 'space' ? t('space.title') : undefined}
        readOnly={!editable}
        aria-invalid={invalid || undefined}
        commitOn={editable ? 'input' : undefined}
        onChange={editable ? (event) => void onChange(event.currentTarget.value) : undefined}
      />
      <ActionButton
        pending={choosing}
        onClick={() => void choose()}
        aria-label={t('settings.directory.choose', { label })}
      >
        {t('settings.directoryListInput.choose')}
      </ActionButton>
    </div>
  );
}
