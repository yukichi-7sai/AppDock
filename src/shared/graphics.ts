export const graphicsBackends = ['auto', 'd3d11', 'gl', 'vulkan'] as const;
export type GraphicsBackend = (typeof graphicsBackends)[number];

export const graphicsFeatureKeys = [
  'gpu_compositing',
  'rasterization',
  '2d_canvas',
  'webgl',
  'webgl2',
  'video_decode',
] as const;

export interface GraphicsStartupOptions {
  hardwareAcceleration: boolean;
  graphicsBackend: GraphicsBackend;
  directCompositionDisabled: boolean;
}

/** Selected local diagnostics, not the complete Chromium GPU report. */
export interface GraphicsDiagnostics {
  state: 'pending' | 'ready' | 'unavailable';
  startup: GraphicsStartupOptions;
  hardwareAccelerationEnabled?: boolean;
  angleBackend?: string;
  glImplementationParts?: string;
  glRenderer?: string;
  skiaBackendType?: string;
  gpu?: {
    name?: string;
    vendorId?: number;
    deviceId?: number;
    driverVendor?: string;
    driverVersion?: string;
  };
  directCompositionSupported?: boolean;
  features: Partial<Record<(typeof graphicsFeatureKeys)[number], string>>;
}
