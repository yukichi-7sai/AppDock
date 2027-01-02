import { hostText } from '../../../shared/i18n';
import {
  graphicsFeatureKeys,
  type GraphicsDiagnostics,
  type GraphicsStartupOptions,
} from '../../../shared/graphics';
import type { HostSettings } from '../../../shared/contracts';

interface GraphicsApp {
  commandLine: {
    appendSwitch(name: string, value?: string): void;
    hasSwitch(name: string): boolean;
  };
  disableHardwareAcceleration(): void;
}

export function configureGraphics(
  app: GraphicsApp,
  settings: Pick<HostSettings, 'hardwareAcceleration' | 'graphicsBackend'>,
): GraphicsStartupOptions {
  if (!settings.hardwareAcceleration) app.disableHardwareAcceleration();
  else if (settings.graphicsBackend !== 'auto')
    app.commandLine.appendSwitch('use-angle', settings.graphicsBackend);
  return {
    hardwareAcceleration: settings.hardwareAcceleration,
    graphicsBackend: settings.graphicsBackend,
    directCompositionDisabled: app.commandLine.hasSwitch('disable-direct-composition'),
  };
}

export function graphicsRestartRequired(
  startup: GraphicsStartupOptions,
  current: Pick<HostSettings, 'hardwareAcceleration' | 'graphicsBackend'>,
): boolean {
  return (
    startup.hardwareAcceleration !== current.hardwareAcceleration ||
    (current.hardwareAcceleration && startup.graphicsBackend !== current.graphicsBackend)
  );
}

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const string = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);
const number = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

export function selectGraphicsInfo(info: unknown) {
  const report = object(info);
  const aux = object(report.auxAttributes);
  const gpu = Array.isArray(report.gpuDevice)
    ? report.gpuDevice.map(object).find((device) => device.active === true)
    : undefined;
  const glImplementationParts = string(aux.glImplementationParts);
  const glRenderer = string(aux.glRenderer);
  const angleName = glImplementationParts?.match(/\bangle=([\w-]+)/)?.[1];
  const angleBackend = angleName === 'opengl' ? 'gl' : angleName;
  // Chromium reports support here, not per-window presentation activity.
  const directComposition = object(aux.overlayInfo).directComposition ?? aux.directComposition;
  return {
    angleBackend,
    glImplementationParts,
    glRenderer,
    skiaBackendType: string(aux.skiaBackendType),
    gpu: gpu
      ? {
          name: string(gpu.deviceString),
          vendorId: number(gpu.vendorId),
          deviceId: number(gpu.deviceId),
          driverVendor: string(gpu.driverVendor),
          driverVersion: string(gpu.driverVersion),
        }
      : undefined,
    directCompositionSupported:
      typeof directComposition === 'boolean' ? directComposition : undefined,
  };
}

interface GpuSource {
  getGPUInfo(infoType: 'complete'): Promise<unknown>;
  getGPUFeatureStatus(): object;
  isHardwareAccelerationEnabled(): boolean;
}
type GraphicsLog = (level: 'info' | 'debug', message: string) => void;

export class GraphicsDiagnosticsService {
  private value: GraphicsDiagnostics;
  private collecting = false;
  private featuresReady = false;
  private log?: GraphicsLog;
  private logged?: string;

  constructor(
    private source: GpuSource,
    startup: GraphicsStartupOptions,
    private changed: () => void,
  ) {
    this.value = { state: 'pending', startup: { ...startup }, features: {} };
  }

  snapshot(): GraphicsDiagnostics {
    return structuredClone(this.value);
  }

  attachLog(log: GraphicsLog) {
    this.log = log;
    this.record();
  }

  gpuInfoUpdated() {
    this.featuresReady = true;
    void this.refresh();
  }

  /** Fire-and-forget at ready; diagnostics never gate application startup. */
  async refresh(): Promise<void> {
    if (this.collecting) return;
    this.collecting = true;
    try {
      const info = await this.source.getGPUInfo('complete');
      const features = object(this.featuresReady ? this.source.getGPUFeatureStatus() : {});
      this.publish({
        state: 'ready',
        startup: this.value.startup,
        ...selectGraphicsInfo(info),
        hardwareAccelerationEnabled: this.featuresReady
          ? this.source.isHardwareAccelerationEnabled()
          : undefined,
        features: Object.fromEntries(
          graphicsFeatureKeys.flatMap((key) =>
            typeof features[key] === 'string' ? [[key, features[key]]] : [],
          ),
        ),
      });
    } catch {
      this.publish({ state: 'unavailable', startup: this.value.startup, features: {} });
    } finally {
      this.collecting = false;
    }
  }

  private publish(value: GraphicsDiagnostics) {
    if (JSON.stringify(value) === JSON.stringify(this.value)) return;
    this.value = value;
    this.record();
    try {
      this.changed();
    } catch {
      // Display delivery must not turn GPU diagnostics into a startup failure.
    }
  }

  private record() {
    if (!this.log || this.value.state === 'pending') return;
    const details = JSON.stringify(this.value);
    if (this.logged === details) return;
    const value = this.value;
    const unknown = hostText('graphics.unknown');
    try {
      this.log(
        'info',
        hostText('graphics.log.summary', {
          acceleration:
            value.hardwareAccelerationEnabled === undefined
              ? unknown
              : hostText(
                  value.hardwareAccelerationEnabled ? 'graphics.enabled' : 'graphics.disabled',
                ),
          backend: value.angleBackend ?? unknown,
          gpu: value.gpu?.name ?? unknown,
          composition: hostText(
            value.startup.directCompositionDisabled
              ? 'graphics.disableRequested'
              : 'graphics.noOverride',
          ),
        }),
      );
      this.log('debug', `[Graphics] ${details}`);
      this.logged = details;
    } catch {
      // A log sink failure must not recurse into diagnostic collection.
    }
  }
}
