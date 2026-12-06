import { useMemo, useState, type CSSProperties } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { quoteFontFamily, type InstalledFontFamily } from '../../shared/display-fonts';
import { SettingsDialog } from './SettingsModal';
import './settings-font-picker.css';

type FontList = { families?: InstalledFontFamily[]; failed?: true };

export function SettingsFontPicker({
  title,
  value,
  monospace,
  disabled,
  listFonts,
  onSelect,
}: {
  title: string;
  value: string;
  monospace: boolean;
  disabled: boolean;
  listFonts(): Promise<InstalledFontFamily[]>;
  onSelect(value: string): Promise<void>;
}) {
  const { t } = useHostTranslation();
  const [list, setList] = useState<FontList>();
  const choose = t('appearance.fonts.choose', { name: title });
  const open = () => {
    const request: FontList = {};
    setList(request);
    const finish = (result: FontList) =>
      setList((current) => (current === request ? result : current));
    void listFonts().then(
      (families) => finish({ families }),
      () => finish({ failed: true }),
    );
  };
  return (
    <div className="settings-font-picker">
      <button
        type="button"
        aria-label={choose}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={open}
      >
        <span>{value || t('appearance.fonts.default')}</span>
        <span aria-hidden="true">▾</span>
      </button>
      <FontSample value={value} monospace={monospace} />
      {list && (
        <FontSelectionDialog
          title={choose}
          value={value}
          monospace={monospace}
          list={list}
          close={() => setList(undefined)}
          onSelect={onSelect}
        />
      )}
    </div>
  );
}

function FontSelectionDialog({
  title,
  value,
  monospace,
  list,
  close,
  onSelect,
}: {
  title: string;
  value: string;
  monospace: boolean;
  list: FontList;
  close(): void;
  onSelect(value: string): Promise<void>;
}) {
  const { t, language } = useHostTranslation();
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<string>();
  const selected = draft ?? value;
  const defaultLabel = t('appearance.fonts.default');
  const options = useMemo(
    () => [
      { value: '', label: defaultLabel },
      ...(list.families ?? [])
        .filter((family) => !monospace || family.monospace)
        .sort((a, b) => a.name.localeCompare(b.name, language))
        .map((family) => ({ value: family.name, label: family.name })),
    ],
    [defaultLabel, language, list.families, monospace],
  );
  const filter = query.trim().toLocaleLowerCase(language);
  const matches = options.filter((option) =>
    option.label.toLocaleLowerCase(language).includes(filter),
  );
  const visibleSelection = matches.some((option) => option.value === selected);
  const loading = !list.families && !list.failed;
  return (
    <SettingsDialog
      title={title}
      className="settings-font-dialog"
      onClose={close}
      onApply={() => onSelect(selected)}
      valid={selected !== value && options.some((option) => option.value === selected)}
      error={list.failed ? t('appearance.fonts.loadFailed') : undefined}
      collapseStatusWhenEmpty
    >
      <div className="settings-font-options">
        <label>
          {t('appearance.fonts.search')}
          <input
            type="search"
            data-initial-focus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <select
          aria-label={title}
          size={16}
          value={selected}
          onChange={(event) => setDraft(event.target.value)}
        >
          {!visibleSelection && (
            <option hidden value={selected}>
              {selected || defaultLabel}
            </option>
          )}
          {matches.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <div className="settings-font-list-status" role="status">
          {(loading || !matches.length) &&
            t(loading ? 'appearance.fonts.loading' : 'appearance.fonts.noMatch')}
        </div>
        <FontSample value={selected} monospace={monospace} />
      </div>
    </SettingsDialog>
  );
}

function FontSample({ value, monospace }: { value: string; monospace: boolean }) {
  const { t } = useHostTranslation();
  const style = value
    ? ({ '--font-sample-family': `${quoteFontFamily(value)},` } as CSSProperties)
    : undefined;
  return (
    <span className="settings-font-sample" data-monospace={monospace || undefined} style={style}>
      {monospace ? '01:23:45  {"status":"OK"}  0O 1Il' : t('appearance.fonts.uiSample')}
    </span>
  );
}
