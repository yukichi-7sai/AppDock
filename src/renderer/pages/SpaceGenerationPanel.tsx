import { textEncodings, type TextEncoding } from '../../shared/text-reference';
import type { SpaceGenerationPanelMode } from '../../shared/space';
import { Icon } from '../Icon';
import { IconButton } from '../ui/controls/IconButton';
import { SettingsInput, SettingsTextarea } from '../settings-ui/SettingsInput';
import { ActionButton } from '../ui/controls/ActionButton';
import {
  SettingsDescriptionButton,
  SettingsDescriptionIcon,
} from '../settings-ui/SettingsHintIcon';
import {
  SplitScrollContainer,
  type SplitScrollColumn,
} from '../ui/split-scroll/SplitScrollContainer';
import { PagePaneHeading } from '../page-panes/PagePaneLayout';
import { PageNotice } from '../ui/page/PageNotice';
import { MediaPreviewDialog } from '../ui/media-preview/MediaPreviewDialog';
import { JobCleanupDialog } from '../system-management/JobCleanupDialog';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import {
  spaceGenerationPhase,
  type SpaceGenerationAction,
  type SpaceGenerationDraft,
  type SpaceGenerationJob,
  type SpaceGenerationModel,
} from '../../shared/space-generation';
import { automaticGenerationName, generationFilename } from '../../shared/generation-filename';
import { imageQualities, type ImageFormat } from '../../shared/image-ai';
import { useHostTranslation } from '../HostTranslation';
import { type PageNoticeRequest } from '../ui/page/PageNotice';
import './space-generation.css';

