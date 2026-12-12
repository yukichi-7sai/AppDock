type Bounds = { x: number; y: number; width: number; height: number } | null;

/** One reporter per placement lifetime. A new route, display mode or restore always sends. */
export function viewportReporter(
  send: (bounds: Bounds) => Promise<void>,
  failed: (error: unknown) => void,
) {
  let last: { bounds: Bounds; scale: number } | undefined;
  return (bounds: Bounds) => {
    const scale = window.devicePixelRatio;
    const previous = last?.bounds;
    if (
      last?.scale === scale &&
      (previous === bounds ||
        (previous && bounds && previous.x === bounds.x && previous.y === bounds.y &&
          previous.width === bounds.width && previous.height === bounds.height))
    ) return;
    const request = { bounds, scale };
    last = request;
    void send(bounds).catch((error) => {
      if (last === request) last = undefined;
      failed(error);
    });
  };
}
