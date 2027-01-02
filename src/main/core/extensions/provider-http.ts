import { ProviderError } from '../../../shared/providers';
import { hostText } from '../../../shared/i18n';
import { jsonObject } from '../../../shared/custom-commands';
import { httpFetch } from '../runtime/http-client';
import type { ProviderAuthorizationLifetime } from './service-providers';

type ProviderHttpRequest = {
  owner: string;
  generation: string;
  controller: AbortController;
  authorization: ProviderAuthorizationLifetime;
  onRevoke(): void;
  reader?: ReadableStreamDefaultReader<Uint8Array>;
  reading?: boolean;
};

/** Pull-based byte streaming keeps the host's Windows proxy and certificate policy. */
export class ProviderHttp {
  private requests = new Map<string, ProviderHttpRequest>();
  constructor(private fetcher: typeof fetch) {}
  async invoke(
    owner: string,
    generation: string,
    method: string,
    p: Record<string, unknown>,
    authorization?: ProviderAuthorizationLifetime,
  ) {
    if (typeof p.id !== 'string' || !/^[a-f0-9-]{36}$/.test(p.id))
      throw new ProviderError('INVALID_ARGUMENT', hostText('services.providers.invalidResponse'));
    const key = owner + '/' + p.id;
    if (method === 'open') {
      let url: URL;
      try {
        if (typeof p.url !== 'string') throw Error('invalid url');
        url = new URL(p.url);
      } catch {
        throw new ProviderError('INVALID_ARGUMENT', hostText('services.providers.invalidResponse'));
      }
      if (!jsonObject(p.init))
        throw new ProviderError('INVALID_ARGUMENT', hostText('services.providers.invalidResponse'));
      const init = p.init;
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        typeof init.method !== 'string' ||
        !['GET', 'POST', 'DELETE'].includes(init.method) ||
        !Array.isArray(init.headers) ||
        init.headers.some(
          (pair: unknown) =>
            !Array.isArray(pair) || pair.length !== 2 || pair.some((v) => typeof v !== 'string'),
        ) ||
        (init.body !== undefined && typeof init.body !== 'string') ||
        this.requests.has(key) ||
        !authorization?.valid() ||
        authorization.signal.aborted
      )
        throw new ProviderError('INVALID_ARGUMENT', hostText('services.providers.invalidResponse'));
      const request: ProviderHttpRequest = {
        owner,
        generation,
        controller: new AbortController(),
        authorization,
        onRevoke: () => this.cancel(key, request),
      };
      this.requests.set(key, request);
      authorization.signal.addEventListener('abort', request.onRevoke, { once: true });
      try {
        const response = await httpFetch(owner, this.fetcher, url.toString(), {
          method: init.method,
          headers: init.headers as [string, string][],
          ...(init.body === undefined ? {} : { body: Buffer.from(init.body, 'base64') }),
          redirect: 'error',
          signal: request.controller.signal,
        });
        if (!this.active(key, request)) {
          const staleReader = response.body?.getReader();
          void staleReader?.cancel().catch(() => {});
          throw Error('stale provider request');
        }
        request.reader = response.body?.getReader();
        return {
          status: response.status,
          statusText: response.statusText,
          headers: [...response.headers],
          hasBody: !!response.body,
        };
      } catch {
        this.cancel(key, request);
        throw new ProviderError(
          'CONNECTION_FAILED',
          hostText('services.providers.connectionFailed'),
        );
      }
    }
    const request = this.requests.get(key);
    if (!request || request.generation !== generation) {
      if (method === 'cancel') return null;
      throw new ProviderError('NOT_FOUND', hostText('services.providers.revoked'));
    }
    if (method === 'cancel') {
      this.cancel(key, request);
      return null;
    }
    if (method !== 'read' || request.reading)
      throw new ProviderError('INVALID_ARGUMENT', hostText('services.providers.invalidResponse'));
    if (!request.authorization.valid()) {
      this.cancel(key, request);
      throw new ProviderError('NOT_FOUND', hostText('services.providers.revoked'));
    }
    request.reading = true;
    try {
      const chunk = await request.reader?.read();
      if (!this.active(key, request)) throw Error('stale provider request');
      if (!chunk || chunk.done) {
        this.cancel(key, request);
        return { done: true };
      }
      return { done: false, data: Buffer.from(chunk.value).toString('base64') };
    } catch {
      this.cancel(key, request);
      throw new ProviderError('CONNECTION_FAILED', hostText('services.providers.connectionFailed'));
    } finally {
      request.reading = false;
    }
  }
  private active(key: string, request: ProviderHttpRequest) {
    return this.requests.get(key) === request && request.authorization.valid();
  }
  private cancel(key: string, request: ProviderHttpRequest) {
    if (this.requests.get(key) !== request) return;
    this.requests.delete(key);
    request.authorization.signal.removeEventListener('abort', request.onRevoke);
    request.controller.abort();
    void request.reader?.cancel().catch(() => {});
  }
  stop(owner: string, generation: string) {
    for (const [key, r] of this.requests)
      if (r.owner === owner && r.generation === generation) this.cancel(key, r);
  }
  close() {
    for (const [key, r] of this.requests) this.cancel(key, r);
  }
}
