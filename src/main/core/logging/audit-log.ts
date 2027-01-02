import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { AuditDetail, AuditEntity, AuditLink, AuditNote } from '../../../shared/audit-log';
import { isReportedSpeechSource } from '../../../shared/audit-log';
import {
  auditSecrets,
  redactAudit,
  auditSecretKey,
  auditSensitiveContainerKey,
  type RedactAuditOptions,
} from './audit-redaction';
import {
  logMaskingEnabled,
  maskAuditDetail,
  omitSpeechRequestContent,
  recordSpeechSourceEnabled,
  recordSpeechTextEnabled,
} from './log-privacy';

export type AuditSink = (
  level: string,
  source: string,
  message: string,
  detail?: AuditDetail,
) => void;
interface Context extends AuditLink {
  secrets: Set<string>;
}
const contexts = new AsyncLocalStorage<Context>();
let output: AuditSink | undefined;
let resolveEntity: ((kind: string, id: string) => AuditEntity | undefined) | undefined;

export function setAuditOutput(sink?: AuditSink, resolver?: typeof resolveEntity) {
  output = sink;
  resolveEntity = resolver;
}
export function auditEnabled() {
  return !!output;
}
export function auditOwnerSource(owner: string, fallback: string) {
  return owner.startsWith('applet:')
    ? owner.split(':')[1]
    : owner.startsWith('notification:')
      ? 'notifications'
      : fallback;
}
export function auditEntity(kind: string, id: string): AuditEntity {
  try {
    return resolveEntity?.(kind, id) ?? { kind, id, identitySource: 'host-observed' };
  } catch {
    return { kind, id, identitySource: 'host-observed' };
  }
}
export function captureAuditLink(): AuditLink | undefined {
  const context = contexts.getStore();
  if (!context) return;
  const { secrets, ...link } = context;
  return redactAudit(link, secrets, { preserveKeys: true }).value as AuditLink;
}
export function hasSpeechAudit(): boolean {
  return contexts.getStore()?.speechToolCall === true;
}
export function withoutAuditLink<T>(run: () => T): T {
  return contexts.exit(run);
}
export function withAuditLink<T>(link: AuditLink | undefined, run: () => T): T {
  return link ? contexts.run({ ...link, secrets: new Set() }, run) : run();
}
export function addAuditSecrets(value: unknown) {
  const context = contexts.getStore();
  if (context) auditSecrets(value, context.secrets);
}
export interface AuditOperation {
  source: string;
  name: string;
  label?: string;
  actor?: AuditEntity;
  destination?: AuditEntity;
  targets?: AuditEntity[];
  request?: unknown;
  speech?: { source?: AuditDetail['reportedSpeechSource']; text?: string };
  requestId?: string;
  rpcRequestId?: string | number;
  clientRequestId?: string;
  jobId?: string;
  parent?: AuditLink;
  secrets?: Iterable<string>;
  authentication?: unknown;
  metadataOnly?: boolean;
}
export type AuditFields = Partial<
  Omit<
    AuditDetail,
    | 'version'
    | 'eventId'
    | 'traceId'
    | 'operationId'
    | 'actor'
    | 'initiator'
    | 'operation'
    | 'reportedSpeechSource'
    | 'speechText'
  >
>;

