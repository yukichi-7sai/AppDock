/** Outbound HTTP diagnostics are local logs, separate from notifications and API results. */
import { auditEnabled, beginAudit } from '../logging/audit-log';
import { auditSecrets } from '../logging/audit-redaction';
import { logFailureDiagnostic } from '../logging/failure-diagnostics';
import { logMaskingEnabled, maskHttpError } from '../logging/log-privacy';
type ErrorLog = (source: string, message: string) => void;
let errorLog: ErrorLog | undefined;

export function setHttpErrorLog(log: ErrorLog | undefined) {
  errorLog = log;
}

/** Raw server error details are an independent, explicit diagnostic opt-in. */
export function logHttpJsonError(source: string, status: number, value: unknown): boolean {
  if (
    !value ||
    typeof value !== 'object' ||
    !Object.hasOwn(value, 'error') ||
    (value as { error: unknown }).error === null
  )
    return false;
  try {
    const error = (value as { error: unknown }).error;
    if (error === undefined) return false;
    const json = JSON.stringify(
      logMaskingEnabled('httpErrorLogMasking') ? maskHttpError(error) : error,
    );
    if (json === undefined) return false;
    errorLog?.(source, `HTTP ${status}\nresponse.error=${json}`);
  } catch {
    // A diagnostic must never change the request's result or recursively log its own failure.
  }
  return true;
}

/** Also supports transports that already collected a response, such as pinned HTTPS webhooks. */
export function logHttpErrorBody(source: string, status: number, body: string) {
  try {
    if (logHttpJsonError(source, status, JSON.parse(body))) return;
  } catch {
    // Non-JSON bodies (including proxy HTML) are not response.error.
  }
  if (status < 200 || status >= 400) {
    try {
      errorLog?.(source, `HTTP ${status}`);
    } catch {
      // Logging failures must not affect the operation.
    }
  }
}

/** Observe JSON error envelopes in SSE without changing or buffering the complete stream. */
export function httpJsonErrorEvents(source: string, status: number) {
  const decoder = new TextDecoder();
  let pending = '';
  const consume = () => {
    for (;;) {
      const boundary = /\r\n\r\n|\n\n|\r\r/.exec(pending);
      if (!boundary) return;
      const event = pending.slice(0, boundary.index);
      pending = pending.slice(boundary.index + boundary[0].length);
      const data = event
        .split(/\r\n|\n|\r/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).replace(/^ /, ''))
        .join('\n');
      if (data) logHttpErrorBody(source, status, data);
    }
  };
  return {
    write(chunk: Uint8Array) {
      pending += decoder.decode(chunk, { stream: true });
      consume();
    },
    end() {
      pending += decoder.decode();
      consume();
    },
  };
}

