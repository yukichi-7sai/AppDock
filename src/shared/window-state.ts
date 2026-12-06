export interface WindowState {
  bounds: { x: number; y: number; width: number; height: number };
  maximized: boolean;
}

export function validWindowState(value: unknown): value is WindowState {
  const state = value as WindowState | null;
  const bounds = state?.bounds;
  return !!bounds && [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isSafeInteger) &&
    bounds.width > 0 && bounds.height > 0 && typeof state.maximized === 'boolean';
}
