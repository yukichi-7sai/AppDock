import { hostText } from '../../../shared/i18n';
import { logHttpErrorBody } from '../../core/runtime/http-client';
import type { McpToolModuleRegistry } from './mcp-tool-modules';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { timingSafeEqual, randomUUID } from 'node:crypto';
import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { AutomationError } from '../../core/automation/automation-api';
import type { ConnectionScope, McpAuthentication } from '../../../shared/automation';
import { isLocalClient, validMcpHeaders } from './automation-network';
import type { McpEventProvider } from './mcp-event-provider';
import type { McpInvocationOrigin } from '../../core/commands/command-contexts';
import { modernRequest, modernResponse } from './mcp-modern';
import { beginAudit, auditEntity, withoutAuditLink, type AuditSink } from '../../core/logging/audit-log';
import { toolAuditInput } from '../../core/logging/log-privacy';
import type { AuditEntity } from '../../../shared/audit-log';

function body(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let settled = false;
    const cleanup = () => {
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onAborted);
      req.off('close', onClose);
    };
    const succeed = (value: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const onData = (chunk: Buffer) => chunks.push(chunk);
    const onEnd = () => {
      try {
        succeed(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        fail(Error('INVALID_JSON'));
      }
    };
    const onError = (error: Error) => fail(error);
    const onAborted = () => fail(Error('ABORTED'));
    const onClose = () => {
      if (!req.complete) fail(Error('ABORTED'));
    };
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
    req.on('close', onClose);
  });
}
export class AutomationMcp {
  private server?: http.Server;
  private requests = new Set<Server>();
  private accepting = false;
  private epoch = 0;
  private probe?: { id: string; seen: boolean };
  private unsubscribeModules?: () => void;
  port = 0;
  constructor(
    private modules: McpToolModuleRegistry,
    private token: () => string,
    private connected: (local: boolean) => void,
    private version: string,
    private audit: AuditSink = () => {},
    private events?: McpEventProvider,
    private origin?: () => McpInvocationOrigin,
    private sharedRequests = new Set<Server>(),
    private entrypointId = 'automation',
  ) {}
  activate() {
    if (this.server?.listening) this.accepting = true;
  }
  async verifyLoopback() {
    const probe = { id: randomUUID(), seen: false };
    this.probe = probe;
    try {
      await new Promise<void>((resolve, reject) => {
        const request = http.request(
          {
            hostname: '127.0.0.1',
            port: this.port,
            path: '/mcp',
            method: 'POST',
            agent: false,
            signal: AbortSignal.timeout(1500),
            headers: {
              Authorization: `Bearer ${this.token()}`,
              'x-appdock-startup-probe': probe.id,
            },
          },
          (response) => {
            const chunks: Buffer[] = [];
            response.on('data', (chunk: Buffer) => chunks.push(chunk));
            response.on('end', () => {
              const status = response.statusCode ?? 0;
              if (status !== 204 || !probe.seen)
                logHttpErrorBody('automation', status, Buffer.concat(chunks).toString('utf8'));
              if (status === 204 && probe.seen) resolve();
              else
                reject(
                  Object.assign(Error('LOOPBACK_MISMATCH'), {
                    code: 'LOOPBACK_MISMATCH',
                    httpStatus: status,
                  }),
                );
            });
            response.on('error', reject);
          },
        );
        request.on('error', reject);
        request.setTimeout(1500, () =>
          request.destroy(Object.assign(Error('LOOPBACK_TIMEOUT'), { code: 'LOOPBACK_TIMEOUT' })),
        );
        request.end();
      });
    } finally {
      this.probe = undefined;
    }
  }
  async start(
    port: number,
    scope: ConnectionScope = 'local',
    hostnames: () => string[] = () => [],
    deferred = false,
    authentication: () => McpAuthentication = () => 'bearer',
  ) {
    // Loading is synchronous so stop/reconfigure cannot overtake an unfinished load.
    this.unsubscribeModules ??= this.modules.subscribe(() => {
      for (const request of this.requests) void request.sendToolListChanged().catch(() => {});
    });
    const { Server, StreamableHTTPServerTransport, CallToolRequestSchema, ListToolsRequestSchema } =
      require('./mcp-server-sdk') as typeof import('./mcp-server-sdk');
    const epoch = ++this.epoch;
    const current = () => this.accepting && this.epoch === epoch;
    const receive = async (req: IncomingMessage, res: ServerResponse) => {
      const actor: AuditEntity = {
        kind: 'mcp',
        entrypointId: this.entrypointId,
        remoteAddress: req.socket.remoteAddress,
        remotePort: req.socket.remotePort,
        identitySource: 'host-observed',
      };
      let protocol: ReturnType<typeof beginAudit> | undefined;
      const fail = (status: number) => {
        const record =
          protocol ??
          beginAudit({ source: 'automation', name: 'mcp.http', actor, metadataOnly: true }, this.audit);
        record.emit({
          event: 'rejection',
          status: status === 401 || status === 403 ? 'denied' : 'failed',
          httpStatus: status,
          error: { code: `HTTP_${status}` },
          evidence: { method: req.method, bodyRecorded: false },
        });
        if (res.destroyed || res.writableEnded) return;
        if (!res.headersSent)
          res.writeHead(status, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
        res.end(http.STATUS_CODES[status]);
      };
      const probe = this.probe;
      const probing =
        !this.accepting &&
        this.epoch === epoch &&
        probe &&
        req.headers['x-appdock-startup-probe'] === probe.id &&
        isLocalClient(req.socket.remoteAddress) &&
        req.method === 'POST';
      if (!current() && !probing) return fail(503);
      if (req.url !== '/mcp') return fail(404);
      const validHeaders = () => validMcpHeaders(req, this.port, scope, hostnames());
      if (!validHeaders()) return fail(403);
      const authorization = Buffer.from(req.headers.authorization ?? '');
      const mode = authentication();
      const authorized = () => {
        if (mode !== authentication()) return false;
        // The internal startup probe always verifies the stored credential.
        if (mode === 'none' && !probing) return true;
        const expected = Buffer.from(`Bearer ${this.token()}`);
        return authorization.length === expected.length && timingSafeEqual(authorization, expected);
      };
      if (!authorized()) return fail(401);
      if (probing) {
        probe.seen = true;
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return fail(405);
      }
      if (!req.headers['content-type']?.startsWith('application/json')) return fail(415);
      if (this.sharedRequests.size >= 8) return fail(429);
      const sdk = new Server(
        { name: 'AppDock', version: this.version },
        {
          capabilities: { tools: { listChanged: true } },
          instructions: hostText('mcp.server.instructions'),
        },
      );
      this.requests.add(sdk);
      this.sharedRequests.add(sdk);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      let disposed = false;
      const dispose = () => {
        if (disposed) return;
        disposed = true;
        this.requests.delete(sdk);
        this.sharedRequests.delete(sdk);
        void sdk.close().catch(() => {});
      };
      res.on('close', dispose);
      sdk.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: this.modules.list() }));
      const callTool = async (request: {
        params: { name: string; arguments?: Record<string, unknown> };
      }) => {
        const name = request.params.name;
        const moduleId = this.modules.moduleId(name);
        const requestId = randomUUID();
        const record = beginAudit(
          {
            name: 'mcp.tool.call',
            actor,
            requestId,
            ...toolAuditInput(
              name,
              moduleId ? this.modules.owner(moduleId) : undefined,
              request.params.arguments,
            ),
            metadataOnly: !moduleId,
            targets: moduleId
              ? [auditEntity('mcp-module', moduleId), auditEntity('mcp-tool', name)]
              : undefined,
            authentication: { mode, result: 'passed' },
            secrets: [this.token()],
          },
          this.audit,
        );
        record.start();
        return record.run(async () => {
          try {
            if (!current() || !validHeaders())
              throw new AutomationError(
                'NOT_READY',
                hostText('services.automationMcp.settingsChanged'),
              );
            if (!authorized())
              throw new AutomationError(
                'NOT_READY',
                hostText('services.automationMcp.credentialsChanged'),
              );
            const value = await this.modules.call(name, request.params.arguments ?? {}, {
              origin: this.origin?.() ?? { kind: 'mcp' },
              audit: record.link(),
              inputRequestId: requestId,
            });
            record.finish(value, { status: value.accepted === true ? 'accepted' : 'succeeded' });
            return {
              content: [{ type: 'text', text: JSON.stringify(value) }],
              structuredContent: value,
            };
          } catch (error) {
            const value = {
              code: error instanceof AutomationError ? error.code : 'INTERNAL_ERROR',
              message:
                error instanceof AutomationError
                  ? error.message
                  : hostText('services.automationMcp.failed'),
            };
            record.fail(value);
            return {
              isError: true,
              content: [{ type: 'text', text: JSON.stringify(value) }],
            };
          }
        });
      };
      sdk.setRequestHandler(CallToolRequestSchema, callTool);
      try {
        const data = await body(req);
        if (!current() || !validHeaders()) {
          fail(403);
          dispose();
          return;
        }
        if (!authorized()) {
          fail(401);
          dispose();
          return;
        }
        const envelope =
          data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
        const envelopeParams =
          envelope.params && typeof envelope.params === 'object'
            ? (envelope.params as Record<string, unknown>)
            : undefined;
        const client =
          envelopeParams?.clientInfo && typeof envelopeParams.clientInfo === 'object'
            ? (envelopeParams.clientInfo as Record<string, unknown>)
            : undefined;
        if (client)
          actor.client = {
            name: typeof client.name === 'string' ? client.name : undefined,
            version: typeof client.version === 'string' ? client.version : undefined,
            identitySource: 'self-reported',
          };
        const known = [
          'initialize',
          'notifications/initialized',
          'ping',
          'tools/list',
          'tools/call',
          'server/discover',
          'events/list',
          'events/subscribe',
          'events/unsubscribe',
        ];
        const method =
          typeof envelope.method === 'string' && known.includes(envelope.method)
            ? envelope.method
            : 'unknown';
        protocol = beginAudit(
          {
            source: 'automation',
            name: `mcp.${method}`,
            actor,
            rpcRequestId:
              typeof envelope.id === 'string' || typeof envelope.id === 'number'
                ? envelope.id
                : undefined,
            request: envelope.params,
            metadataOnly: method === 'unknown' || method === 'tools/call',
            authentication: { mode, result: 'passed' },
            secrets: [this.token()],
          },
          this.audit,
        );
        protocol.start();
        res.once('close', () => {
          if (!res.writableFinished)
            protocol?.emit({
              event: 'state',
              status: 'unknown',
              stage: 'connection-closed',
              evidence: { clientReceived: 'unconfirmed' },
            });
        });
        await protocol.run(async () => {
          if (modernRequest(data, req)) {
            const reply = await modernResponse(data, req, {
              version: this.version,
              events: this.events,
              tools: () => this.modules.list(),
              callTool,
            });
            protocol!.finish(reply.body, {
              httpStatus: reply.status,
              status: reply.status >= 400 || 'error' in reply.body ? 'failed' : 'succeeded',
            });
            if (!res.destroyed && !res.writableEnded) {
              res.writeHead(reply.status, {
                'Content-Type': 'application/json',
                'Cache-Control': 'no-store',
              });
              res.end(JSON.stringify(reply.body));
              if (
                reply.status === 200 &&
                'result' in reply.body &&
                current() &&
                !req.headers['x-appdock-self-test']
              )
                this.connected(isLocalClient(req.socket.remoteAddress));
            }
            dispose();
            return;
          }
          const send = transport.send.bind(transport);
          transport.send = async (...args) => {
            protocol!.finish(args[0]);
            return send(...args);
          };
          await sdk.connect(transport);
          res.setHeader('Cache-Control', 'no-store');
          await transport.handleRequest(req, res, data);
          if (
            current() &&
            sdk.getClientVersion() &&
            data &&
            typeof data === 'object' &&
            'method' in data &&
            data.method === 'initialize' &&
            !req.headers['x-appdock-self-test']
          )
            this.connected(isLocalClient(req.socket.remoteAddress));
        });
      } catch (error) {
        fail(400);
        dispose();
      }
    };
    // Each inbound request has its own policy, independent of the action that started the listener.
    const server = http.createServer((req, res) => withoutAuditLink(() => receive(req, res)));
    server.requestTimeout = 10000;
    server.headersTimeout = 10000;
    server.setTimeout(60000, (socket) => socket.destroy());
    this.server = server;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, scope === 'network' ? '0.0.0.0' : '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
    this.port = (server.address() as { port: number }).port;
    if (!deferred) this.activate();
  }
  async close() {
    this.unsubscribeModules?.();
    this.unsubscribeModules = undefined;
    this.accepting = false;
    this.probe = undefined;
    this.epoch++;
    const server = this.server;
    this.server = undefined;
    if (!server) return;
    server.closeAllConnections();
    await Promise.allSettled([...this.requests].map((s) => s.close()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const request of this.requests) this.sharedRequests.delete(request);
    this.requests.clear();
    this.port = 0;
  }
}
