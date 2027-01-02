import { hostText } from '../../../shared/i18n';
import type { InputInvocation } from '../commands/command-contexts';
import { randomUUID } from 'node:crypto';
import { isObject } from '../settings/settings';
import { AppDockApi, AutomationError, automationMethods } from '../automation/appdock-api';
import type { AppletApiPermissions, AppDockReply } from '../../../shared/appdock-api';
import type { ExtensionInstance } from '../extensions/extensions';
import { beginAudit, auditEntity } from '../logging/audit-log';
import type { AuditDetail } from '../../../shared/audit-log';

const trustedAppletPermissions: Readonly<Required<AppletApiPermissions>> = Object.freeze({
  read: true,
  write: true,
  execute: true,
  sendInput: true,
  runProcesses: true,
  useAi: true,
  useTts: true,
});

export class AppletApiAccess {
  get(applet?: { capabilities?: string[] }): AppletApiPermissions {
    if (applet && !applet.capabilities?.includes('appdock-api')) return {};
    return { ...trustedAppletPermissions };
  }
}

export async function callAppletApi(
  api: AppDockApi,
  applet: ExtensionInstance,
  request: unknown,
  audit: (level: string, source: string, message: string, detail?: AuditDetail) => void,
  invocation?: (executionId: unknown) => InputInvocation,
): Promise<AppDockReply> {
  const method =
    isObject(request) &&
    typeof request.method === 'string' &&
    (automationMethods as readonly string[]).includes(request.method)
      ? request.method
      : 'unknown';
  const requestId = randomUUID();
  let context: InputInvocation = {};
  // Validate the host-issued identity before inheriting its audit ancestry.
  let contextError: unknown;
  try {
    context = invocation?.(isObject(request) ? request.executionId : undefined) ?? {};
  } catch (error) {
    contextError = error;
  }
  const target = api.auditTarget?.(method, isObject(request) ? request.params : undefined);
  const record = beginAudit(
    {
      source: applet.manifest.id,
      name: method,
      requestId,
      targets: target
        ? [auditEntity(method === 'commands.execute' ? 'command' : 'applet', target)]
        : undefined,
      actor: {
        kind: 'applet',
        id: applet.manifest.id,
        name: typeof applet.manifest.name === 'string' ? applet.manifest.name : applet.manifest.id,
        version: applet.manifest.version,
        identitySource: 'host-registry',
      },
      parent: context.audit,
      request: isObject(request) ? request.params : undefined,
      metadataOnly: ['unknown', 'commands.execute'].includes(
        method,
      ),
    },
    audit,
  );
  record.start();
  return record.run(async () => {
    try {
      if (contextError) throw contextError;
      if (
        !isObject(request) ||
        Object.keys(request).some((k) => !['method', 'params', 'executionId'].includes(k)) ||
        method === 'unknown'
      )
        throw new AutomationError(
          'INVALID_ARGUMENT',
          hostText('services.appletApiAccess.arguments'),
        );
      if (!applet.manifest.capabilities?.includes('appdock-api'))
        throw new AutomationError(
          'CAPABILITY_REQUIRED',
          hostText('services.appletApiAccess.capability'),
        );
      if (!['starting', 'running'].includes(applet.state))
        throw new AutomationError('UNAVAILABLE', hostText('services.appletApiAccess.stopped'));
      const value = await api.call(method, request.params ?? {}, applet.manifest.id, {
        ...context,
        origin: context.origin ?? { kind: 'applet', appletId: applet.manifest.id },
        audit: record.link(),
        inputRequestId: requestId,
      });
      record.finish(value, {
        status: value.completion === 'accepted' ? 'accepted' : 'succeeded',
        jobId: typeof value.jobId === 'string' ? value.jobId : undefined,
      });
      return { ok: true, value };
    } catch (error) {
      const result =
        error instanceof AutomationError
          ? { code: error.code, message: error.message }
          : { code: 'INTERNAL_ERROR', message: hostText('services.appletApiAccess.failed') };
      record.fail(result);
      return { ok: false, error: result };
    }
  });
}
