import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { pageLinkKey, type PageLinkTarget } from '../../shared/description-text';
import { builtinHostPages } from '../../shared/navigation';
import type { PageReference } from '../../shared/page-links';
import { useHostTranslation } from '../HostTranslation';
import { useOptionalSettingsControls } from './api';
import { PageNavigationLink } from './PageNavigationLink';

type ResolvedPageReference = PageReference & { open?(): Promise<void> };
const References = createContext<ReadonlyMap<string, ResolvedPageReference>>(new Map());
export function PageReferencesProvider({
  references = [],
  children,
}: {
  references?: ResolvedPageReference[];
  children: ReactNode;
}) {
  const index = useMemo(
    () => new Map(references.map((ref) => [pageLinkKey(ref), ref])),
    [references],
  );
  return <References.Provider value={index}>{children}</References.Provider>;
}
export const usePageReferences = () => useContext(References);
export function PageLink({
  kind,
  id,
  focusFallback,
}: PageLinkTarget & {
  focusFallback?: () => HTMLElement | null;
}) {
  const { t } = useHostTranslation();
  const page = usePageReferences().get(pageLinkKey({ kind, id }));
  const openPageLink = useOptionalSettingsControls()?.openPageLink;
  if (!page)
    return <span className="command-reference-missing">{t('pages.link.unknown', { id })}</span>;
  if (!page.available)
    return (
      <span className="command-reference-missing" title={page.disabledReason}>
        {t('pages.link.disabled', { title: page.title, reason: page.disabledReason ?? '' })}
      </span>
    );
  const open = page.open ?? (openPageLink && (() => openPageLink({ kind, id })));
  if (!open) return <span>{page.title}</span>;
  const label = t('pages.link.open', { title: page.title });
  const icon =
    kind === 'page' && (id === 'settings' || id === 'system-management')
      ? builtinHostPages.find((entry) => entry.id === id)?.ribbonIcon
      : undefined;
  return (
    <PageNavigationLink
      kind={kind}
      icon={icon}
      label={label}
      scopeKey={pageLinkKey({ kind, id })}
      focusFallback={focusFallback}
      data-testid={`page-link:${pageLinkKey({ kind, id })}`}
      onOpen={open}
    >
      {page.title}
    </PageNavigationLink>
  );
}
