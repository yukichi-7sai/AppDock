import type { HostSettings } from '../../../shared/contracts';
import type { McpModuleProvider } from '../../core-plugins/mcp-integration/mcp-tool-modules';
import type { AuditDetail, AuditEntity, AuditNote } from '../../../shared/audit-log';
import { isReportedSpeechSource } from '../../../shared/audit-log';
import { appDockMethods } from '../../../shared/appdock-api';

type MaskingKey = 'auditLogMasking' | 'httpErrorLogMasking';
type PrivacySettings = Pick<HostSettings, MaskingKey | 'recordSpeechText'>;
let settings: (() => Partial<PrivacySettings>) | undefined;
export const speakAppletId = 'at365.speak';
let speakSettings: (() => Record<string, unknown> | undefined) | undefined;

export function setLogPrivacySettings(provider?: typeof settings, speak?: typeof speakSettings) {
  settings = provider;
  speakSettings = speak;
}

/** Startup, missing settings and a failed settings read all retain protection. */
export function logMaskingEnabled(key: MaskingKey): boolean {
  try {
    return settings?.()[key] !== false;
  } catch {
    return true;
  }
}

export function recordSpeechTextEnabled(): boolean {
  try {
    return settings?.().recordSpeechText === true;
  } catch {
    return false;
  }
}

export function recordSpeechSourceEnabled(): boolean {
  try {
    return speakSettings?.()?.recordSpeechSource === true;
  } catch {
    return false;
  }
}

/** The registered owner selects this policy. Caller labels are never used as an identity. */
export function toolAuditInput(
  name: string,
  provider: McpModuleProvider | undefined,
  input?: Record<string, unknown>,
) {
  if (
    provider?.kind !== 'applet' ||
    provider.id !== speakAppletId ||
    name !== 'appdock_speech_speak'
  )
    return {
      source: 'automation',
      request:
        typeof input?.method === 'string' && speechRequestFields.has(input.method)
          ? { ...input, params: omitSpeechRequestContent(input.method, input.params, false) }
          : input,
    };
  const { source, text, ...request } = input ?? {};
  return {
    source: provider.id,
    request,
    speech: {
      source:
        recordSpeechSourceEnabled() &&
        isReportedSpeechSource(source) &&
        Object.values(source).some((v) => v.trim())
          ? source
          : undefined,
      text: recordSpeechTextEnabled() && typeof text === 'string' ? text : undefined,
    },
  };
}

const masked = '[MASKED]';
type Rule = (value: unknown) => unknown;
const hide: Rule = () => masked;
const boolean: Rule = (v) => (typeof v === 'boolean' ? v : masked);
const number: Rule = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : masked);
const uuid: Rule = (v) =>
  typeof v === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v) ? v : masked;
const hostReference: Rule = (v) =>
  uuid(v) !== masked ||
  (typeof v === 'string' &&
    (/^(?:evt_|msg_verification_)[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v) ||
      /^sub_[\da-f]{64}$/i.test(v)))
    ? v
    : masked;
const oneOf = (...values: string[]): Rule => {
  const allowed = new Set(values);
  return (v) => (typeof v === 'string' && allowed.has(v) ? v : masked);
};
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const speechRequestFields = new Map([
  ['tts.sequences.speak', 'segments'],
  ['tts.speak', 'text'],
]);

/** Keep speech input out of the generic envelope, including a provider-specific wire body. */
export function omitSpeechRequestContent(operation: string, value: unknown, speech: boolean) {
  const field =
    speech && operation === 'http.request'
      ? 'body'
      : speech && operation === 'tts.job'
        ? 'text'
        : speechRequestFields.get(operation);
  if (!field || !object(value) || !Object.hasOwn(value, field)) return value;
  const { [field]: _body, ...metadata } = value;
  return metadata;
}

