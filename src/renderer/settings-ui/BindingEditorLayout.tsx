import { useId, type ReactNode } from 'react';
import { Toggle } from './Toggle';
import { SettingsField } from './SettingsSections';
import './binding-editor.css';

export function BindingEditorPanel({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="binding-editor-panel" aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      {children}
    </section>
  );
}

export function BindingToggleField({
  title,
  hint,
  settingKey,
  checked,
  onChange,
}: {
  title: string;
  hint?: string;
  settingKey?: string;
  checked: boolean;
  onChange(value: boolean): void;
}) {
  return (
    <SettingsField title={title} hint={hint} settingKey={settingKey}>
      <Toggle label={title} checked={checked} onChange={onChange} />
    </SettingsField>
  );
}
