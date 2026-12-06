import { DetailToolbar } from '../ui/page/DetailToolbar';
import { SplitScrollContainer } from '../ui/split-scroll/SplitScrollContainer';
import type { LogLayout, RelatedLogColumn } from '../../shared/log-view';
import type { dataGridLayoutProps } from '../ui/data-grid/data-grid-layout';
import type { ScrollSection, SectionScrollProps } from '../ui/split-scroll/SectionScroll';
import { LogRelatedGrid } from './LogRelatedGrid';
import type { HostPageAction, LogPageModel } from '../../shared/host-pages';
import { Fragment, useState } from 'react';
import { auditEntityText, speechSourceFields } from '../../shared/audit-log';
import { useHostTranslation } from '../HostTranslation';
import { ActionButton } from '../ui/controls/ActionButton';
import { SettingsCopyButton } from '../settings-ui/SettingsCopyButton';
import { SettingsTextarea } from '../settings-ui/SettingsInput';
import { LogLevel } from './LogLevel';
import { SettingsStatusArea, SettingsStatusProvider } from '../settings-ui/SettingsStatus';

const recordTime = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  fractionalSecondDigits: 3,
});

export function LogDetail({
  model,
  act,
  layout,
  relatedOutlet,
  collapse,
  onLayoutChange,
  relatedGrid,
}: {
  model: LogPageModel;
  act(action: HostPageAction): Promise<unknown>;
  layout: LogLayout;
  relatedOutlet: HTMLElement | null;
  collapse?: SectionScrollProps['collapse'];
  onLayoutChange(change: Partial<LogLayout>): void;
  relatedGrid: ReturnType<typeof dataGridLayoutProps<RelatedLogColumn>>;
}) {
  const { t } = useHostTranslation();
  const [relatedViewport, setRelatedViewport] = useState<HTMLElement | null>(null);
  const c = model.content;
  const switchingFile = !!c.pendingFileId;
  const selection = c.detailPreview ?? c.detail;
  const record = c.detail;
  const entry = record?.entry;
  const detail = entry?.audit;
  const json = detail && JSON.stringify(detail, null, 2);
  const detailActionsDisabled = switchingFile || c.detailLoading;
  const copy = record && (
    <DetailToolbar aria-label={t('logs.detail')}>
      <SettingsCopyButton
        label={t('logs.copyDetails')}
        disabled={detailActionsDisabled}
        onCopy={async () => {
          await window.dock.pages.act({
            id: model.id,
            type: 'log-copy',
            view: c.view,
            fileId: record.fileId,
            offset: record.entry.offset,
            eventId: record.entry.audit?.eventId,
            includeDetails: true,
            fromDetail: true,
          });
        }}
        feedbackKey={`${record.fileId}:${record.entry.offset}`}
      />
    </DetailToolbar>
  );
  const body = entry && (
    <div className="log-audit-detail management-detail-scroll" aria-busy={c.detailLoading}>
      <SettingsStatusArea collapseWhenEmpty />
      <dl>
        <dt>{t('logs.time')}</dt>
        <dd>{recordTime.format(new Date(entry.time))}</dd>
        <dt>{t('logs.level')}</dt>
        <dd>
          <LogLevel level={entry.level} />
        </dd>
        <dt>{t('logs.category')}</dt>
        <dd>{t(entry.category === 'audit' ? 'logs.audit' : 'logs.normal')}</dd>
        <dt>{t('logs.source')}</dt>
        <dd>{entry.source}</dd>
      </dl>
      <section>
        <h3>{t('logs.message')}</h3>
        <SettingsTextarea
          readOnly
          spellCheck={false}
          aria-label={t('logs.message')}
          value={entry.message}
        />
      </section>
      {entry.category === 'audit' && !entry.audit && (
        <p className="muted">
          {t(entry.auditUnavailable ? 'logs.auditUnsupported' : 'logs.auditLegacy')}
        </p>
      )}
      {detail && (
        <>
          <dl>
            <dt>{t('logs.auditActor')}</dt>
            <dd>{auditEntityText(detail.actor)}</dd>
            <dt>{t('logs.auditInitiator')}</dt>
            <dd>{auditEntityText(detail.initiator)}</dd>
            {detail.actor.client && (
              <>
                <dt>{t('logs.auditSelfReported')}</dt>
                <dd>
                  {detail.actor.client.name} {detail.actor.client.version}
                </dd>
              </>
            )}
            <dt>{t('logs.auditOperation')}</dt>
            <dd>{detail.operation.label ?? detail.operation.name}</dd>
            <dt>{t('logs.auditTarget')}</dt>
            <dd>
              {[detail.destination, ...(detail.targets ?? [])]
                .filter(Boolean)
                .map(auditEntityText)
                .join('\n') || '—'}
            </dd>
            <dt>{t('logs.auditStatus')}</dt>
            <dd>
              {t(`logs.auditStatus.${detail.status}`)} {detail.stage}
            </dd>
            <dt>{t('logs.auditTrace')}</dt>
            <dd>{detail.traceId}</dd>
          </dl>
          {detail.reportedSpeechSource && (
            <section>
              <h3>{t('logs.reportedSpeechSource')}</h3>
              <dl>
                {speechSourceFields.map(
                  (key) =>
                    detail.reportedSpeechSource?.[key] && (
                      <Fragment key={key}>
                        <dt>{t(`logs.speechSource.${key}`)}</dt>
                        <dd>{detail.reportedSpeechSource[key]}</dd>
                      </Fragment>
                    ),
                )}
              </dl>
            </section>
          )}
          {detail.speechText !== undefined && (
            <section>
              <h3>{t('logs.speechText')}</h3>
              <SettingsTextarea
                readOnly
                spellCheck={false}
                aria-label={t('logs.speechText')}
                value={detail.speechText}
              />
            </section>
          )}
          {(
            ['request', 'resolved', 'response', 'changes', 'evidence', 'contentNotes'] as const
          ).map(
            (key) =>
              detail[key] !== undefined &&
              (key !== 'contentNotes' || detail.contentNotes.length > 0) && (
                <section key={key}>
                  <h3>{t(`logs.auditField.${key}`)}</h3>
                  <SettingsTextarea
                    readOnly
                    spellCheck={false}
                    aria-label={t(`logs.auditField.${key}`)}
                    value={JSON.stringify(detail[key], null, 2)}
                  />
                </section>
              ),
          )}
          <details>
            <summary>{t('logs.auditAllFields')}</summary>
            <SettingsTextarea
              readOnly
              spellCheck={false}
              aria-label={t('logs.auditAllFields')}
              value={json}
            />
          </details>
        </>
      )}
    </div>
  );
  const relatedLoading = c.related?.loading;
  const related = relatedLoading ? undefined : c.related;
  const finished = related && !related.cancelled && !related.error;
  const sections: ScrollSection[] = [
    { id: 'log-detail', label: t('logs.detail'), actions: copy, children: body },
  ];
  if (selection && (record ?? selection).entry.audit)
    sections.push({
      id: 'log-related',
      label: t('logs.auditRelated'),
      onViewportChange: setRelatedViewport,
      actions: (related?.cancelled || related?.error) && (
        <ActionButton
          disabled={!detail || detailActionsDisabled}
          onClick={() =>
            act({ id: model.id, type: 'log-related', next: related.cursor !== undefined })
          }
        >
          {t('logs.relatedRetry')}
        </ActionButton>
      ),
      children: (
        <div className="log-related-list" aria-busy={relatedLoading}>
          {related?.cancelled && <p role="status">{t('logs.relatedCancelled')}</p>}
          {related?.error && <p role="alert">{related.error}</p>}
          {!!related?.entries.length && relatedViewport && (
            <LogRelatedGrid
              entries={related.entries}
              selectedId={`${selection.fileId}:${selection.entry.offset}`}
              followSelection={!c.detailFromRelated}
              disabled={switchingFile || !c.active}
              scrollOwner={relatedViewport}
              grid={relatedGrid}
              timeFormat={recordTime}
              onSelect={({ fileId: sourceFile, entry: row }) =>
                act({
                  id: model.id,
                  type: 'log-detail',
                  fromRelated: true,
                  fileId: sourceFile,
                  offset: row.offset,
                  eventId: row.audit!.eventId,
                })
              }
            />
          )}
          {finished && !related.entries.length && <p>{t('logs.empty')}</p>}
          {related?.cursor !== undefined && !related.error && !related.cancelled && (
            <ActionButton
              disabled={!detail || detailActionsDisabled}
              onClick={() => act({ id: model.id, type: 'log-related', next: true })}
            >
              {t('logs.older')}
            </ActionButton>
          )}
        </div>
      ),
    });
  return (
    <SettingsStatusProvider>
      <SplitScrollContainer
        sections={sections}
        collapse={collapse}
        ratioBasis="body"
        boundaries={{ 'log-related': layout.relatedBoundary ?? { pinned: true, ratio: 0.6 } }}
        onBoundaryChange={(_, relatedBoundary) => onLayoutChange({ relatedBoundary })}
        column={{
          direction: 'left',
          starts: layout.relatedInColumn ? ['log-related'] : [],
          outlets: { 'log-related': relatedOutlet },
          splitLabel: t('management.splitLeft'),
          joinLabel: t('management.joinColumns'),
          toggle: () => onLayoutChange({ relatedInColumn: !layout.relatedInColumn }),
        }}
        labels={{
          split: t('management.split'),
          merge: t('management.merge'),
          resize: () => t('logs.relatedBoundary'),
        }}
      />
    </SettingsStatusProvider>
  );
}