/** Unknown property names may themselves contain content, so never copy them. */
function project(value: unknown, rules: Record<string, Rule>): unknown {
  if (!object(value)) return masked;
  const result: Record<string, unknown> = {};
  for (const [key, rule] of Object.entries(rules))
    if (Object.hasOwn(value, key) && value[key] !== undefined) result[key] = rule(value[key]);
  if (Object.keys(value).some((key) => !Object.hasOwn(rules, key))) result.other = masked;
  return result;
}

const method = oneOf('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS');
const state = oneOf(
  'queued',
  'running',
  'generating',
  'playing',
  'completed',
  'succeeded',
  'failed',
  'canceled',
  'cancelled',
  'accepted',
  'pending',
  'unknown',
  'registered',
  'preserved',
  'saving',
  'save-failed',
  'response-headers',
  'body-incomplete',
  'body-observer-unavailable',
  'connection-closed',
  'saved',
  'applied',
  'recovered',
);
const result = oneOf('passed', 'denied', 'failed', 'accepted', 'unconfirmed', 'not-performed');
const operationName = oneOf(
  ...appDockMethods,
  'unknown',
  'unavailable',
  'settings.commit',
  'credentials.change',
  'commands.execute',
  'tts.job',
  'tts.audition',
  'ai.job',
  'image-ai.job',
  'image-ai.recovery',
  'sound.generation',
  'sound.generation.recovery',
  'space.generation',
  'space.generation.recovery',
  'image.job',
  'image.recovery',
  'sound.job',
  'sound.recovery',
  'webhook.delivery',
  'http.request',
  'mcp.http',
  'mcp.tool.call',
  'mcp.events.deliver',
  'mcp.notifications/initialized',
  'mcp.ping',
  'mcp.events/subscribe',
  'mcp.events/unsubscribe',
  'mcp.unknown',
  'applet.command',
  'host.settings.get',
  'host.settings.set',
  'host.settings.update',
  'host.uiState.get',
  'host.uiState.set',
  'host.storage.get',
  'host.storage.set',
  'host.storage.delete',
  'host.storage.list',
  'host.storage.files.read',
  'host.storage.files.write',
  'host.storage.files.delete',
  'host.storage.files.list',
  'host.secrets.get',
  'host.secrets.set',
  'host.secrets.delete',
  'host.notifications.publish',
  'host.notifications.dismiss',
  'host.notifications.clear',
  'host.audio.play',
  'host.audio.stop',
  'host.browser.open',
);
const hostErrorCode = oneOf(
  'INTERNAL_ERROR',
  'INVALID_ARGUMENT',
  'INVALID_REQUEST',
  'NOT_FOUND',
  'NOT_READY',
  'NOT_SUPPORTED',
  'UNSUPPORTED',
  'DISABLED',
  'FORBIDDEN',
  'PERMISSION_DENIED',
  'CAPABILITY_DENIED',
  'AUTH_REQUIRED',
  'UNAUTHORIZED',
  'CANCELLED',
  'CANCELED',
  'ABORTED',
  'CONFLICT',
  'BUSY',
  'SELF_CALL',
  'INPUT_FAILED',
  'TIMEOUT',
  'AI_FAILED',
  'AI_OUTPUT_LIMIT',
  'AI_TIMEOUT',
  'AI_AUTH_FAILED',
  'AI_HTTP_ERROR',
  'TTS_FAILED',
  'TTS_TIMEOUT',
  'TTS_AUTH_FAILED',
  'TTS_HTTP_ERROR',
  'IMAGE_AI_FAILED',
  'SPACE_GENERATION_FAILED',
  'MCP_FAILED',
  'MCP_HTTP_ERROR',
);

/** Exact values only: an arbitrary server's code/type is not safe just because of its key. */
const httpErrorCode = oneOf(
  'invalid_api_key',
  'authentication_error',
  'permission_denied',
  'permission_error',
  'invalid_request_error',
  'invalid_request',
  'model_not_found',
  'not_found_error',
  'rate_limit_exceeded',
  'rate_limit_error',
  'insufficient_quota',
  'context_length_exceeded',
  'server_error',
  'internal_server_error',
  'api_error',
  'overloaded_error',
  'content_policy_violation',
);

