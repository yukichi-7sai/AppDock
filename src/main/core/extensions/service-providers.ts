import { randomUUID } from 'node:crypto';
import type { ProviderRequest, ServiceProviderDeclaration } from '../../../shared/providers';
import { ProviderError } from '../../../shared/providers';
import { hostText } from '../../../shared/i18n';
import { captureAuditLink } from '../logging/audit-log';

export interface ProviderEndpoint {
  id: string;
  generation: string;
  available(): boolean;
  services: ServiceProviderDeclaration[];
  request(request: ProviderRequest, signal: AbortSignal): Promise<unknown>;
  revoke(authorization: string): void;
}
export interface ProviderActor {
  owner: string;
  kind: 'host' | 'applet' | 'mcp';
  external: boolean;
  management?: boolean;
}
export interface ProviderAuthorizationLifetime {
  signal: AbortSignal;
  valid(): boolean;
}
interface Authorization {
  endpoint: ProviderEndpoint;
  actor: ProviderActor;
  valid(): boolean;
  controller: AbortController;
  retained: boolean;
  requestId: string;
  permission: 'read' | 'write' | 'execute' | 'local';
  audit?: ReturnType<typeof captureAuditLink>;
  retainedValid?: () => boolean;
}
/** Routes a declared service without allowing the worker to choose its caller. */
export class ServiceProviders {
  private endpoints = new Map<string, ProviderEndpoint>();
  private authorizations = new Map<string, Authorization>();
  register(endpoint: ProviderEndpoint) {
    const old = this.endpoints.get(endpoint.id);
    if (old && old.generation !== endpoint.generation) this.remove(endpoint.id, old.generation);
    this.endpoints.set(endpoint.id, endpoint);
    this.reconcile();
  }
  remove(id: string, generation: string) {
    if (this.endpoints.get(id)?.generation !== generation) return;
    this.endpoints.delete(id);
    this.reconcile();
  }
  resolve(contract: string): ProviderEndpoint {
    const candidates = [...this.endpoints.values()].filter(
      (e) => e.available() && e.services.some((s) => s.contract === contract),
    );
    if (candidates.length !== 1)
      throw new ProviderError(
        candidates.length ? 'PROVIDER_CONFLICT' : 'PROVIDER_UNAVAILABLE',
        hostText(
          candidates.length ? 'services.providers.conflict' : 'services.providers.unavailable',
        ),
      );
    return candidates[0];
  }
  private active(a: Authorization) {
    try {
      return (
        this.endpoints.get(a.endpoint.id) === a.endpoint &&
        a.endpoint.available() &&
        a.valid() &&
        !a.controller.signal.aborted
      );
    } catch {
      return false;
    }
  }
  private findAuthorization(id: string, generation: string, token: string) {
    const a = this.authorizations.get(token);
    return a?.endpoint.id === id && a.endpoint.generation === generation ? a : undefined;
  }
  authorizationLifetime(
    id: string,
    generation: string,
    token: string,
  ): ProviderAuthorizationLifetime | undefined {
    const a = this.findAuthorization(id, generation, token);
    if (a) return { signal: a.controller.signal, valid: () => this.active(a) };
  }
  check(id: string, generation: string, token: string, retain = false): ProviderActor {
    const a = this.findAuthorization(id, generation, token);
    if (!a || !this.active(a))
      throw new ProviderError('API_DISABLED', hostText('services.providers.revoked'));
    if (retain) {
      a.retained = true;
      if (a.retainedValid) a.valid = a.retainedValid;
    }
    return { ...a.actor };
  }
  permit(id: string, generation: string, token: string, permission: 'write' | 'execute' | 'local') {
    const actor = this.check(id, generation, token);
    const granted = this.authorizations.get(token)!.permission;
    if (granted !== 'local' && granted !== permission)
      throw new ProviderError('API_DISABLED', hostText('services.providers.revoked'));
    return actor;
  }
  auditLink(id: string, generation: string, token: string) {
    this.check(id, generation, token);
    return this.authorizations.get(token)?.audit;
  }
  release(id: string, generation: string, token: string) {
    const a = this.findAuthorization(id, generation, token);
    if (!a) return;
    this.authorizations.delete(token);
    a.controller.abort();
  }
  async call(
    contract: string,
    method: string,
    params: Record<string, unknown>,
    actor: ProviderActor,
    valid: () => boolean,
    signal?: AbortSignal,
    permission: Authorization['permission'] = 'read',
    retainedValid?: () => boolean,
  ): Promise<unknown> {
    const endpoint = this.resolve(contract);
    if (!endpoint.services.some((s) => s.contract === contract && s.methods.includes(method)))
      throw new ProviderError('NOT_FOUND', hostText('services.providers.methodMissing'));
    const token = randomUUID(),
      controller = new AbortController();
    const authorization: Authorization = {
      endpoint,
      actor: { ...actor },
      valid,
      controller,
      retained: false,
      requestId: randomUUID(),
      permission,
      audit: captureAuditLink(),
      retainedValid,
    };
    this.authorizations.set(token, authorization);
    const abort = () => {
      if (!authorization.retained) {
        controller.abort();
        endpoint.revoke(token);
      }
    };
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    try {
      this.check(endpoint.id, endpoint.generation, token);
      const value = await endpoint.request(
        {
          requestId: authorization.requestId,
          authorization: token,
          method,
          params: structuredClone(params),
          actor: { ...actor },
        },
        controller.signal,
      );
      this.check(endpoint.id, endpoint.generation, token);
      return value;
    } finally {
      signal?.removeEventListener('abort', abort);
      if (!authorization.retained) this.release(endpoint.id, endpoint.generation, token);
    }
  }
  reconcile() {
    for (const [token, a] of this.authorizations) {
      const conflict = a.endpoint.services.some((s) => {
        try {
          return this.resolve(s.contract) !== a.endpoint;
        } catch {
          return true;
        }
      });
      if (!this.active(a) || conflict) {
        a.controller.abort();
        a.endpoint.revoke(token);
        this.authorizations.delete(token);
      }
    }
  }
  close() {
    this.endpoints.clear();
    this.reconcile();
  }
}