/** All host REST/fetch calls go through here, including injected Electron and fixture transports. */
export async function httpFetch<Args extends unknown[]>(
  source: string,
  transport: (...args: Args) => Promise<Response>,
  ...args: Args
): Promise<Response> {
  const cancellation = (): { cancelled?: boolean } => {
    try {
      const init = args[1] as RequestInit | undefined;
      const signal = init?.signal ?? (args[0] instanceof Request ? args[0].signal : undefined);
      if (signal?.aborted) return { cancelled: signal.reason?.name !== 'TimeoutError' };
    } catch {
      // Let the transport validate its inputs; diagnostic inspection must not replace that result.
    }
    return {};
  };
  let operation: ReturnType<typeof beginAudit> | undefined;
  try {
    if (auditEnabled()) {
      const input = args[0];
      const init = (args[1] && typeof args[1] === 'object' ? args[1] : {}) as RequestInit;
      const request = input instanceof Request ? input : undefined;
      const headers = new Headers(init.headers ?? request?.headers);
      const secrets = auditSecrets(headers);
      let body: unknown = init.body;
      if (typeof body === 'string') {
        try {
          body = JSON.parse(body);
        } catch {
          /* An operation's text body is still auditable. */
        }
      } else if (body !== undefined && !(body instanceof Uint8Array))
        body = { content: 'stream-or-form', recorded: false };
      operation = beginAudit({
        source,
        name: 'http.request',
        secrets,
        actor: { kind: 'host', name: 'AppDock', identitySource: 'host-observed' },
        destination: {
          kind: 'http',
          name: request?.url ?? String(input),
          identitySource: 'host-observed',
        },
        request: {
          method: init.method ?? request?.method ?? 'GET',
          contentType: headers.get('content-type'),
          body: body ?? (request?.body ? { recorded: false, reason: 'request-stream' } : undefined),
        },
      });
      operation.start();
    }
  } catch {
    /* Malformed fetch inputs still belong to the original transport's validation. */
  }
  let response: Response;
  try {
    response = await (operation ? operation.run(() => transport(...args)) : transport(...args));
  } catch (error) {
    logFailureDiagnostic(source, 'http.transport', error, cancellation());
    operation?.fail(error);
    operation?.releaseSecrets();
    throw error;
  }
  let observed = false;
  let failureObserved = false;
  const failedBody = (error: unknown) => {
    if (failureObserved) return;
    failureObserved = true;
    logFailureDiagnostic(source, 'http.body', error, {
      httpStatus: response.status,
      ...cancellation(),
    });
  };
  const complete = (value: unknown, bodyReceived = true) => {
    if (observed) return;
    observed = true;
    operation?.finish(value, {
      httpStatus: response.status,
      status: response.ok ? 'succeeded' : 'failed',
      evidence: { bodyReceived },
    });
    operation?.releaseSecrets();
  };
  if (!response.ok && (response.status < 300 || response.status >= 400)) {
    let body = '';
    try {
      // Keep the original response, status, headers and body available to its existing consumer.
      body = await response.clone().text();
    } catch (error) {
      failedBody(error);
      if (!observed) {
        observed = true;
        operation?.fail(error, { httpStatus: response.status, stage: 'body-incomplete' });
        operation?.releaseSecrets();
      }
      // Aborted, unreadable or absent error bodies still retain the HTTP status.
    }
    logHttpErrorBody(source, response.status, body);
    if (!failureObserved) complete(body, !!response.body);
  }
  if (observed) return response;
  if (response.body === null) {
    complete({ byteLength: 0, content: '[NO BODY]' }, false);
    return response;
  }
  operation?.emit({
    event: 'state',
    status: response.ok ? 'accepted' : 'failed',
    stage: 'response-headers',
    httpStatus: response.status,
    evidence: { bodyReceived: false, contentType: response.headers.get('content-type') },
  });
  // Observe the application's existing consumption instead of teeing or eagerly buffering it.
  let bodyMethodActive = 0;
  for (const method of ['json', 'text', 'arrayBuffer', 'blob'] as const) {
    try {
      const consume = response[method].bind(response);
      Object.defineProperty(response, method, {
        configurable: true,
        value: async () => {
          bodyMethodActive++;
          try {
            const value = await consume();
            const result =
              method === 'arrayBuffer'
                ? { byteLength: (value as ArrayBuffer).byteLength, content: '[BINARY]' }
                : method === 'blob'
                  ? {
                      byteLength: (value as Blob).size,
                      mimeType: (value as Blob).type,
                      content: '[BINARY]',
                    }
                  : value;
            complete(result);
            return value;
          } catch (error) {
            failedBody(error);
            if (!observed) {
              observed = true;
              operation?.fail(error, { httpStatus: response.status, stage: 'body-incomplete' });
              operation?.releaseSecrets();
            }
            throw error;
          } finally {
            bodyMethodActive--;
          }
        },
      });
    } catch {
      operation?.emit({ event: 'state', status: 'unknown', stage: 'body-observer-unavailable' });
    }
  }
  // Observe a reader or async iterator without acquiring a second reader or
  // altering the consumer's buffering, lock, or cancellation behavior.
  let byteLength = 0;
  let cancelling = 0;
  const streamFailure = (error: unknown) => {
    if (observed) return;
    failedBody(error);
    observed = true;
    operation?.fail(error, {
      httpStatus: response.status,
      stage: 'body-incomplete',
      evidence: { receivedBytes: byteLength },
    });
    operation?.releaseSecrets();
  };
  const observeRead = async <T extends { done?: boolean; value?: Uint8Array }>(
    read: () => Promise<T>,
  ): Promise<T> => {
    try {
      const result = await read();
      byteLength += result.value?.byteLength ?? 0;
      if (result.done && !bodyMethodActive && !cancelling)
        complete({
          byteLength,
          content: '[STREAM]',
          contentType: response.headers.get('content-type'),
        });
      return result;
    } catch (error) {
      streamFailure(error);
      throw error;
    }
  };
  const observeCancel = async <T>(cancel: () => Promise<T>): Promise<T> => {
    cancelling++;
    try {
      const result = await cancel();
      if (!observed) {
        observed = true;
        operation?.emit({
          event: 'state',
          status: 'cancelled',
          stage: 'body-incomplete',
          httpStatus: response.status,
          evidence: { receivedBytes: byteLength },
        });
        operation?.releaseSecrets();
      }
      return result;
    } catch (error) {
      streamFailure(error);
      throw error;
    } finally {
      cancelling--;
    }
  };
  try {
    const stream = response.body;
    const getReader = stream.getReader.bind(stream);
    Object.defineProperty(stream, 'getReader', {
      configurable: true,
      value: (...params: unknown[]) => {
        const reader = (
          getReader as (...args: unknown[]) => ReadableStreamDefaultReader<Uint8Array>
        )(...params);
        try {
          const read = reader.read.bind(reader);
          const cancel = reader.cancel.bind(reader);
          Object.defineProperty(reader, 'read', {
            configurable: true,
            value: (...values: unknown[]) =>
              observeRead(() =>
                (read as (...args: unknown[]) => ReturnType<typeof read>)(...values),
              ),
          });
          Object.defineProperty(reader, 'cancel', {
            configurable: true,
            value: (reason?: unknown) => observeCancel(() => cancel(reason)),
          });
        } catch {
          operation?.emit({
            event: 'state',
            status: 'unknown',
            stage: 'reader-observer-unavailable',
          });
        }
        return reader;
      },
    });
    const cancel = stream.cancel.bind(stream);
    Object.defineProperty(stream, 'cancel', {
      configurable: true,
      value: (reason?: unknown) =>
        stream.locked ? cancel(reason) : observeCancel(() => cancel(reason)),
    });
    type Values = (options?: { preventCancel?: boolean }) => AsyncIterableIterator<Uint8Array>;
    const iterable = stream as typeof stream & { values?: Values; [Symbol.asyncIterator]?: Values };
    if (iterable.values && iterable[Symbol.asyncIterator]) {
      const values = iterable.values.bind(stream);
      const iterate: Values = (options) => {
        const iterator = values(options);
        try {
          const next = iterator.next.bind(iterator);
          const finish = iterator.return?.bind(iterator);
          Object.defineProperty(iterator, 'next', {
            configurable: true,
            value: (...args: [] | [undefined]) => observeRead(() => next(...args)),
          });
          if (finish)
            Object.defineProperty(iterator, 'return', {
              configurable: true,
              value: (...args: Parameters<NonNullable<typeof iterator.return>>) =>
                options?.preventCancel ? finish(...args) : observeCancel(() => finish(...args)),
            });
        } catch {
          operation?.emit({
            event: 'state',
            status: 'unknown',
            stage: 'iterator-observer-unavailable',
          });
        }
        return iterator;
      };
      Object.defineProperty(stream, 'values', { configurable: true, value: iterate });
      Object.defineProperty(stream, Symbol.asyncIterator, { configurable: true, value: iterate });
    }
  } catch {
    operation?.emit({ event: 'state', status: 'unknown', stage: 'stream-observer-unavailable' });
  }
  return response;
}
