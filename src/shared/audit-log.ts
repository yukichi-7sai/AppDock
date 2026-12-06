export interface AuditEntity {
  kind: string;
  id?: string;
  name?: string;
  version?: string;
  identitySource?: 'host-observed' | 'host-registry' | 'self-reported';
  entrypointId?: string;
  remoteAddress?: string;
  remotePort?: number;
  client?: { name?: string; version?: string; identitySource: 'self-reported' };
}
export interface AuditNote {
  path: string;
  reason: string;
}
export const speechSourceFields = [
  'clientName',
  'deviceName',
  'chatTitle',
  'taskTitle',
  'chatId',
] as const;
export type ReportedSpeechSource = Partial<Record<(typeof speechSourceFields)[number], string>>;

export function isReportedSpeechSource(value: unknown): value is ReportedSpeechSource {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([key, item]) =>
        speechSourceFields.some((field) => field === key) && typeof item === 'string',
    )
  );
}

export function speechSourceText(source: ReportedSpeechSource): string {
  return speechSourceFields
    .map((key) => source[key])
    .filter(Boolean)
    .join(' · ');
}

export interface AuditLink {
  traceId: string;
  operationId: string;
  actor: AuditEntity;
  initiator: AuditEntity;
  /** Host-owned logging policy, inherited by child operations and retained jobs. */
  contentMasked?: true;
  /** Host-only ancestry for the Speak tool, including its queued TTS and HTTP work. */
  speechToolCall?: true;
}
export interface AuditDetail extends Omit<AuditLink, 'speechToolCall'> {
  version: 1;
  /** Caller-supplied labels on the receiving speech request. */
  reportedSpeechSource?: ReportedSpeechSource;
  /** Original input on the receiving request, after credential redaction. */
  speechText?: string;
  eventId: string;
  parentOperationId?: string;
  requestId?: string;
  clientRequestId?: string;
  rpcRequestId?: string | number;
  jobId?: string;
  subscriptionId?: string;
  deliveryEventId?: string;
  attempt?: number;
  destination?: AuditEntity;
  targets?: AuditEntity[];
  operation: { name: string; label?: string };
  event: 'request' | 'response' | 'state' | 'change' | 'rejection';
  status: 'started' | 'accepted' | 'succeeded' | 'denied' | 'failed' | 'cancelled' | 'unknown';
  stage?: string;
  authentication?: unknown;
  authorization?: unknown;
  request?: unknown;
  resolved?: unknown;
  response?: unknown;
  changes?: unknown;
  evidence?: unknown;
  durationMs?: number;
  httpStatus?: number;
  error?: { code: string; message?: string };
  contentNotes: AuditNote[];
}

/** Stored files are untrusted input; an unsupported detail must not discard its base row. */
export function isAuditDetail(value: unknown): value is AuditDetail {
  const a = value as AuditDetail;
  const entity = (e: unknown): e is AuditEntity =>
    !!e &&
    typeof e === 'object' &&
    typeof (e as AuditEntity).kind === 'string' &&
    ['id', 'name', 'version', 'entrypointId', 'remoteAddress'].every(
      (key) =>
        (e as Record<string, unknown>)[key] === undefined ||
        typeof (e as Record<string, unknown>)[key] === 'string',
    ) &&
    ((e as AuditEntity).remotePort === undefined ||
      Number.isFinite((e as AuditEntity).remotePort)) &&
    (!(e as AuditEntity).client ||
      (typeof (e as AuditEntity).client === 'object' &&
        ['name', 'version'].every(
          (key) =>
            (e as AuditEntity).client![key as 'name'] === undefined ||
            typeof (e as AuditEntity).client![key as 'name'] === 'string',
        )));
  return (
    !!a &&
    a.version === 1 &&
    ['eventId', 'traceId', 'operationId'].every(
      (key) => typeof (a as unknown as Record<string, unknown>)[key] === 'string',
    ) &&
    entity(a.actor) &&
    entity(a.initiator) &&
    (a.reportedSpeechSource === undefined || isReportedSpeechSource(a.reportedSpeechSource)) &&
    (a.speechText === undefined || typeof a.speechText === 'string') &&
    (a.destination === undefined || entity(a.destination)) &&
    (a.targets === undefined || (Array.isArray(a.targets) && a.targets.every(entity))) &&
    typeof a.operation?.name === 'string' &&
    (a.operation.label === undefined || typeof a.operation.label === 'string') &&
    [
      'parentOperationId',
      'requestId',
      'clientRequestId',
      'jobId',
      'subscriptionId',
      'deliveryEventId',
      'stage',
    ].every(
      (key) =>
        (a as unknown as Record<string, unknown>)[key] === undefined ||
        typeof (a as unknown as Record<string, unknown>)[key] === 'string',
    ) &&
    ['attempt', 'durationMs', 'httpStatus'].every(
      (key) =>
        (a as unknown as Record<string, unknown>)[key] === undefined ||
        Number.isFinite((a as unknown as Record<string, unknown>)[key]),
    ) &&
    (a.rpcRequestId === undefined ||
      typeof a.rpcRequestId === 'string' ||
      Number.isFinite(a.rpcRequestId)) &&
    (a.error === undefined ||
      (!!a.error &&
        typeof a.error.code === 'string' &&
        (a.error.message === undefined || typeof a.error.message === 'string'))) &&
    ['request', 'response', 'state', 'change', 'rejection'].includes(a.event) &&
    ['started', 'accepted', 'succeeded', 'denied', 'failed', 'cancelled', 'unknown'].includes(
      a.status,
    ) &&
    Array.isArray(a.contentNotes) &&
    a.contentNotes.every((n) => n && typeof n.path === 'string' && typeof n.reason === 'string')
  );
}

export function auditEntityText(entity?: AuditEntity): string {
  if (!entity) return '';
  return [
    entity.name,
    entity.id,
    entity.kind,
    entity.entrypointId,
    entity.remoteAddress,
    entity.client?.name,
    entity.client?.version,
  ]
    .filter(Boolean)
    .join(' ');
}

export function auditSummary(detail: AuditDetail): AuditDetail {
  const { request, resolved, response, changes, ...summary } = detail;
  return summary;
}