export function maskHttpError(value: unknown): unknown {
  return project(value, { code: httpErrorCode, type: httpErrorCode, message: hide });
}

const evidenceRules: Record<string, Rule> = {
  settingsSaved: boolean,
  revision: number,
  bodyRecorded: boolean,
  bodyReceived: boolean,
  receiverAccepted: boolean,
  receiverEffect: result,
  clientReceived: result,
  method,
  apiResponse: oneOf('created', 'returned', 'accepted'),
  playback: oneOf('pending', 'unconfirmed', 'not-requested', 'player-completed'),
  physicalOutput: result,
};
const requestRules: Record<string, Record<string, Rule>> = {
  'http.request': { method, body: hide, contentType: hide },
  'tts.job': { text: hide, instructions: hide },
  'tts.speak': { text: hide, instructions: hide, connectionId: uuid, requestId: hide },
};
const responseRules: Record<string, Record<string, Rule>> = {
  'tts.speak': { jobId: uuid, state, completion: oneOf('accepted') },
};

/** Project before summary construction, persistence, subscriber delivery or search. */
export function maskAuditDetail(detail: AuditDetail): AuditDetail {
  const notes: AuditNote[] = [];
  const hideAt = (value: unknown, path: string, rule: Rule = hide) => {
    if (value === undefined) return undefined;
    const projected = rule(value);
    if (projected !== value) notes.push({ path, reason: 'content-masked' });
    return projected;
  };
  const entity = (value: AuditEntity, path: string): AuditEntity => {
    const safe: AuditEntity = { kind: value.kind, identitySource: value.identitySource };
    // Package identifiers and entrypoints are host metadata; display names are user content.
    if (value.id !== undefined)
      safe.id =
        value.kind === 'applet' && value.identitySource === 'host-registry'
          ? value.id
          : (hideAt(value.id, path + '/id', hostReference) as string);
    if (value.name !== undefined)
      safe.name =
        value.kind === 'host' && value.name === 'AppDock'
          ? value.name
          : (hideAt(value.name, path + '/name') as string);
    if (value.version !== undefined)
      safe.version = hideAt(value.version, path + '/version') as string;
    if (value.entrypointId !== undefined) safe.entrypointId = value.entrypointId;
    if (value.remoteAddress !== undefined)
      safe.remoteAddress = hideAt(value.remoteAddress, path + '/remoteAddress') as string;
    if (value.remotePort !== undefined) hideAt(value.remotePort, path + '/remotePort');
    if (value.client !== undefined) {
      hideAt(value.client, path + '/client');
      safe.client = { name: masked, version: masked, identitySource: 'self-reported' };
    }
    return safe;
  };
  const payload = (value: unknown, path: string, rules?: Record<string, Rule>) =>
    hideAt(value, path, (v) => ({
      format: 'json',
      value: rules && object(v) ? project(v.value, rules) : masked,
    }));
  const safe: AuditDetail = {
    version: 1,
    eventId: detail.eventId,
    traceId: hideAt(detail.traceId, '/traceId', hostReference) as string,
    operationId: hideAt(detail.operationId, '/operationId', hostReference) as string,
    parentOperationId: hideAt(detail.parentOperationId, '/parentOperationId', hostReference) as
      string | undefined,
    requestId: hideAt(detail.requestId, '/requestId', hostReference) as string | undefined,
    actor: entity(detail.actor, '/actor'),
    initiator: entity(detail.initiator, '/initiator'),
    reportedSpeechSource: detail.reportedSpeechSource && Object.fromEntries(
      Object.entries(detail.reportedSpeechSource).map(([key, value]) => [
        key,
        hideAt(value, '/reportedSpeechSource/' + key),
      ]),
    ),
    speechText: hideAt(detail.speechText, '/speechText') as string | undefined,
    operation: { name: operationName(detail.operation.name) as string },
    event: detail.event,
    status: detail.status,
    durationMs: detail.durationMs,
    httpStatus: detail.httpStatus,
    contentNotes: notes,
    contentMasked: true,
  };
  if (detail.operation.label !== undefined)
    safe.operation.label = hideAt(detail.operation.label, '/operation/label') as string;
  if (detail.destination) safe.destination = entity(detail.destination, '/destination');
  if (detail.targets) safe.targets = detail.targets.map((v, i) => entity(v, `/targets/${i}`));
  for (const key of ['jobId', 'subscriptionId', 'deliveryEventId'] as const)
    if (detail[key] !== undefined)
      safe[key] = hideAt(detail[key], '/' + key, hostReference) as string;
  for (const key of ['clientRequestId', 'rpcRequestId'] as const)
    if (detail[key] !== undefined) safe[key] = hideAt(detail[key], '/' + key) as string;
  if (detail.stage !== undefined) safe.stage = hideAt(detail.stage, '/stage', state) as string;
  if (detail.attempt !== undefined) safe.attempt = detail.attempt;
  safe.request = payload(detail.request, '/request', requestRules[detail.operation.name]);
  safe.response = payload(detail.response, '/response', responseRules[detail.operation.name]);
  safe.resolved = hideAt(detail.resolved, '/resolved');
  safe.authentication = hideAt(detail.authentication, '/authentication', (v) =>
    project(v, { mode: oneOf('bearer', 'none'), result }),
  );
  safe.authorization = hideAt(detail.authorization, '/authorization', (v) =>
    project(v, { result }),
  );
  safe.evidence = hideAt(detail.evidence, '/evidence', (v) => project(v, evidenceRules));
  safe.changes = hideAt(detail.changes, '/changes', (v) => {
    if (!Array.isArray(v)) return masked;
    return v.map((change) => {
      const privacySetting =
        object(change) &&
        [
          '/host/auditLogMasking',
          '/host/httpErrorLogMasking',
          '/device/host/auditLogMasking',
          '/device/host/httpErrorLogMasking',
          '/device/hostPages/about/configuration/host/auditLogMasking',
          '/device/hostPages/about/configuration/host/httpErrorLogMasking',
          '/extensions/at365.speak/settings/recordSpeechSource',
          '/host/recordSpeechText',
          '/shared/extensions/at365.speak/settings/recordSpeechSource',
          '/shared/host/recordSpeechText',
          '/device/extensions/at365.speak/configuration/settings/recordSpeechSource',
          '/device/hostPages/sound/configuration/host/recordSpeechText',
        ].includes(String(change.path));
      return project(change, {
        path: privacySetting ? (v) => v : hide,
        before: privacySetting ? boolean : hide,
        after: privacySetting ? boolean : hide,
        beforePresent: boolean,
        afterPresent: boolean,
        secretChanged: boolean,
      });
    });
  });
  if (detail.error) {
    safe.error = { code: hostErrorCode(detail.error.code) as string };
    if (detail.error.message !== undefined)
      safe.error.message = hideAt(detail.error.message, '/error/message') as string;
    if (safe.error.code !== detail.error.code)
      notes.push({ path: '/error/code', reason: 'content-masked' });
  }
  // Earlier secret notes may contain an arbitrary JSON key. Keep their category, never that key.
  const reasons = new Set([
    'secret-field',
    'secret-or-url',
    'binary-metadata',
    'unsupported-value',
    'cyclic-value',
    'sanitization-failed',
    'policy-unavailable',
  ]);
  for (const reason of new Set(detail.contentNotes.map((n) => n.reason)))
    if (reasons.has(reason)) notes.push({ path: '', reason });
  return safe;
}