export function beginAudit(info: AuditOperation, sink?: AuditSink) {
  const current = contexts.getStore();
  const parent = info.parent ?? current;
  // Protection follows child operations, including saves after the setting itself changes.
  let maskContent =
    parent?.contentMasked === true ||
    current?.contentMasked === true ||
    logMaskingEnabled('auditLogMasking');
  const parentOperationId = parent?.operationId;
  let actor = info.actor ??
    parent?.actor ?? { kind: 'host', name: 'AppDock', identitySource: 'host-observed' as const };
  const context: Context = {
    traceId: parent?.traceId ?? randomUUID(),
    operationId: info.requestId ?? randomUUID(),
    actor,
    initiator: parent?.initiator ?? actor,
    secrets: new Set([...(current?.secrets ?? []), ...(info.secrets ?? [])]),
    contentMasked: maskContent ? true : undefined,
    speechToolCall: info.speech ? true : parent?.speechToolCall,
  };
  if (info.speech) {
    info = {
      ...info,
      speech: {
        source: !info.metadataOnly && recordSpeechSourceEnabled() ? info.speech.source : undefined,
        text: !info.metadataOnly && recordSpeechTextEnabled() ? info.speech.text : undefined,
      },
    };
  }
  try {
    auditSecrets(info.request, context.secrets);
    if (info.speech) auditSecrets(info.speech, context.secrets);
  } catch {
    info = { ...info, metadataOnly: true };
  }
  // A retained job handle must not retain an extra credential-bearing request or credential array.
  const safeRequest = redactAudit(
    omitSpeechRequestContent(info.name, info.request, context.speechToolCall === true),
    context.secrets,
  );
  const safeIdentity = redactAudit({ actor, initiator: context.initiator }, context.secrets, {
    preserveKeys: true,
  }).value as { actor?: AuditEntity; initiator?: AuditEntity };
  actor = safeIdentity.actor ?? { kind: 'unknown' };
  context.actor = actor;
  context.initiator = safeIdentity.initiator ?? { kind: 'unknown' };
  info = {
    ...info,
    actor,
    parent: undefined,
    request: safeRequest.value,
    secrets: undefined,
    destination: redactAudit(info.destination, context.secrets, { preserveKeys: true }).value as
      | AuditEntity
      | undefined,
    targets: redactAudit(info.targets, context.secrets, { preserveKeys: true }).value as
      | AuditEntity[]
      | undefined,
  };
  const started = performance.now();
  const emit = (fields: AuditFields) => {
    const write = sink ?? output;
    if (!write) return;
    try {
      if (info.speech) {
        if (info.metadataOnly || !recordSpeechSourceEnabled()) info.speech.source = undefined;
        if (info.metadataOnly || !recordSpeechTextEnabled()) info.speech.text = undefined;
      }
      const notes: AuditNote[] = [...(fields.contentNotes ?? [])];
      const sanitize = <T>(
        field: string,
        value: T,
        options?: RedactAuditOptions,
      ): T => {
        if (value === undefined) return value;
        const safe = redactAudit(value, context.secrets, { ...options, rootPath: '/' + field });
        notes.push(...safe.notes);
        return safe.value as T;
      };
      const sanitizeEnvelopePayload = (field: 'request' | 'response', value: unknown) => {
        if (
          value &&
          typeof value === 'object' &&
          !Array.isArray(value) &&
          (value as Record<string, unknown>).format === 'json' &&
          Object.hasOwn(value, 'value')
        ) {
          const rest = { ...(value as Record<string, unknown>) };
          const inner = rest.value;
          delete rest.format;
          delete rest.value;
          const extra = Object.keys(rest).length ? sanitize(field, rest) : undefined;
          return {
            ...(extra && typeof extra === 'object' && !Array.isArray(extra) ? extra : {}),
            format: 'json',
            value: sanitize(field + '/value', inner),
          };
        }
        return sanitize(field, value);
      };
      const sanitizeEntity = (field: string, value: AuditEntity): AuditEntity => {
        const safe = sanitize(field, value, { preserveKeys: true });
        return safe && typeof safe === 'object' && typeof safe.kind === 'string'
          ? safe
          : { kind: 'unknown' };
      };
      const sanitizeChanges = (value: unknown) => {
        if (
          info.name === 'settings.commit' &&
          Array.isArray(value) &&
          value.every(
            (item) =>
              item &&
              typeof item === 'object' &&
              !Array.isArray(item) &&
              typeof (item as Record<string, unknown>).path === 'string',
          )
        ) {
          return value.map((item, i) => {
            const entry = item as {
              path: string;
              before?: unknown;
              after?: unknown;
              beforePresent: boolean;
              afterPresent: boolean;
              secretChanged?: boolean;
            };
            return {
              path: entry.path,
              ...(entry.before !== undefined
                ? {
                    before: sanitize(`changes/${i}/before`, entry.before, {
                      includeEnvironmentSecrets: false,
                    }),
                  }
                : {}),
              ...(entry.after !== undefined
                ? {
                    after: sanitize(`changes/${i}/after`, entry.after, {
                      includeEnvironmentSecrets: false,
                    }),
                  }
                : {}),
              beforePresent: entry.beforePresent,
              afterPresent: entry.afterPresent,
              ...(entry.secretChanged !== undefined ? { secretChanged: entry.secretChanged } : {}),
            };
          });
        }
        return sanitize('changes', value);
      };
      const reportedSpeechSource =
        fields.event === 'request'
          ? sanitize('reportedSpeechSource', info.speech?.source, { preserveKeys: true })
          : undefined;
      const speechText =
        fields.event === 'request' ? sanitize('speechText', info.speech?.text) : undefined;
      const requestId = fields.requestId ?? info.requestId;
      const rpcRequestId = fields.rpcRequestId ?? info.rpcRequestId;
      const clientRequestId = fields.clientRequestId ?? info.clientRequestId;
      const jobId = fields.jobId ?? info.jobId;
      const destination = fields.destination ?? info.destination;
      const targets = fields.targets ?? info.targets;
      const authentication = fields.authentication ?? info.authentication;
      const resolvedParentOperationId = fields.parentOperationId ?? parentOperationId;
      let detail: AuditDetail = {
        version: 1,
        eventId: randomUUID(),
        traceId: context.traceId,
        operationId: context.operationId,
        ...(resolvedParentOperationId !== undefined
          ? { parentOperationId: resolvedParentOperationId }
          : {}),
        actor: sanitizeEntity('actor', actor),
        initiator: sanitizeEntity('initiator', context.initiator),
        ...(reportedSpeechSource !== undefined && isReportedSpeechSource(reportedSpeechSource)
          ? { reportedSpeechSource }
          : {}),
        ...(typeof speechText === 'string' ? { speechText } : {}),
        operation: {
          name: info.name,
          ...(info.label !== undefined ? { label: sanitize('operation/label', info.label) } : {}),
        },
        ...(requestId !== undefined ? { requestId: sanitize('requestId', requestId) } : {}),
        ...(rpcRequestId !== undefined
          ? { rpcRequestId: sanitize('rpcRequestId', rpcRequestId) }
          : {}),
        ...(clientRequestId !== undefined
          ? { clientRequestId: sanitize('clientRequestId', clientRequestId) }
          : {}),
        ...(jobId !== undefined ? { jobId: sanitize('jobId', jobId) } : {}),
        ...(fields.subscriptionId !== undefined
          ? { subscriptionId: sanitize('subscriptionId', fields.subscriptionId) }
          : {}),
        ...(fields.deliveryEventId !== undefined
          ? { deliveryEventId: sanitize('deliveryEventId', fields.deliveryEventId) }
          : {}),
        ...(fields.attempt !== undefined && Number.isFinite(fields.attempt)
          ? { attempt: fields.attempt }
          : {}),
        ...(destination !== undefined
          ? { destination: sanitizeEntity('destination', destination) }
          : {}),
        ...(targets !== undefined
          ? { targets: targets.map((t, i) => sanitizeEntity(`targets/${i}`, t)) }
          : {}),
        ...(authentication !== undefined
          ? { authentication: sanitize('authentication', authentication) }
          : {}),
        ...(fields.authorization !== undefined
          ? { authorization: sanitize('authorization', fields.authorization) }
          : {}),
        event: fields.event ?? 'state',
        status: fields.status ?? 'started',
        ...(fields.stage !== undefined ? { stage: fields.stage } : {}),
        ...(fields.request !== undefined
          ? { request: sanitizeEnvelopePayload('request', fields.request) }
          : {}),
        ...(fields.resolved !== undefined
          ? { resolved: sanitize('resolved', fields.resolved) }
          : {}),
        ...(fields.response !== undefined
          ? { response: sanitizeEnvelopePayload('response', fields.response) }
          : {}),
        ...(fields.changes !== undefined ? { changes: sanitizeChanges(fields.changes) } : {}),
        ...(fields.evidence !== undefined
          ? { evidence: sanitize('evidence', fields.evidence, { preserveKeys: true }) }
          : {}),
        ...(fields.durationMs !== undefined && Number.isFinite(fields.durationMs)
          ? { durationMs: fields.durationMs }
          : {}),
        ...(fields.httpStatus !== undefined && Number.isFinite(fields.httpStatus)
          ? { httpStatus: fields.httpStatus }
          : {}),
        ...(fields.error !== undefined
          ? {
              error: (() => {
                const safe = sanitize('error', fields.error, { preserveKeys: true });
                return safe && typeof safe === 'object' && typeof safe.code === 'string'
                  ? safe
                  : { code: 'INTERNAL_ERROR' };
              })(),
            }
          : {}),
        contentNotes: notes,
      };
      maskContent ||= logMaskingEnabled('auditLogMasking');
      if (maskContent) {
        context.contentMasked = true;
        detail = maskAuditDetail(detail);
      }
      const status = detail.status === 'succeeded' ? 'success' : detail.status;
      const sender = detail.actor.name ?? detail.actor.id ?? detail.actor.kind;
      const target = detail.targets?.map((t) => t.name ?? t.id ?? t.kind).join(', ');
      const message = `[Audit] API=${detail.operation.name} requestId=${detail.requestId ?? detail.operationId} sender=${sender}${target ? ` target=${target}` : ''} result=${status}${detail.error ? ` code=${detail.error.code}` : ''}${detail.durationMs === undefined ? '' : ` durationMs=${detail.durationMs}`}`;
      write(
        ['denied', 'failed'].includes(detail.status) ? 'warn' : 'info',
        info.source,
        message,
        detail,
      );
    } catch {
      /* Audit must neither change the operation nor recursively report its own failure. */
    }
  };
  return {
    link: (): AuditLink => {
      const { secrets, ...link } = context;
      return redactAudit(link, secrets, { preserveKeys: true }).value as AuditLink;
    },
    run: <T>(run: () => T): T => contexts.run(context, run),
    addSecrets: (value: unknown) => {
      auditSecrets(value, context.secrets);
    },
    addSecretValues: (values: Iterable<string>) => {
      for (const value of values) if (value) context.secrets.add(value);
    },
    releaseSecrets: () => context.secrets.clear(),
    suppressContent: () => {
      info.metadataOnly = true;
    },
    emit,
    start: () => {
      emit({
        event: 'request',
        status: 'started',
        ...(info.metadataOnly
          ? { contentNotes: [{ path: '/request', reason: 'policy-unavailable' }] }
          : info.request === undefined
            ? {}
            : {
                request: { format: 'json', value: info.request },
                contentNotes: safeRequest.notes.map((note) => ({
                  ...note,
                  path: '/request/value' + note.path,
                })),
              }),
      });
      info.request = undefined;
      safeRequest.value = undefined;
      info.speech = undefined;
    },
    finish: (response: unknown, fields: AuditFields = {}) =>
      emit({
        event: 'response',
        status: 'succeeded',
        durationMs: Math.round(performance.now() - started),
        ...(info.metadataOnly
          ? { contentNotes: [{ path: '/response', reason: 'policy-unavailable' }] }
          : {
              response: {
                format: 'json',
                // An upstream HTTP error can echo the entire synthesis request.
                value: context.speechToolCall && info.name === 'http.request' ? '[MASKED]' : response,
              },
            }),
        ...fields,
      }),
    fail: (error: unknown, fields: AuditFields = {}) => {
      const code =
        error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
          ? error.code
          : 'INTERNAL_ERROR';
      emit({
        event: 'response',
        status: /CANCEL|ABORT/i.test(code)
          ? 'cancelled'
          : /DENIED|DISABLED|CAPABILITY|FORBIDDEN/i.test(code)
            ? 'denied'
            : 'failed',
        durationMs: Math.round(performance.now() - started),
        error: { code },
        ...fields,
      });
    },
  };
}

