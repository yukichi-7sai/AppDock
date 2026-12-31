import { useLayoutEffect, useRef, useState } from 'react';
import {
  spaceGenerationKinds,
  type SpaceGenerationAction,
  type SpaceGenerationModel,
} from '../../../shared/space-generation';
import { jobModeKeys } from '../../../shared/space';
import { SpaceGenerationPanel } from '../SpaceGenerationPanel';
import type { ModuleContext, SpaceModuleUI } from './types';

const model = (ctx: ModuleContext) => ctx.module.data as SpaceGenerationModel | undefined;
const perform = (ctx: ModuleContext, input: SpaceGenerationAction) =>
  ctx.call({ operation: input.kind, input }, true);
function GenerationPane({
  ctx,
  data,
  columnOutlet,
  onClose,
}: {
  ctx: ModuleContext;
  data: SpaceGenerationModel;
  columnOutlet: HTMLDivElement | null;
  onClose: () => void;
}) {
  const jobModeKey = jobModeKeys[data.active!];
  const savedRatio = ctx.model.content.view.generationRatio ?? 0.64;
  const jobsInColumn = ctx.model.content.view.generationJobsInColumn ?? false;
  const [revealingJob, setRevealingJob] = useState(!!data.targetJobId);
  const [ratio, setRatio] = useState(
    data.targetJobId && !jobsInColumn && savedRatio === 1 ? 0.64 : savedRatio,
  );
  const element = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    setRevealingJob(!!data.targetJobId);
    if (data.targetJobId && !jobsInColumn) setRatio((value) => (value === 1 ? 0.64 : value));
    const frame = requestAnimationFrame(() => {
      if (data.targetJobId) {
        const job = ctx.root.current?.querySelector<HTMLElement>(
          '.space-generation-jobs [data-job-id="' + CSS.escape(data.targetJobId) + '"]',
        );
        if (job) {
          job.focus();
          job.scrollIntoView({ block: 'nearest' });
          return;
        }
      }
      const input = element.current?.querySelector<HTMLTextAreaElement>('textarea[name="text"]');
      (input?.closest('[inert]')
        ? element.current?.querySelector<HTMLElement>('[role="separator"]')
        : input
      )?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [data.active, data.targetJobId, data.openRevision]);
  return (
    <div className="space-extension-contents" ref={element}>
      <SpaceGenerationPanel
        key={data.active}
        model={data}
        folder={ctx.model.content.folderPath}
        canWrite={ctx.model.content.canWrite}
        onClose={onClose}
        jobMode={ctx.model.content.view[jobModeKey]}
        onJobModeChange={(mode) => void ctx.view({ [jobModeKey]: mode })}
        mode={ctx.model.content.view.generationMode ?? 'split'}
        onModeChange={(generationMode) => void ctx.view({ generationMode })}
        jobsMinimized={!revealingJob && !!ctx.model.content.view.generationJobsMinimized}
        onJobsMinimizedChange={(generationJobsMinimized) => {
          setRevealingJob(false);
          void ctx.view({ generationJobsMinimized });
        }}
        ratio={ratio}
        onRatio={(value) => {
          setRatio(value);
          void ctx.view({ generationRatio: value });
        }}
        jobsColumn={{
          open: jobsInColumn,
          outlet: columnOutlet,
          splitLabel: ctx.t('management.splitLeft'),
          joinLabel: ctx.t('management.joinColumns'),
          onToggle: () => void ctx.view({ generationJobsInColumn: !jobsInColumn }),
        }}
        act={(action) => perform(ctx, action)}
      />
    </div>
  );
}
export const generationUI: SpaceModuleUI = {
  id: 'generation',
  right: {
    actions: (ctx) =>
      spaceGenerationKinds
        .filter((media) => ctx.module.settingValues?.[media] !== false)
        .map((media) => ({
          id: media,
          icon: media === 'text' ? 'file' : media === 'image' ? 'image' : 'volume',
          label: ctx.t(`spaceGeneration.${media}`),
          open: () => perform(ctx, { kind: 'open', media }),
        })),
    close: (ctx) => perform(ctx, { kind: 'close' }),
    pane(ctx, columnOutlet, onClose) {
      const data = model(ctx);
      if (!data?.active) return;
      const view = ctx.model.content.view;
      return {
        actionId: data.active,
        openRevision: data.openRevision,
        open: true,
        title: ctx.t(`spaceGeneration.${data.active}`),
        showHeader: false,
        width: view.generationWidth ?? 392,
        minWidth: 280,
        widthLabel: ctx.t('spaceGeneration.width'),
        saveWidth: (generationWidth) => ctx.view({ generationWidth }),
        children: <GenerationPane ctx={ctx} data={data} columnOutlet={columnOutlet} onClose={onClose} />,
        column: view.generationJobsInColumn
          ? {
              open: true,
              title: ctx.t('spaceGeneration.jobsPane'),
              showHeader: false,
              width: view.generationJobsWidth ?? 320,
              minWidth: 280,
              widthLabel: ctx.t('spaceGeneration.jobsWidth'),
              saveWidth: (generationJobsWidth) => ctx.view({ generationJobsWidth }),
              className: 'space-generation-jobs-column',
              children: null,
            }
          : undefined,
      };
    },
  },
};
