import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { SpaceAudioModel } from '../../../shared/space-extensions';
import { IconButton } from '../../ui/controls/IconButton';
import { isOriginalImageUrl } from '../../ui/image-gallery';
import { spaceRelativeKey, spaceName, type SpaceEntry } from '../space-presentation';
import { SpacePreviewPreparing } from '../SpacePreviewStatus';
import { reference, type ModuleContext, type SpaceModuleUI } from './types';

const model = (ctx: ModuleContext) => ctx.module.data as SpaceAudioModel | undefined;
const matches = (entry: SpaceEntry) => !entry.directory && entry.media === 'sound';

function open(ctx: ModuleContext, entry: SpaceEntry) {
  const playback = model(ctx);
  ctx.select([entry.key], true);
  void ctx.call(
    playback?.persistent && playback.file === entry.key
      ? { operation: 'stop', token: playback.token }
      : { operation: 'play', entry: reference(entry) },
  );
}

function AudioPlayer({
  ctx,
  playback,
  selected,
  audio,
}: {
  ctx: ModuleContext;
  playback: SpaceAudioModel;
  selected: boolean;
  audio: RefObject<HTMLAudioElement | null>;
}) {
  const [failed, setFailed] = useState(false);
  const [metadataReady, setMetadataReady] = useState(false);
  const context = useRef(ctx);
  context.current = ctx;
  const { token, start } = playback;
  const source =
    playback.source && isOriginalImageUrl(playback.source) ? playback.source : undefined;
  useLayoutEffect(() => {
    const element = audio.current!;
    return () => {
      element.pause();
      element.removeAttribute('src');
      element.load();
    };
  }, [audio]);
  useLayoutEffect(() => {
    if (!source || !start) return;
    const element = audio.current!;
    void element.play().catch(() => {
      if (audio.current === element && element.error) setFailed(true);
    });
  }, [audio, source, start]);
  return (
    <>
      {selected && source && !failed && !metadataReady && <SpacePreviewPreparing />}
      {failed && <span role="status">{ctx.t('space.error.preview')}</span>}
      <audio
        ref={audio}
        aria-label={spaceName(playback.file)}
        src={source}
        hidden={!source || failed}
        controls
        controlsList="nodownload noremoteplayback"
        preload="metadata"
        onLoadedMetadata={() => setMetadataReady(true)}
        onPlay={(event) => {
          const element = event.currentTarget;
          void context.current.call({ operation: 'activate', token }, true).then((result) => {
            if (!result.ok && audio.current === element) element.pause();
          });
        }}
        onError={() => {
          if (source) setFailed(true);
        }}
        onEnded={() => void context.current.call({ operation: 'stop', token }, true)}
      />
    </>
  );
}

export const audioUI: SpaceModuleUI = {
  id: 'audio-preview',
  accepts: matches,
  hidePreviewHeading: true,
  resizeBottom: true,
  previewToolbar: (ctx, entry) => {
    const playback = model(ctx);
    const file = playback?.persistent ? playback.file : entry.key;
    return <span className="space-preview-track" title={spaceRelativeKey(file)}>{spaceName(file)}</span>;
  },
  open,
  menu(ctx, entries, _pointed, _opener, selectionSize) {
    if (selectionSize !== 1 || !matches(entries[0])) return [];
    const entry = entries[0];
    const playback = model(ctx);
    return [
      {
        label: ctx.t(
          playback?.persistent && playback.file === entry.key
            ? 'space.action.stop'
            : 'space.action.listen',
        ),
        icon: 'music',
        disabled: ctx.model.content.busy,
        run: () => open(ctx, entry),
      },
    ];
  },
  persistent: (ctx) => !!model(ctx)?.persistent,
  bottom: function PlaybackPane({ ctx, entry: sound }) {
    const playback = model(ctx);
    const context = useRef(ctx);
    context.current = ctx;
    const audio = useRef<HTMLAudioElement>(null);
    const [read, setRead] = useState<{ selection: string; state: 'pending' | 'failed' }>();
    const selected = sound && JSON.stringify(reference(sound));
    const persistent = !!playback?.persistent;
    useLayoutEffect(() => {
      if (!selected || persistent) return;
      const token = crypto.randomUUID();
      let active = true;
      setRead({ selection: selected, state: 'pending' });
      void context.current
        .call({ operation: 'read', token, entry: JSON.parse(selected) }, true)
        .then(
          (result) => {
            if (active && !result.ok) setRead({ selection: selected, state: 'failed' });
          },
          () => {
            if (active) setRead({ selection: selected, state: 'failed' });
          },
        );
      return () => {
        active = false;
        void context.current.call({ operation: 'close', token }, true);
      };
    }, [selected, persistent]);
    const isSelected =
      playback && sound?.key === playback.file && sound.generation === playback.generation;
    const current = persistent || isSelected ? playback : undefined;
    // The play controls receive their source in a page snapshot after the read succeeds.
    useLayoutEffect(() => {
      if (isSelected && current?.source) setRead(undefined);
    }, [isSelected, current?.source]);
    const selectedRead = read?.selection === selected && !persistent ? read?.state : undefined;
    const playTarget = sound && (!persistent || !isSelected) ? sound : undefined;
    return (
      <div className="space-playback" data-compact={!sound}>
        {current && !sound && <span
          className="space-preview-track"
          role="status"
          title={spaceRelativeKey(current.file)}
        >
          {spaceName(current.file)}
        </span>}
        {!current?.source && (selectedRead === 'pending' || (isSelected && persistent)) && (
          <SpacePreviewPreparing />
        )}
        {selectedRead === 'failed' && (
          <span role="status">{ctx.t('space.error.preview')}</span>
        )}
        {current?.source && (
          <AudioPlayer
            key={current.token}
            ctx={ctx}
            playback={current}
            selected={!!isSelected}
            audio={audio}
          />
        )}
        {(current || playTarget) && (
          <>
            <IconButton
              className="space-playback-play"
              icon="play"
              label={ctx.t('space.previewPane.play')}
              hint={playTarget && ctx.t('space.previewPane.play') + ' · ' + playTarget.name}
              aria-description={playTarget?.name}
              disabled={!playTarget || ctx.model.content.busy}
              onClick={() => {
                if (playTarget) void ctx.call({ operation: 'play', entry: reference(playTarget) });
              }}
            />
            <IconButton
              className="space-playback-stop"
              icon="square"
              label={ctx.t('space.previewPane.stop')}
              disabled={!persistent}
              onClick={() => void ctx.call({ operation: 'stop', token: current?.token })}
            />
          </>
        )}
      </div>
    );
  },
};
