import { useEffect, useState } from 'react';
import type {
  AppletCatalogEntry,
  CatalogEdition,
} from '../../shared/applet-catalog';
import type { ExtensionSnapshot } from '../../shared/contracts';
import { useHostTranslation } from '../HostTranslation';
import { VersionDisplay } from '../settings-ui/VersionCheck';
import type { AppletActionInvoker } from '../settings-ui/AppletPackageDialogs';

const dateFormat = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'short' });

export function CatalogEditionDisplay({
  value,
}: {
  value: CatalogEdition | 'unpublished' | 'error';
}) {
  const { t } = useHostTranslation();
  if (typeof value === 'string')
    return (
      <span className="muted">
        {t(
          value === 'error'
            ? 'settings.appletCatalog.failed'
            : 'settings.appletCatalog.unpublished',
        )}
      </span>
    );
  return (
    <>
      <VersionDisplay version={value.version} />
      <time className="muted" dateTime={value.date}>
        {dateFormat.format(new Date(value.date))}
      </time>
    </>
  );
}

export function useAppletCatalog(
  applets: ExtensionSnapshot[],
  query: string,
  revision: number,
  invoke: AppletActionInvoker,
) {
  const [entries, setEntries] = useState<AppletCatalogEntry[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [rateLimit, setRateLimit] = useState<string>();
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const installedIds = JSON.stringify(applets.map((applet) => applet.id).sort());
  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    void invoke('readAppletCatalog')
      .then((raw) => {
        if (!active) return;
        const cached = raw as { entries: AppletCatalogEntry[]; needsRefresh: boolean; rateLimit?: string };
        setRateLimit(cached.rateLimit);
        setEntries(cached.entries);
        setNeedsRefresh(cached.needsRefresh);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt, invoke, installedIds, revision]);
  const installed = new Set(applets.map((applet) => applet.id));
  const hasUnresolved = entries.some(
    ({ release, development }) => typeof release !== 'object' && typeof development !== 'object',
  );
  const candidates = entries.filter(
    ({ release, development }) =>
      (typeof release === 'object' || typeof development === 'object') &&
      !(typeof release === 'object' && installed.has(release.id)) &&
      !(typeof development === 'object' && installed.has(development.id)),
  );
  const search = query.toLocaleLowerCase();
  const visible = candidates.filter(({ repository, release, development }) => {
    const info = typeof release === 'object' ? release : development;
    return [
      repository,
      ...(typeof info === 'object'
        ? [info.displayName, info.id, info.description, info.tagline]
        : []),
    ].some((text) => text?.toLocaleLowerCase().includes(search));
  });
  return {
    loading,
    failed,
    needsRefresh,
    rateLimit,
    hasUnresolved,
    candidates,
    visible,
    setAttempt,
  };
}