export function SpaceGenerationPanel({
  model,
  folder,
  canWrite,
  onClose,
  mode,
  onModeChange,
  ratio,
  onRatio,
  jobsMinimized,
  onJobsMinimizedChange,
  jobsColumn,
  act,
}: {
  model: SpaceGenerationModel;
  folder: string;
  canWrite: boolean;
  onClose(): void;
  mode: SpaceGenerationPanelMode;
  onModeChange(value: SpaceGenerationPanelMode): void;
  ratio: number;
  onRatio(value: number): void;
  jobsMinimized: boolean;
  onJobsMinimizedChange(minimized: boolean): void;
  jobsColumn: SplitScrollColumn;
  act(
    action: SpaceGenerationAction,
  ): Promise<{ ok?: boolean; error?: string; source?: string; text?: string; token?: string }>;
}) {
  const { t } = useHostTranslation();
  const media = model.active!;
  const id = useId();
  const [draft, setDraft] = useState(model.drafts[media]);
  const current = useRef(draft);
  current.current = draft;
  const [notice, setNotice] = useState<PageNoticeRequest>();
  const [invalid, setInvalid] = useState<string>();
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const jobsList = useRef<HTMLDivElement>(null);
  const removing = useRef(false);
  const [removalBusy, setRemovalBusy] = useState(false);
  const [removal, setRemoval] = useState<{
    job: SpaceGenerationJob;
    token: string;
    opener: HTMLElement;
  }>();
  const [preview, setPreview] = useState<{
    source?: string;
    text?: string;
    name: string;
    opener: HTMLElement | null;
  }>();
  useLayoutEffect(() => {
    current.current = model.drafts[media];
    setDraft(model.drafts[media]);
    setInvalid(undefined);
  }, [media, model.draftRevision]);
  const image = model.imageServers.find((server) => server.id === draft.connectionId);
  const sound = model.soundServers.find((server) => server.id === draft.connectionId);
  const servers =
    media === 'text'
      ? model.textServers
      : media === 'image'
        ? model.imageServers
        : model.soundServers;
  const items = model.jobs.filter((job) => job.media === media);
  const title = t(`spaceGeneration.${media}`);
  const edit = (patch: Partial<SpaceGenerationDraft>) => {
    const next = { ...current.current, ...patch };
    current.current = next;
    setDraft(next);
    if (invalid) setNotice(undefined);
    setInvalid(undefined);
    void act({ kind: 'draft', media, draft: next });
  };
  const option = (patch: NonNullable<SpaceGenerationDraft['options']>) =>
    edit({ options: { ...draft.options, ...patch } });
  const run = async (
    action: SpaceGenerationAction,
    anchor = document.activeElement as HTMLElement | null,
  ) => {
    const result = await act(action);
    if (result.error) setNotice({ message: result.error, anchor });
    return result;
  };
  const prepareRemoval = async (job: SpaceGenerationJob, opener: HTMLElement) => {
    if (removing.current || removal) return;
    removing.current = true;
    try {
      const { token } = await run({ kind: 'prepare-remove', jobId: job.id }, opener);
      if (token) setRemoval({ job, opener, token });
    } finally {
      removing.current = false;
    }
  };
  const finishRemoval = async (confirm: boolean) => {
    if (!removal || removing.current) return;
    removing.current = true;
    setRemovalBusy(true);
    try {
      await run({
        kind: confirm ? 'confirm-remove' : 'dismiss-remove',
        jobId: removal.job.id,
        token: removal.token,
      }, jobsList.current);
    } finally {
      setRemoval(undefined);
      removing.current = false;
      setRemovalBusy(false);
    }
  };
  const fail = (field: string, message: string) => {
    setInvalid(field);
    const anchor = document.getElementById(id + '-' + field);
    anchor?.focus();
    setNotice({ message, anchor });
  };
  const manualName = !!draft.name.trim();
  const format =
    media === 'text'
      ? (draft.textFormat ?? 'txt')
      : media === 'sound'
        ? 'wav'
        : (draft.options?.format ?? image?.defaults.format ?? 'png');
  const suffix = '.' + (format === 'jpeg' ? 'jpg' : format);
  const name = manualName
    ? draft.name
    : generationFilename(automaticGenerationName(draft.text), suffix, 0, true).slice(
        0,
        -suffix.length,
      );
  const submit = async () => {
    if (submitting.current) return;
    if (!servers.some((server) => server.id === draft.connectionId))
      return fail('server', t('spaceGeneration.required'));
    if (!draft.text.trim()) return fail('text', t('spaceGeneration.required'));
    const unresolved =
      media === 'text' &&
      model.textReferences.find((ref) => draft.references.includes(ref.id) && !ref.readable);
    if (unresolved)
      return fail('encoding-' + unresolved.id, t('spaceGeneration.textReferenceInvalid'));
    if (!canWrite) return fail('generate', t('spaceGeneration.readOnly'));
    try {
      generationFilename(name.trim(), suffix, 0, !draft.name.trim());
    } catch (error) {
      return fail(
        'name',
        t(
          (error as Error).message === 'FILENAME_TOO_LONG'
            ? 'spaceGeneration.filenameLong'
            : 'spaceGeneration.filenameInvalid',
        ),
      );
    }
    submitting.current = true;
    setPending(true);
    setNotice(undefined);
    try {
      await run({ kind: 'generate', media, draft: current.current });
    } finally {
      submitting.current = false;
      setPending(false);
    }
  };
  const footer = (
    <div className="space-generation-submit">
      <div className="space-generation-label">
        <label htmlFor={id + '-name'}>{t('spaceGeneration.name')}</label>
        <span className="space-generation-name-mode">
          {t(manualName ? 'spaceGeneration.manual' : 'spaceGeneration.auto')}
        </span>
        <SettingsDescriptionIcon
          title={t('spaceGeneration.name')}
          description={t('spaceGeneration.nameHint')}
        />
      </div>
      <div className="space-generation-name">
        <SettingsInput
          id={id + '-name'}
          name="filename"
          value={name}
          commitOn="input"
          spellCheck={false}
          aria-invalid={invalid === 'name'}
          aria-describedby={invalid === 'name' ? id + '-error' : undefined}
          onChange={(event) => edit({ name: event.target.value })}
        />
        <span>{suffix}</span>
        <IconButton
          icon="refresh"
          label={t('spaceGeneration.resetName')}
          disabled={!draft.name}
          onClick={() => edit({ name: '' })}
        />
      </div>
      <div className="space-generation-destination">
        <Icon name="folder" size={15} />
        <span title={folder}>{folder}</span>
        <SettingsDescriptionIcon
          title={t('spaceGeneration.destination')}
          description={t('spaceGeneration.destinationHint')}
        />
      </div>
      <ActionButton id={id + '-generate'} type="submit" appearance="filled" pending={pending}>
        {t('spaceGeneration.generate')}
      </ActionButton>
    </div>
  );
  return (
    <>
      <form
        className="space-generation-panel"
        data-settings-control-size=""
        aria-label={title}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <PagePaneHeading title={title} onClose={onClose}>
          <PageNotice
            request={notice}
            messageId={id + '-error'}
            status={model.error ?? ''}
            refresh={model.recoveryIssue ? () => void run({ kind: 'recovery-folder' }) : undefined}
            busy={pending}
            label={t('spaceGeneration.details')}
            refreshLabel={t('generationJobs.recoveryFolder')}
          />
        </PagePaneHeading>
        <SplitScrollContainer
          secondColumn={jobsColumn}
          secondCollapse={{ minimized: jobsMinimized, onChange: onJobsMinimizedChange }}
          mode={mode}
          onModeChange={onModeChange}
          modeLabels={{ split: t('navigation.split'), unified: t('navigation.unified') }}
          ratio={ratio}
          onRatioChange={onRatio}
          resizeLabel={t('spaceGeneration.resize')}
          resizeHint={t('spaceGeneration.resizeHint')}
          showFirstToolbar={false}
          first={{
            label: t('spaceGeneration.form'),
            footer,
            children: (
              <div className="space-generation-fields">
                <div className="space-generation-field">
                  <label htmlFor={id + '-server'}>
                    {t(
                      media === 'text'
                        ? 'spaceGeneration.textServer'
                        : media === 'image'
                          ? 'space.generation.imageServer'
                          : 'space.generation.soundServer',
                    )}
                  </label>
                  <select
                    id={id + '-server'}
                    name="connection"
                    value={draft.connectionId}
                    aria-invalid={invalid === 'server'}
                    aria-describedby={invalid === 'server' ? id + '-error' : undefined}
                    onChange={(event) =>
                      edit({
                        connectionId: event.target.value,
                        options: undefined,
                        instructions: undefined,
                      })
                    }
                  >
                    <option value="">{t('spaceGeneration.selectServer')}</option>
                    {draft.connectionId &&
                      !servers.some((server) => server.id === draft.connectionId) && (
                        <option value={draft.connectionId}>{draft.connectionId}</option>
                      )}
                    {servers.map((server) => (
                      <option key={server.id} value={server.id}>
                        {server.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-generation-field">
                  <label htmlFor={id + '-text'}>
                    {t(
                      media === 'text'
                        ? 'spaceGeneration.textInstruction'
                        : media === 'image'
                          ? 'space.generation.imageInput'
                          : 'space.generation.soundInput',
                    )}
                  </label>
                  <SettingsTextarea
                    id={id + '-text'}
                    name="text"
                    rows={5}
                    commitOn="input"
                    value={draft.text}
                    aria-invalid={invalid === 'text'}
                    aria-describedby={invalid === 'text' ? id + '-error' : undefined}
                    onChange={(event) => edit({ text: event.target.value })}
                  />
                </div>
                {media === 'text' ? (
                  <>
                    <div className="space-generation-field">
                      <label htmlFor={id + '-input'}>{t('spaceGeneration.textInput')}</label>
                      <SettingsTextarea
                        id={id + '-input'}
                        name="input"
                        rows={3}
                        commitOn="input"
                        value={draft.input ?? ''}
                        onChange={(event) => edit({ input: event.target.value })}
                      />
                    </div>
                    <div
                      className="space-generation-references"
                      data-space-generation-references="true"
                      data-space-drop-target="references"
                      role="group"
                      aria-label={t('spaceGeneration.textFiles')}
                    >
                      <div className="space-generation-label">
                        <span>{t('spaceGeneration.textFiles')}</span>
                        <span className="space-generation-reference-count">
                          {draft.references.length}
                        </span>
                        <SettingsDescriptionIcon
                          title={t('spaceGeneration.textFiles')}
                          description={t('spaceGeneration.textFilesHint')}
                        />
                      </div>
                      {!draft.references.length && (
                        <p className="space-generation-drop-hint">
                          {t('spaceGeneration.textDrop')}
                        </p>
                      )}
                      {model.textReferences
                        .filter((ref) => draft.references.includes(ref.id))
                        .map((ref) => {
                          const selected = draft.encodings?.[ref.id] ?? '';
                          return (
                            <div className="space-generation-text-file" key={ref.id}>
                              <span className="space-generation-filename" title={ref.name}>
                                {ref.name}
                              </span>
                              <IconButton
                                icon="search"
                                label={t('spaceGeneration.previewFile', { name: ref.name })}
                                disabled={!ref.readable}
                                onClick={async (event) => {
                                  const opener = event.currentTarget;
                                  const response = await run({
                                    kind: 'reference-preview',
                                    id: ref.id,
                                    encoding: selected || undefined,
                                  });
                                  if (response.text !== undefined)
                                    setPreview({ text: response.text, name: ref.name, opener });
                                }}
                              />
                              <IconButton
                                icon="close"
                                label={t('spaceGeneration.removeReference', { name: ref.name })}
                                onClick={() => {
                                  const encodings = { ...draft.encodings };
                                  delete encodings[ref.id];
                                  edit({
                                    references: draft.references.filter((key) => key !== ref.id),
                                    encodings,
                                  });
                                }}
                              />
                              <div className="space-generation-field">
                                <label htmlFor={id + '-encoding-' + ref.id}>
                                  {t('spaceGeneration.encoding')}
                                </label>
                                <select
                                  id={id + '-encoding-' + ref.id}
                                  name="encoding"
                                  value={selected}
                                  aria-label={t('spaceGeneration.fileEncoding', { name: ref.name })}
                                  aria-invalid={!ref.readable}
                                  onChange={(event) => {
                                    const encodings = { ...draft.encodings };
                                    if (event.target.value)
                                      encodings[ref.id] = event.target.value as TextEncoding;
                                    else delete encodings[ref.id];
                                    edit({ encodings });
                                  }}
                                >
                                  <option value="">
                                    {ref.detected
                                      ? t('spaceGeneration.detectedEncoding', {
                                          encoding: t(`spaceGeneration.encoding.${ref.detected}`),
                                        })
                                      : t('spaceGeneration.chooseEncoding')}
                                  </option>
                                  {textEncodings.map((encoding) => (
                                    <option key={encoding} value={encoding}>
                                      {t(`spaceGeneration.encoding.${encoding}`)}
                                    </option>
                                  ))}
                                </select>
                                {!ref.readable && (
                                  <small>{t('spaceGeneration.encodingRequired')}</small>
                                )}
                              </div>
                            </div>
                          );
                        })}
                    </div>
                    <div className="space-generation-field">
                      <label htmlFor={id + '-format'}>{t('spaceGeneration.textFormat')}</label>
                      <select
                        id={id + '-format'}
                        name="format"
                        value={draft.textFormat ?? 'txt'}
                        onChange={(event) =>
                          edit({ textFormat: event.target.value as 'txt' | 'md' })
                        }
                      >
                        <option value="txt">{t('spaceGeneration.plainText')}</option>
                        <option value="md">{t('spaceGeneration.markdown')}</option>
                      </select>
                    </div>
                  </>
                ) : media === 'image' ? (
                  <>
                    <div
                      className="space-generation-references"
                      data-space-generation-references="true"
                      data-space-drop-target="references"
                      role="group"
                      aria-label={t('spaceGeneration.references')}
                    >
                      <div className="space-generation-label">
                        <span>{t('spaceGeneration.references')}</span>
                        <span className="space-generation-reference-count">
                          {draft.references.length}
                        </span>
                        <SettingsDescriptionIcon
                          title={t('spaceGeneration.references')}
                          description={t('spaceGeneration.referenceHint')}
                        />
                      </div>
                      <div className="space-generation-reference-images">
                        {model.references
                          .filter((reference) => draft.references.includes(reference.id))
                          .map((reference) => (
                            <div key={reference.id} title={reference.name}>
                              <img src={reference.source} alt={reference.name} />
                              <IconButton
                                icon="close"
                                label={t('spaceGeneration.removeReference', {
                                  name: reference.name,
                                })}
                                onClick={() =>
                                  edit({
                                    references: draft.references.filter(
                                      (id) => id !== reference.id,
                                    ),
                                  })
                                }
                              />
                            </div>
                          ))}
                        {!draft.references.length && <Icon name="image" size={28} />}
                      </div>
                    </div>
                    <div className="space-generation-options">
                      {image?.controls.includes('quality') && (
                        <div className="space-generation-field">
                          <label htmlFor={id + '-quality'}>{t('imageAi.quality')}</label>
                          <select
                            id={id + '-quality'}
                            name="quality"
                            value={
                              draft.options?.providerOptions?.quality ??
                              image.defaults.providerOptions.quality
                            }
                            onChange={(event) =>
                              option({
                                providerOptions: {
                                  ...draft.options?.providerOptions,
                                  quality: event.target.value,
                                },
                              })
                            }
                          >
                            {imageQualities.map((quality) => (
                              <option key={quality}>{quality}</option>
                            ))}
                          </select>
                        </div>
                      )}
                      {image?.controls.includes('size') && (
                        <div className="space-generation-field">
                          <label htmlFor={id + '-size'}>{t('imageAi.size')}</label>
                          <SettingsInput
                            id={id + '-size'}
                            name="size"
                            value={draft.options?.size ?? image.defaults.size}
                            commitOn="input"
                            onChange={(event) => option({ size: event.target.value })}
                          />
                        </div>
                      )}
                      {image?.controls.includes('count') && (
                        <div className="space-generation-field">
                          <label htmlFor={id + '-count'}>{t('imageAi.count')}</label>
                          <SettingsInput
                            id={id + '-count'}
                            name="count"
                            type="number"
                            min={1}
                            value={draft.options?.count ?? image.defaults.count}
                            onChange={(event) => option({ count: Number(event.target.value) })}
                          />
                        </div>
                      )}
                      {image?.controls.includes('format') && (
                        <div className="space-generation-field">
                          <label htmlFor={id + '-format'}>{t('imageAi.format')}</label>
                          <select
                            id={id + '-format'}
                            name="format"
                            value={format}
                            onChange={(event) =>
                              option({ format: event.target.value as ImageFormat })
                            }
                          >
                            {(image.capabilities?.formats ?? ['png', 'jpeg', 'webp']).map(
                              (format) => (
                                <option key={format}>{format}</option>
                              ),
                            )}
                          </select>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  sound?.supportsInstructions && (
                    <div className="space-generation-field">
                      <label htmlFor={id + '-instructions'}>
                        {t('space.generation.instructions')}
                      </label>
                      <SettingsTextarea
                        id={id + '-instructions'}
                        name="instructions"
                        rows={3}
                        commitOn="input"
                        value={draft.instructions ?? sound.instructions}
                        onChange={(event) => edit({ instructions: event.target.value })}
                      />
                    </div>
                  )
                )}
              </div>
            ),
          }}
          second={{
            label: t('spaceGeneration.jobs', { count: items.length }),
            children: (
              <div className="space-generation-jobs" ref={jobsList} tabIndex={-1}>
                {!items.length && (
                  <p className="space-generation-empty">{t('spaceGeneration.empty')}</p>
                )}
                {items.map((job) => (
                  <article
                    key={job.id}
                    className="space-generation-job"
                    data-state={job.state}
                    data-job-id={job.id}
                    tabIndex={-1}
                  >
                    <div className="space-generation-job-heading">
                      <Icon
                        name={media === 'text' ? 'file' : media === 'image' ? 'image' : 'volume'}
                        size={18}
                      />
                      <strong title={job.name}>{job.name}</strong>
                      <SettingsDescriptionButton
                        label={t(`spaceGeneration.status.${spaceGenerationPhase(job)}`)}
                        title={t('spaceGeneration.details')}
                        description={[
                          spaceGenerationPhase(job) === 'partial' && t('spaceGeneration.partialSaved'),
                          job.server,
                          job.folder,
                          job.text,
                          job.error,
                        ]
                          .filter(Boolean)
                          .join('\n\n')}
                        textMode="literal"
                      />
                    </div>
                    <div className="space-generation-job-actions">
                      <IconButton
                        icon="file-input"
                        label={t('spaceGeneration.restore')}
                        onClick={() => void run({ kind: 'restore', jobId: job.id })}
                      />
                      {job.active && (
                        <IconButton
                          icon="square"
                          label={t('spaceGeneration.cancel')}
                          onClick={() => void run({ kind: 'cancel', jobId: job.id })}
                        />
                      )}
                      {job.canRemove && (
                        <IconButton
                          className="space-generation-remove"
                          icon="trash"
                          label={t('spaceGeneration.remove')}
                          onClick={(event) => void prepareRemoval(job, event.currentTarget)}
                        />
                      )}
                      {!job.active && job.results.some((result) => !result.saved) && (
                        <ActionButton
                          onClick={() => void run({ kind: 'retry-save', jobId: job.id })}
                        >
                          {t('spaceGeneration.retrySave')}
                        </ActionButton>
                      )}
                      {!job.active && job.results.some((result) => !result.saved) && (
                        <ActionButton onClick={() => void run({ kind: 'export', jobId: job.id })}>
                          {t('generationJobs.export')}
                        </ActionButton>
                      )}
                      {!job.active && job.canResume && (
                        <ActionButton onClick={() => void run({ kind: 'resume', jobId: job.id })}>
                          {t('spaceGeneration.resume')}
                        </ActionButton>
                      )}
                    </div>
                    {job.results.map((result, index) => (
                      <div className="space-generation-result" key={result.id}>
                        <span title={result.name}>
                          {result.name ?? `${job.name} · ${index + 1}`}
                        </span>
                        <IconButton
                          icon={
                            model.playback?.id === result.id
                              ? 'square'
                              : media !== 'sound'
                                ? 'search'
                                : 'play'
                          }
                          label={t(
                            model.playback?.id === result.id
                              ? 'space.action.stop'
                              : 'spaceGeneration.preview',
                          )}
                          onClick={async (event) => {
                            const opener = event.currentTarget;
                            if (model.playback?.id === result.id) {
                              await run({ kind: 'stop' });
                              return;
                            }
                            const response = await run({
                              kind: 'preview',
                              jobId: job.id,
                              resultId: result.id,
                            });
                            if (response.text !== undefined)
                              setPreview({
                                text: response.text,
                                name: result.name ?? job.name,
                                opener,
                              });
                            else if (response.source)
                              setPreview({
                                source: response.source,
                                name: result.name ?? job.name,
                                opener,
                              });
                          }}
                        />
                        {media === 'text' && (
                          <>
                            <small className="space-generation-characters">
                              {t('spaceGeneration.characters', { count: result.characters ?? 0 })}
                            </small>
                            <IconButton
                              icon="copy"
                              label={t('spaceGeneration.copyText')}
                              onClick={() =>
                                void run({ kind: 'copy-text', jobId: job.id, resultId: result.id })
                              }
                            />
                            {result.saved && (
                              <IconButton
                                icon="external-link"
                                label={t('spaceGeneration.openFile')}
                                onClick={() =>
                                  void run({
                                    kind: 'open-file',
                                    jobId: job.id,
                                    resultId: result.id,
                                  })
                                }
                              />
                            )}
                          </>
                        )}
                        {result.saved && (
                          <IconButton
                            icon="folder"
                            label={t('spaceGeneration.reveal')}
                            onClick={() =>
                              void run({ kind: 'reveal', jobId: job.id, resultId: result.id })
                            }
                          />
                        )}
                      </div>
                    ))}
                  </article>
                ))}
              </div>
            ),
          }}
        />
      </form>
      {removal && (
        <JobCleanupDialog
          selection={{
            confirmation: removal.token,
            bulk: false,
            opener: removal.opener,
            entries: [{
              command: 'remove',
              row: {
                id: removal.job.id,
                title: removal.job.name,
                sourceTitle: t('space.title'),
                summary: [title, removal.job.folder].filter(Boolean),
                createdAt: removal.job.createdAt,
                pending: 0,
                resumable: false,
              },
            }],
          }}
          busy={removalBusy}
          close={() => void finishRemoval(false)}
          confirm={() => void finishRemoval(true)}
          fallback={() => jobsList.current}
        />
      )}
      {preview && (
        <MediaPreviewDialog
          title={preview.name}
          returnFocus={preview.opener}
          onClose={() => setPreview(undefined)}
        >
          {preview.text !== undefined ? (
            <pre tabIndex={0} className="space-generation-text-preview">
              {preview.text}
            </pre>
          ) : (
            <img className="space-generation-preview" src={preview.source} alt={preview.name} />
          )}
        </MediaPreviewDialog>
      )}
    </>
  );
}
