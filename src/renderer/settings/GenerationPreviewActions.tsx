import { SettingsActions } from '../settings-ui/SettingsSections';
import { useHostTranslation } from '../HostTranslation';
import './generation-preview.css';

export function GenerationPreviewActions({
  startLabel,
  stopLabel,
  startDisabled,
  stopDisabled,
  onStart,
  onStop,
  requestJson,
}: {
  startLabel: string;
  stopLabel: string;
  startDisabled: boolean;
  stopDisabled: boolean;
  onStart(): void;
  onStop(): void;
  requestJson?: readonly string[];
}) {
  const { t } = useHostTranslation();
  const requestLabel = t('settings.generation.requestJson');
  return (
    <>
      <SettingsActions>
        <button type="button" className="primary" disabled={startDisabled} onClick={onStart}>
          {startLabel}
        </button>
        <button type="button" disabled={stopDisabled} onClick={onStop}>
          {stopLabel}
        </button>
      </SettingsActions>
      {!!requestJson?.length && (
        <details className="generation-preview-request">
          <summary>{requestLabel}</summary>
          <pre role="region" aria-label={requestLabel} tabIndex={0} data-appdock-selectable-text="">
            <code>{requestJson.join('\n\n')}</code>
          </pre>
        </details>
      )}
    </>
  );
}
