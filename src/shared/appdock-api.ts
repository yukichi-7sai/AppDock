import { localizedMetadata } from './translation-metadata';
import { hostText } from './i18n';
import {
  generationOperations,
  type GenerationCreate,
  type GenerationJobView,
  type GenerationReadResult,
} from './generation-api';
import { aiOperations } from './ai-api';
import { customCommandOperations } from './custom-commands';
import { processLaunchOperations } from './process-launch';
import { settingsOperations } from './settings-operations';
import { ttsSequenceOperations } from './tts-sequences';
// Common operations serve the host and Applets; MCP modules own their public tools.
export const appDockOperations = localizedMetadata(
  () =>
    ({
      ...aiOperations,
      ...generationOperations,
      ...customCommandOperations,
      ...processLaunchOperations,
      ...settingsOperations,
      ...ttsSequenceOperations,
      'tts.speak': {
        callers: ['host', 'applet'],
        permissions: ['read', 'execute', 'useTts'],
        inputSchema: {
          type: 'object',
          properties: {
            text: {
              type: 'string',
              minLength: 1,
            },
            connectionId: {
              type: 'string',
              minLength: 1,
              maxLength: 100,
              pattern: '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$',
              description:
                '登録済み音声サーバーのID。省略時は既定のサーバーを使用します。声は選択したサーバーの設定を使用し、既定のサーバーは変更しません。',
            },
            instructions: {
              type: 'string',
              description:
                '話し方・感情などのニュアンス。省略時は既定値、空文字・空白のみは既定値を使いません。設定された常時付与分は毎回追加します。送信しない接続設定ではすべて無視して読み上げます。',
            },
            requestId: {
              type: 'string',
              minLength: 1,
              maxLength: 100,
            },
          },
          required: ['text', 'requestId'],
          additionalProperties: false,
        },
      },
      'tts.connections.list': {
        callers: ['host', 'applet'],
        permissions: ['read', 'useTts'],
        inputSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
      },
      'tts.voices.list': {
        callers: ['host', 'applet'],
        permissions: ['read', 'useTts'],
        inputSchema: {
          type: 'object',
          properties: {},
          required: [],
          additionalProperties: false,
        },
      },
      'tts.jobs.get': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: {
          type: 'object',
          properties: {
            jobId: {
              type: 'string',
              minLength: 1,
              maxLength: 100,
            },
          },
          required: ['jobId'],
          additionalProperties: false,
        },
      },
      'tts.stop': {
        callers: ['host', 'applet'],
        permissions: ['read', 'execute'],
        inputSchema: {
          type: 'object',
          properties: {
            jobId: {
              type: 'string',
              minLength: 1,
              maxLength: 100,
            },
          },
          required: ['jobId'],
          additionalProperties: false,
        },
      },

      'ui.ribbon.get': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: {
          type: 'object',
          properties: {
            contextId: { type: 'string', enum: ['primary'] },
            schemaVersion: { type: 'integer', enum: [1, 2] },
          },
          additionalProperties: false,
        },
      },
      'ui.assets.get': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: {
          type: 'object',
          properties: { id: { type: 'string', maxLength: 64 } },
          required: ['id'],
          additionalProperties: false,
        },
      },
      'ui.actions.invoke': {
        callers: ['host', 'applet'],
        permissions: ['execute'],
        inputSchema: {
          type: 'object',
          properties: {
            contextId: { type: 'string', enum: ['primary'] },
            epoch: { type: 'string', maxLength: 100 },
            requestId: { type: 'string', minLength: 1, maxLength: 100 },
            actionId: { type: 'string', maxLength: 250 },
          },
          required: ['epoch', 'requestId', 'actionId'],
          additionalProperties: false,
        },
      },
      'system.getInfo': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
      },
      'applets.list': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
      },
      'settings.getSchema': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: {
          type: 'object',
          properties: {
            appletId: {
              type: 'string',
              maxLength: 200,
            },
          },
          additionalProperties: false,
        },
      },
      'settings.get': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: {
          type: 'object',
          properties: {
            appletId: {
              type: 'string',
              maxLength: 200,
            },
          },
          additionalProperties: false,
        },
      },
      'applets.get': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              maxLength: 200,
            },
          },
          required: ['id'],
          additionalProperties: false,
        },
      },
      'commands.list': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
      },
      'commands.execute': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              maxLength: 200,
            },
            args: {
              type: 'object',
              description: 'commands.listで取得したinputSchemaに従う引数',
            },
          },
          required: ['id'],
          additionalProperties: false,
        },
      },
      'shortcuts.get': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
      },
      'touchpadGestures.get': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      },
      'gestures.get': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
      },
      'ribbon.get': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
      },
      'tray.get': {
        callers: ['host', 'applet'],
        permissions: ['read'],
        inputSchema: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
      },
    }) as const,
);
export type ApiCaller = 'host' | 'applet';
export function operationsFor(caller: ApiCaller) {
  return Object.entries(appDockOperations).filter(([, d]) =>
    (d.callers as readonly string[]).includes(caller),
  );
}
export type AppDockMethod = keyof typeof appDockOperations;
export const appDockMethods = Object.keys(appDockOperations) as AppDockMethod[];
export const appletApiPermissionLabels = localizedMetadata(
  () =>
    ({
      useAi: hostText('settings.appdock-api.ai'),
      useTts: hostText('settings.appdock-api.tts'),
      sendInput: hostText('settings.appdock-api.input'),
      runProcesses: hostText('settings.appdock-api.process'),
      read: hostText('settings.appdock-api.read'),
      execute: hostText('settings.appdock-api.execute'),
      write: hostText('settings.appdock-api.write'),
    }) as const,
);
export type AppletApiPermission = keyof typeof appletApiPermissionLabels;
export type AppletApiPermissions = Partial<Record<AppletApiPermission, boolean>>;
export type AppDockReply =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; error: { code: string; message: string } };
export class AppDockApiError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export type AppDockResult<M extends AppDockMethod> = M extends
  'generation.jobs.create' | 'generation.jobs.get' | 'generation.jobs.cancel'
  ? GenerationJobView
  : M extends 'generation.jobs.list'
    ? { jobs: GenerationJobView[] }
    : M extends 'generation.jobs.release'
      ? { released: boolean }
      : M extends 'generation.results.read'
        ? GenerationReadResult
        : M extends 'ai.models.list'
          ? { models: import('./ai').AiModel[] }
          : M extends 'tts.sequences.speak'
            ? import('./tts-sequences').TtsSequenceReceipt
            : M extends 'tts.sequences.get' | 'tts.sequences.stop'
              ? import('./tts-sequences').TtsSequenceJob
              : M extends 'tts.speak'
                ? import('./tts').TtsSpeakResult
                : M extends 'tts.connections.list'
                  ? import('./tts').TtsConnectionsResult
                  : M extends 'tts.voices.list'
                    ? import('./tts').TtsVoicesResult
                    : M extends 'tts.jobs.get' | 'tts.stop'
                      ? import('./tts').TtsJob
                      : Record<string, unknown>;
export interface AppDockClient {
  call<M extends AppDockMethod>(
    method: M,
    params?: M extends 'generation.jobs.create'
      ? GenerationCreate
      : M extends 'generation.jobs.get' | 'generation.jobs.cancel' | 'generation.jobs.release'
        ? { jobId: string }
        : M extends 'generation.results.read'
          ? { jobId: string; resultId: string }
          : M extends 'tts.sequences.speak'
            ? import('./tts-sequences').TtsSequenceInput
            : M extends 'tts.sequences.get' | 'tts.sequences.stop'
              ? { sequenceId: string }
              : M extends 'tts.speak'
                ? import('./tts').TtsSpeakInput
                : M extends 'tts.jobs.get' | 'tts.stop'
                  ? { jobId: string }
                  : Record<string, unknown>,
  ): Promise<AppDockResult<M>>;
}
export function createAppDockClient(
  request: (method: string, params: unknown) => Promise<AppDockReply>,
): AppDockClient {
  const call = async (method: AppDockMethod, params: Record<string, unknown> = {}) => {
    const reply = await request('host.appdock.call', { method, params });
    if (!reply.ok) throw new AppDockApiError(reply.error.code, reply.error.message);
    return reply.value;
  };
  return { call: call as AppDockClient['call'] };
}
