/** Local diagnostics use a fixed field set, never API arguments or exception messages. */
export function inputDiagnostic(report: (message: string) => void, value: Record<string, unknown>) {
  const fields = [
    'component',
    'stage',
    'status',
    'reason',
    'id',
    'requestId',
    'session',
    'commandId',
    'appletId',
    'gesture',
    'source',
    'elapsedMs',
    'sinceRightReleaseMs',
    'sinceWheelMs',
    'revision',
    'rightHeld',
    'preparing',
    'expectedWindow',
    'submitted',
    'sentCount',
    'eventCount',
    'win32Error',
    'workerStarted',
  ];
  const safe: Record<string, unknown> = {};
  for (const key of fields) {
    const item = value[key];
    if (
      typeof item === 'string' ||
      typeof item === 'boolean' ||
      (typeof item === 'number' && Number.isFinite(item))
    )
      safe[key] = item;
  }
  for (const key of ['target', 'foreground']) {
    const item = value[key];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const window: Record<string, unknown> = {};
    for (const field of ['window', 'processId', 'threadId', 'windowClass', 'visible']) {
      const entry = (item as Record<string, unknown>)[field];
      if (
        typeof entry === 'string' ||
        typeof entry === 'boolean' ||
        (typeof entry === 'number' && Number.isFinite(entry))
      )
        window[field] = entry;
    }
    safe[key] = window;
  }
  if (Array.isArray(value.heldModifiers))
    safe.heldModifiers = value.heldModifiers.filter((key) =>
      ['Shift', 'Ctrl', 'Alt', 'LWin', 'RWin'].includes(key),
    );
  // Diagnostics must never interrupt input or trigger a second failure report.
  try {
    report(`[Input] ${JSON.stringify(safe)}`);
  } catch {}
}
