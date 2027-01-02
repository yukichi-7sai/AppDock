import { randomUUID } from 'node:crypto';
import { spaceExtensionCatalog } from '../../../shared/core-plugins/space-extensions';
import { validSplit } from '../../../shared/narration-plan';
import { hostText } from '../../../shared/i18n';
import {
  validTiming,
  spaceGenerationKinds,
  type SpaceGenerationAction,
} from '../../../shared/space-generation';
import { AiError, ImageAiError } from '../generation-ai/generation-errors';
import { AutomationError } from '../../core/automation/appdock-api';
import { JobActionError } from '../../core/jobs/background-jobs';
import { SpaceGenerationUserError } from '../generation-ai/generation-store';
import { TtsError } from '../generation-ai/tts-error';
import type { ExtensionDefinition } from './registry';

function validAction(value: unknown): value is SpaceGenerationAction {
  if (!value || typeof value !== 'object' || !('kind' in value)) return false;
  const a = value as SpaceGenerationAction;
  switch (a.kind) {
    case 'open':
      return spaceGenerationKinds.includes(a.media);
    case 'remix':
      return typeof a.jobId === 'string' && validTiming(a.timing);
    case 'sample':
    case 'draft':
    case 'generate':
      return (
        spaceGenerationKinds.includes(a.media) &&
        !!a.draft &&
        (a.kind !== 'sample' || (a.media === 'sound' && !!a.draft.narration)) &&
        (a.draft.narrationSplit === undefined ||
          (a.media === 'sound' && validSplit(a.draft.narrationSplit))) &&
        (a.draft.narration === undefined ||
          (a.media === 'sound' && validTiming(a.draft.narration))) &&
        typeof a.draft.text === 'string' &&
        typeof a.draft.name === 'string' &&
        typeof a.draft.connectionId === 'string' &&
        Array.isArray(a.draft.references) &&
        a.draft.references.every((id) => typeof id === 'string')
      );
    case 'confirm-remove':
    case 'dismiss-remove':
      return typeof a.jobId === 'string' && typeof a.token === 'string';
    case 'prepare-remove':
    case 'cancel':
    case 'retry-save':
    case 'resume':
    case 'restore':
    case 'export':
      return typeof a.jobId === 'string';
    case 'preview':
    case 'reveal':
    case 'open-file':
    case 'copy-text':
      return typeof a.jobId === 'string' && typeof a.resultId === 'string';
    case 'reference-preview':
      return typeof a.id === 'string';
    case 'stop':
    case 'close':
    case 'recovery-folder':
      return true;
    default:
      return false;
  }
}

export const generationPanel: ExtensionDefinition = {
  ...spaceExtensionCatalog.generation,
  create(ctx, active) {
    const service = ctx.generation;
    let token = randomUUID();
    return {
      snapshot: () => service?.model(),
      dialogAction(call) {
        const action = call.input;
        return (
          validAction(action) &&
          call.operation === action.kind &&
          (action.kind === 'confirm-remove' || action.kind === 'dismiss-remove') &&
          !!service?.matchesRemoval(action.jobId, action.token)
        );
      },
      targets: () =>
        service?.acceptsReferenceDrops() ? [{ id: 'references', token, kinds: ['file'] }] : [],
      drop: async (_id, items, current) => {
        await service?.drop(
          items.map((item) => item.path),
          current,
        );
      },
      stopPlayback: () => service?.stop(),
      leaveFolder: () => service?.stop(),
      dispose(reason) {
        if (reason === 'disabled') service?.closePanel();
        else service?.suspend();
      },
      async act(call) {
        const action = call.input;
        if (!service || ctx.busy() || !validAction(action) || call.operation !== action.kind)
          return { ok: false };
        if (['open', 'close', 'restore'].includes(action.kind)) token = randomUUID();
        const request = token;
        try {
          if (action.kind === 'preview' || action.kind === 'sample') ctx.stopPlayback();
          return await service.act(
            action,
            ctx.view.get().folder,
            ctx.selected(),
            () => active() && token === request,
          );
        } catch (error) {
          if (!active() || token !== request) return { ok: false };
          service.reportDiagnostic?.(error);
          return {
            ok: false,
            error:
              error instanceof SpaceGenerationUserError ||
              error instanceof ImageAiError ||
              error instanceof TtsError ||
              error instanceof AiError ||
              error instanceof AutomationError
                ? error.message
                : error instanceof JobActionError
                  ? hostText(error.issue)
                  : hostText('spaceGeneration.failed'),
          };
        }
      },
    };
  },
};
