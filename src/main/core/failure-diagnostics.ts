import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { captureAuditLink } from './audit-log';

type DiagnosticLog = (
  level: 'debug' | 'info' | 'warn' | 'error',
  source: string,
  message: string,
) => void;
let output: DiagnosticLog | undefined;

export function setFailureDiagnosticLog(log?: DiagnosticLog) {
  output = log;
}

const identifier = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z_$][A-Za-z0-9_.$:-]*$/.test(value);
const integer = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value);

/** Only typed codes cross this boundary; never record exception text, paths or request data. */
export function failureDetails(error: unknown, seen = new Set<object>()): Record<string, unknown> {
  if (!error || typeof error !== 'object' || seen.has(error)) return {};
  seen.add(error);
  const value = error as Record<string, unknown>;
  const detail: Record<string, unknown> = {};
  try {
    const type = value.exceptionType ?? value.name;
    if (
      typeof type === 'string' &&
      /^(?:[A-Za-z0-9_.]+Error|[A-Za-z0-9_.]+Exception|Error)$/.test(type)
    )
      detail.type = type;
    if (
      integer(value.code) ||
      (typeof value.code === 'string' && /^[A-Z][A-Z0-9_.-]*$/.test(value.code))
    )
      detail.code = value.code;
    // Electron exposes this fixed Chromium token in Error.message rather than Error.code.
    if (detail.code === undefined && typeof value.message === 'string') {
      const electron = /^net::(ERR_[A-Z0-9_]+)(?:$|\s)/.exec(value.message);
      if (electron) detail.code = electron[1];
    }
    for (const key of ['errno', 'nativeCode', 'win32Error', 'hresult', 'exitCode', 'httpStatus'])
      if (integer(value[key])) detail[key] = value[key];
    if (integer(value.hresult))
      detail.hresultHex = '0x' + (value.hresult >>> 0).toString(16).toUpperCase().padStart(8, '0');
    if (identifier(value.syscall)) detail.syscall = value.syscall;
    if (identifier(value.signal)) detail.signal = value.signal;
    const cause = failureDetails(value.cause, seen);
    if (Object.keys(cause).length) detail.cause = cause;
    if (Array.isArray(value.errors)) {
      const errors = value.errors.map((entry) => failureDetails(entry, seen));
      if (errors.some((entry) => Object.keys(entry).length)) detail.errors = errors;
    }
    const data = value.data;
    const diagnostic = failureDetails(
      value.diagnostic ??
        (data && typeof data === 'object'
          ? (data as Record<string, unknown>).diagnostic
          : undefined),
      seen,
    );
    if (Object.keys(diagnostic).length) detail.diagnostic = diagnostic;
  } catch {
    // A malformed exception/getter must not replace the original failure.
  }
  return detail;
}

export function failureCancelled(error: unknown): boolean {
  try {
    const value = error as { code?: unknown; name?: unknown } | null;
    return value?.name === 'AbortError' || ['ABORT_ERR', 'CANCELLED'].includes(String(value?.code));
  } catch {
    return false;
  }
}

export interface FailureContext {
  level?: 'debug' | 'warn' | 'error';
  worker?: string;
  nativeStage?: string;
  operation?: string;
  receiver?: string;
  requestId?: string;
  rpcRequestId?: string | number;
  session?: string;
  commandId?: string;
  port?: number;
  httpStatus?: number;
  exitCode?: number | null;
  signal?: string | null;
  submitted?: boolean;
  sentCount?: number;
  eventCount?: number;
  attempt?: number;
  cancelled?: boolean;
}

function hasCode(detail: Record<string, unknown>): boolean {
  return Object.entries(detail).some(([key, value]) =>
    ['code', 'errno', 'nativeCode', 'win32Error', 'hresult', 'exitCode'].includes(key)
      ? value !== undefined
      : Array.isArray(value)
        ? value.some((entry) => entry && typeof entry === 'object' && hasCode(entry))
        : !!value && typeof value === 'object' && hasCode(value as Record<string, unknown>),
  );
}

/** Additional local evidence, never a notification, retry, deadline or public error response. */
export function logFailureDiagnostic(
  source: string,
  stage: string,
  error: unknown,
  context: FailureContext = {},
) {
  if (!output) return;
  try {
    const detail = failureDetails(error);
    const cancelled = context.cancelled ?? failureCancelled(error);
    const safe: Record<string, unknown> = {
      stage,
      status: cancelled ? 'cancelled' : 'failed',
      ...detail,
      codeAvailable: hasCode(detail),
    };
    for (const [key, value] of Object.entries(context)) {
      if (
        ![
          'worker',
          'nativeStage',
          'operation',
          'receiver',
          'requestId',
          'rpcRequestId',
          'session',
          'commandId',
          'port',
          'httpStatus',
          'exitCode',
          'signal',
          'submitted',
          'sentCount',
          'eventCount',
          'attempt',
        ].includes(key)
      )
        continue;
      if (
        (typeof value === 'string' && /^[A-Za-z0-9_.:-]+$/.test(value)) ||
        integer(value) ||
        typeof value === 'boolean'
      )
        safe[key] = value;
    }
    safe.codeAvailable = hasCode(safe);
    const link = captureAuditLink();
    if (link) {
      safe.traceId = link.traceId;
      safe.operationId = link.operationId;
    }
    output(
      cancelled ? 'debug' : (context.level ?? 'error'),
      source,
      '[Failure] ' + JSON.stringify(safe),
    );
  } catch {
    // Logging must not change an outcome or recursively report another failure.
  }
}

/** Host-owned workers emit typed JSON; arbitrary stderr is represented without its contents. */
export function observeNativeStderr(
  stream: Readable,
  source: string,
  worker: string,
  receiveDiagnostic?: (diagnostic: unknown) => void,
) {
  const lines = createInterface({ input: stream });
  lines.on('error', (error) =>
    logFailureDiagnostic(source, 'worker.stderr-read', error, { worker, level: 'debug' }),
  );
  let unknownReported = false;
  lines.on('line', (line) => {
    let detail: unknown = { code: 'NATIVE_STDERR' };
    let typed = false;
    try {
      const value: unknown = JSON.parse(line);
      if (value && typeof value === 'object' && 'diagnostic' in value) {
        if (receiveDiagnostic) {
          receiveDiagnostic(value.diagnostic);
          return;
        }
        detail = value;
        typed = true;
      }
    } catch {
      // Never copy raw exception text, paths, arguments or credentials into this diagnostic.
    }
    if (!typed && unknownReported) return;
    if (!typed) unknownReported = true;
    logFailureDiagnostic(source, 'worker.stderr', detail, {
      worker,
      level: typed ? 'warn' : 'debug',
    });
  });
  return lines;
}