/** Preserve synchronous return values and propagate the original rejection unchanged. */
export function auditCall<T>(info: AuditOperation, run: () => T): T {
  const operation = beginAudit(info);
  operation.start();
  return operation.run(() => {
    try {
      const result = run();
      if (result instanceof Promise)
        return result.then(
          (value) => {
            operation.finish(value);
            return value;
          },
          (error) => {
            operation.fail(error);
            throw error;
          },
        ) as T;
      operation.finish(result);
      return result;
    } catch (error) {
      operation.fail(error);
      throw error;
    }
  });
}

export function auditChanges(
  source: string,
  before: unknown,
  after: unknown,
  revision?: unknown,
  stage = 'saved',
) {
  if (!output) return;
  try {
    const changes: {
      path: string;
      before?: unknown;
      after?: unknown;
      beforePresent: boolean;
      afterPresent: boolean;
      secretChanged?: boolean;
    }[] = [];
    const secretValues = new Set([
      ...auditSecrets(before, new Set(), new Set(), undefined, { includeEnvironment: false }),
      ...auditSecrets(after, new Set(), new Set(), undefined, { includeEnvironment: false }),
    ]);
    const walk = (a: unknown, b: unknown, path: string, ap = true, bp = true) => {
      if (JSON.stringify(a) === JSON.stringify(b) && ap === bp) return;
      const key = path.split('/').at(-1)!.replace(/~1/g, '/').replace(/~0/g, '~');
      if (key === 'uiState') return;
      if (auditSecretKey(key) || auditSensitiveContainerKey(key)) {
        changes.push({
          path,
          before: ap ? '[REDACTED]' : undefined,
          after: bp ? '[REDACTED]' : undefined,
          beforePresent: ap,
          afterPresent: bp,
          secretChanged: true,
        });
        return;
      }
      if (
        a &&
        b &&
        typeof a === 'object' &&
        typeof b === 'object' &&
        !Array.isArray(a) &&
        !Array.isArray(b)
      ) {
        for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
          walk(
            (a as Record<string, unknown>)[key],
            (b as Record<string, unknown>)[key],
            path + '/' + key.replace(/~/g, '~0').replace(/\//g, '~1'),
            Object.hasOwn(a, key),
            Object.hasOwn(b, key),
          );
      } else
        changes.push({
          path,
          before: redactAudit(a, secretValues, { includeEnvironmentSecrets: false }).value,
          after: redactAudit(b, secretValues, { includeEnvironmentSecrets: false }).value,
          beforePresent: ap,
          afterPresent: bp,
        });
    };
    walk(before, after, '');
    if (!changes.length) return;
    const operation = beginAudit({ source, name: 'settings.commit', secrets: secretValues });
    operation.emit({
      event: 'change',
      status: 'succeeded',
      stage,
      changes,
      evidence: { settingsSaved: true, revision },
    });
  } catch {
    /* The authoritative save has already completed. */
  }
}
