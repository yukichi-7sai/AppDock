import { hostText, type HostTextValues } from '../../../shared/i18n';
import { hostResources } from '#host-translations';
import { execFile, execFileSync, type ExecFileOptions } from 'node:child_process';

type NativeTextKey = `native.${string}`;
function isNativeKey(key: unknown): key is NativeTextKey {
  return typeof key === 'string' && key.startsWith('native.');
}

/** Called only for data from host-owned native processes, never for Applet RPC. */
export function nativeMessage(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const message = value as { hostTextKey?: unknown; values?: unknown };
  if (
    !isNativeKey(message.hostTextKey) ||
    !message.values ||
    typeof message.values !== 'object' ||
    Array.isArray(message.values)
  )
    return undefined;
  if (
    Object.values(message.values).some(
      (v) => typeof v !== 'string' && (typeof v !== 'number' || !Number.isFinite(v)),
    )
  )
    return undefined;
  return hostText(message.hostTextKey, message.values as HostTextValues, undefined);
}

export function translateNativePayload(value: unknown): unknown {
  const message = nativeMessage(value);
  if (message !== undefined) return message;
  if (Array.isArray(value)) return value.map(translateNativePayload);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, translateNativePayload(item)]),
  );
}

export function nativeRpcMessage(message: unknown): unknown {
  const translated = translateNativePayload(message);
  if (
    message &&
    typeof message === 'object' &&
    'error' in message &&
    message.error &&
    typeof message.error === 'object' &&
    'data' in message.error
  ) {
    const data = (message.error as { data?: unknown }).data;
    const nested =
      data && typeof data === 'object' && 'message' in data
        ? (data as { message?: unknown }).message
        : undefined;
    const error = nativeMessage(data) ?? nativeMessage(nested);
    if (
      error !== undefined &&
      translated &&
      typeof translated === 'object' &&
      'error' in translated &&
      translated.error &&
      typeof translated.error === 'object'
    )
      (translated.error as { message?: string }).message = error;
  }
  return translated;
}

export function nativeLogLine(line: string): string {
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === 'string' ? value : (nativeMessage(value) ?? line);
  } catch {
    return line;
  }
}

export function nativeMessages() {
  return Object.fromEntries(
    [...new Set(Object.values(hostResources).flatMap((dictionary) => Object.keys(dictionary)))]
      .filter(isNativeKey)
      .map((key) => [key, hostText(key, undefined, undefined)]),
  );
}

function helperError(error: Error, stderr: string): Error {
  const line = stderr.trim();
  if (line) error.message = nativeLogLine(line);
  return error;
}

/** The helper snapshots templates before it reads or replaces any package files. */
export function executeNativeHelper(
  executable: string,
  args: string[],
  options: ExecFileOptions = {},
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      executable,
      ['--host-messages-stdin', ...args],
      { ...options, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error) reject(helperError(error, String(stderr)));
        else resolve({ stdout: String(stdout), stderr: String(stderr) });
      },
    );
    child.stdin?.on('error', () => {}); // The execFile completion owns launch/early-exit errors.
    child.stdin?.end(JSON.stringify(nativeMessages()) + '\n');
  });
}

export function recoverNativeUpdate(
  executable: string,
  base: string,
  state: string,
): { operationId: string; kind: 'pending'; errorCode: number }
  | { operationId: string; kind: 'retained' }
  | undefined {
  try {
    const output = execFileSync(executable, ['--host-messages-stdin', '--recover', base, state], {
      windowsHide: true,
      input: JSON.stringify(nativeMessages()) + '\n',
      encoding: 'utf8',
    });
    if (!output.trim()) return;
    const status = JSON.parse(output);
    if (typeof status?.operationId !== 'string' || !/^[a-f0-9-]{36}$/i.test(status.operationId))
      throw Error(hostText('native.package.recoveryRequired'));
    if (status.cleanupPending === true && Number.isInteger(status.errorCode))
      return { operationId: status.operationId, kind: 'pending', errorCode: status.errorCode };
    if (status.backupRetained === true)
      return { operationId: status.operationId, kind: 'retained' };
    throw Error(hostText('native.package.recoveryRequired'));
  } catch (error) {
    if (error instanceof Error)
      throw helperError(error, String((error as { stderr?: unknown }).stderr ?? ''));
    throw error;
  }
}
