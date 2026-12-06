import { useLayoutEffect, useRef, useState } from 'react';
import { canPreviewSpaceVideo, type SpaceVideoModel } from '../../../shared/space-extensions';
import { isOriginalImageUrl } from '../../ui/image-gallery';
import type { SpaceEntry } from '../space-presentation';
import { SpacePreviewPreparing } from '../SpacePreviewStatus';
import { reference, type ModuleContext, type SpaceModuleUI } from './types';

function VideoPane({
  ctx,
  entry,
  panelId,
}: {
  ctx: ModuleContext;
  entry: SpaceEntry;
  panelId: string;
}) {
  const [token] = useState(() => crypto.randomUUID());
  const [source, setSource] = useState<string | null>();
  const [failed, setFailed] = useState(false);
  const [metadataReady, setMetadataReady] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const context = useRef(ctx);
  context.current = ctx;
  const seenModel = useRef(false);
  const snapshot = ctx.module.data as SpaceVideoModel | undefined;
  const stopVersion = snapshot?.token === token ? snapshot.stopVersion : undefined;
  const action = (operation: string) => context.current.call({ operation, token }, true);
  useLayoutEffect(() => {
    let mounted = true;
    const element = video.current!;
    void context.current.call({ operation: 'read', token, entry: reference(entry) }, true).then(
      (result) => {
        if (mounted)
          setSource(result.source && isOriginalImageUrl(result.source) ? result.source : null);
      },
      () => {
        if (mounted) setSource(null);
      },
    );
    return () => {
      mounted = false;
      element.pause();
      element.removeAttribute('src');
      element.load();
      void action('close');
    };
  }, [token]);

  useLayoutEffect(() => {
    if (stopVersion !== undefined) {
      seenModel.current = true;
      if (stopVersion) video.current?.pause();
    } else if (seenModel.current) {
      video.current?.pause();
      setSource(null);
    }
  }, [stopVersion]);

  return (
    <>
      <div className="space-preview-image" id={panelId}>
        {(failed || source === null) && <span role="status">{ctx.t('space.error.preview')}</span>}
        {source !== null && !failed && !metadataReady && <SpacePreviewPreparing />}
        <video
          ref={video}
          aria-label={entry.name}
          hidden={!source || failed}
          src={source || undefined}
          width={640}
          height={360}
          preload="metadata"
          controls
          controlsList="nodownload nofullscreen noremoteplayback"
          disablePictureInPicture
          onLoadedMetadata={() => setMetadataReady(true)}
          onPlay={(event) => {
            const element = event.currentTarget;
            void action('play').then((result) => {
              if (!result.ok && video.current === element) element.pause();
            });
          }}
          onError={(event) => {
            if (!source) return;
            event.currentTarget.pause();
            setFailed(true);
            void action('close');
          }}
        />
      </div>
    </>
  );
}

export const videoUI: SpaceModuleUI = {
  id: 'video-preview',
  hidePreviewHeading: true,
  accepts: (entry) => !entry.directory && canPreviewSpaceVideo(entry.name),
  resizeBottom: true,
  bottom: ({ ctx, entry, panelId }) =>
    entry && (
      <VideoPane key={JSON.stringify(reference(entry))} ctx={ctx} entry={entry} panelId={panelId} />
    ),
};
