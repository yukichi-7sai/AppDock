import type { GraphicsBackend, GraphicsDiagnostics } from '../../shared/graphics';
import { graphicsBackends, graphicsFeatureKeys } from '../../shared/graphics';
import { useHostTranslation } from '../HostTranslation';
import { SettingsField, SettingsSection } from '../settings-ui/SettingsSections';
import { SettingsMcpAccessProvider } from '../settings-ui/SettingsMcpAccess';

function useGraphicsLabels() {
  const { t } = useHostTranslation();
  const unknown = t('graphics.unknown');
  const backend = (value?: string) => {
    const known = graphicsBackends.find((candidate) => candidate === value);
    return known ? t(`graphics.backend.${known}`) : value || unknown;
  };
  const boolean = (value?: boolean) =>
    value === undefined ? unknown : t(value ? 'graphics.enabled' : 'graphics.disabled');
  const feature = (value?: string) => {
    if (!value) return unknown;
    const known = [
      'enabled',
      'enabled_on',
      'enabled_force',
      'enabled_force_on',
      'enabled_readback',
      'disabled_software',
      'unavailable_software',
      'disabled_off',
      'disabled_off_ok',
      'unavailable_off',
      'unavailable_off_ok',
    ] as const;
    const status = known.find((candidate) => candidate === value);
    return status ? t(`graphics.status.${status}`) : value;
  };
  return { t, unknown, backend, boolean, feature };
}

export function GraphicsInformationPanel({ graphics }: { graphics?: GraphicsDiagnostics }) {
  const { t, unknown, backend, boolean } = useGraphicsLabels();
  const state = graphics?.state ?? 'pending';
  return (
    <>
      <dl className="about-runtime" data-testid="graphics-information" data-graphics-state={state}>
        <div>
          <dt>{t('graphics.acceleration')}</dt>
          <dd data-testid="graphics-acceleration">
            {boolean(graphics?.hardwareAccelerationEnabled)}
          </dd>
        </div>
        <div>
          <dt>{t('graphics.backend.actual')}</dt>
          <dd data-testid="graphics-backend">{backend(graphics?.angleBackend)}</dd>
        </div>
        <div>
          <dt>{t('graphics.gpuSummary')}</dt>
          <dd data-testid="graphics-gpu">{graphics?.gpu?.name || unknown}</dd>
        </div>
        <div>
          <dt>{t('graphics.driver')}</dt>
          <dd data-testid="graphics-driver">{graphics?.gpu?.driverVersion || unknown}</dd>
        </div>
      </dl>
      {state !== 'ready' && <p role="status">{t(`graphics.${state}`)}</p>}
    </>
  );
}

export function GraphicsDetailsPanel({
  graphics,
  selected,
}: {
  graphics?: GraphicsDiagnostics;
  selected: GraphicsBackend;
}) {
  const { t, unknown, backend, boolean, feature } = useGraphicsLabels();
  const state = graphics?.state ?? 'pending';
  return (
    <SettingsMcpAccessProvider value={undefined}>
      <SettingsSection
        title={t('graphics.details')}
        hint={t('graphics.detailsHint')}
        collapsible
        data-testid="graphics-details"
        data-graphics-state={state}
      >
        {state !== 'ready' && <p role="status">{t(`graphics.${state}`)}</p>}
        <SettingsField
          title={t('graphics.backend.label')}
          description={
            graphics && !graphics.startup.hardwareAcceleration
              ? t('graphics.backend.dormant', { value: backend(selected) })
              : graphics && selected !== graphics.startup.graphicsBackend
                ? t('graphics.backend.pending', {
                    selected: backend(selected),
                    startup: backend(graphics.startup.graphicsBackend),
                  })
                : t('graphics.backend.selected', { value: backend(selected) })
          }
        >
          <p>{backend(graphics?.angleBackend)}</p>
        </SettingsField>
        <SettingsField
          title="DirectComposition"
          description={t('graphics.composition.description')}
        >
          <p data-testid="graphics-composition">
            {graphics
              ? t(
                  graphics.startup.directCompositionDisabled
                    ? 'graphics.disableRequested'
                    : 'graphics.noOverride',
                )
              : unknown}
          </p>
        </SettingsField>
        <SettingsField title="GL Renderer">
          <p>{graphics?.glRenderer || unknown}</p>
        </SettingsField>
        <SettingsField title={t('graphics.implementation')}>
          <p>{graphics?.glImplementationParts || unknown}</p>
        </SettingsField>
        <SettingsField title={t('graphics.skia')}>
          <p>{graphics?.skiaBackendType || unknown}</p>
        </SettingsField>
        <SettingsField title={t('graphics.composition.supported')}>
          <p>{boolean(graphics?.directCompositionSupported)}</p>
        </SettingsField>
        {graphicsFeatureKeys.map((key) => (
          <SettingsField key={key} title={t(`graphics.feature.${key}`)}>
            <p data-graphics-feature={key}>{feature(graphics?.features[key])}</p>
          </SettingsField>
        ))}
      </SettingsSection>
    </SettingsMcpAccessProvider>
  );
}
