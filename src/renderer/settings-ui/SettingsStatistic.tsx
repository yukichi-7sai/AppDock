import { useId, type ReactNode } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { PageNavigationLink } from './PageNavigationLink';
import './settings-statistic.css';

/** Shared count cards for host and Applet information panels. */
export function SettingsStatistic({
  label,
  count,
  detail,
  testId,
  title,
  onClick,
  kind = 'page',
}: {
  label: string;
  count?: number;
  detail: ReactNode;
  testId: string;
  title?: string;
  onClick?: () => void | Promise<unknown>;
  kind?: 'page' | 'setting';
}) {
  const id = useId();
  const { language } = useHostTranslation();
  const content = (
    <>
      <span className="settings-statistic-label">{label}</span>
      <span id={id} className="settings-statistic-count" data-testid={testId}>
        {count === undefined ? '—' : new Intl.NumberFormat(language).format(count)}
      </span>
      <small>{detail}</small>
    </>
  );
  return (
    <div className="settings-statistic">
      {onClick ? (
        <PageNavigationLink
          kind={kind}
          label={title ?? label}
          onOpen={onClick}
          icon={false}
          className="settings-statistic-link"
          aria-describedby={id}
        >
          {content}
        </PageNavigationLink>
      ) : (
        content
      )}
    </div>
  );
}
