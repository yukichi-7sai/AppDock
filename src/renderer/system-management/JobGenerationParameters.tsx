import { Fragment, useLayoutEffect, useState } from 'react';
import {
  jobParameterLabels,
  type JobCenterRow,
  type JobGenerationDetails,
} from '../../shared/job-center';
import { useHostTranslation } from '../HostTranslation';

type JobDetail = {
  pageId: string;
  id: string;
  token: string;
  details?: JobGenerationDetails;
  failed?: boolean;
};

/** Publish the selected row and its parameters together; late reads belong to their original selection. */
export function useJobDetail(pageId: string, row: JobCenterRow | undefined) {
  const [ready, setReady] = useState<JobDetail>();
  const id = row?.id,
    token = row?.token;
  useLayoutEffect(() => {
    if (!id || !token) {
      setReady(undefined);
      return;
    }
    let current = true;
    const publish = (result: Pick<JobDetail, 'details' | 'failed'>) => {
      if (current) setReady({ pageId, id, token, ...result });
    };
    void window.dock.pages
      .act({ id: pageId, type: 'jobs', action: { type: 'parameters', job: id } })
      .then(
        (value) => publish({ details: value as JobGenerationDetails | undefined }),
        () => publish({ failed: true }),
      );
    return () => {
      current = false;
    };
  }, [pageId, id, token]);
  return ready?.pageId === pageId ? ready : undefined;
}

export function JobGenerationParameters({
  row,
  result,
}: {
  row: JobCenterRow;
  result?: JobDetail;
}) {
  const { t } = useHostTranslation();
  const details = result?.details;
  const fields = (Object.keys(jobParameterLabels) as (keyof typeof jobParameterLabels)[]).filter(
    (key) => details?.values[key] !== undefined && details.values[key] !== '',
  );
  const destinations = details?.destinations?.length
    ? details.destinations
    : row.folder
      ? [row.folder]
      : [];
  return (
    <section className="job-parameters">
      {destinations.length > 0 && (
        <dl>
          <dt>{t('jobs.destination')}</dt>
          <dd>
            {destinations.map((folder) => (
              <div key={folder}>{folder}</div>
            ))}
          </dd>
        </dl>
      )}
      <h3>{t('jobs.parameters')}</h3>
      {!result ? (
        <p role="status">{t('jobs.parametersLoading')}</p>
      ) : result.failed ? (
        <p role="status">{t('jobs.parametersFailed')}</p>
      ) : fields.length ? (
        <dl>
          {fields.map((key) => (
            <Fragment key={key}>
              <dt>{t(jobParameterLabels[key])}</dt>
              <dd>{details!.values[key]}</dd>
            </Fragment>
          ))}
        </dl>
      ) : (
        <p>{t('jobs.noParameters')}</p>
      )}
      {details?.prompt && (
        <details>
          <summary>
            {t(details.media === 'sound' ? 'space.generation.soundInput' : 'imageAi.prompt')}
          </summary>
          <p>{details.prompt}</p>
        </details>
      )}
      {details?.instructions && (
        <details>
          <summary>{t('jobs.speechInstructions')}</summary>
          <p>{details.instructions}</p>
        </details>
      )}
    </section>
  );
}
