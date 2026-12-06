import { Component, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useHostTranslation } from '../HostTranslation';

class PageLoadBoundary extends Component<
  { children: ReactNode; failure: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.failure : this.props.children;
  }
}

type PageLoad<Page> = { page: Page } | { error: unknown };
type DeferredPageProps<Page> = { children(page: Page): ReactNode; onFailure?(): void };

/** Publish the selected page as soon as its module arrives. */
export function createDeferredPage<Page>(load: () => Promise<Page>) {
  let cached: PageLoad<Page> | undefined;
  let pending: Promise<PageLoad<Page>> | undefined;

  function PageContent({ children }: Pick<DeferredPageProps<Page>, 'children'>) {
    const [result, setResult] = useState(cached);
    useEffect(() => {
      if (result) return;
      let mounted = true;
      pending ??= load().then(
        (page) => (cached = { page }),
        (error) => (cached = { error }),
      );
      void pending.then((value) => {
        if (mounted) setResult(value);
      });
      return () => {
        mounted = false;
      };
    }, [result]);
    if (!result) return <LoadingPage />;
    if ('error' in result) throw result.error;
    return children(result.page);
  }

  return function DeferredPage({ children, onFailure }: DeferredPageProps<Page>) {
    return (
      <PageLoadBoundary failure={<PageLoadError onRendered={onFailure} />}>
        <Suspense fallback={<LoadingPage />}>
          <PageContent>{children}</PageContent>
        </Suspense>
      </PageLoadBoundary>
    );
  };
}

function LoadingPage() {
  const { t } = useHostTranslation();
  return (
    <div className="loading" aria-busy="true">
      {t('workspace.loading')}
    </div>
  );
}

function PageLoadError({ onRendered }: { onRendered?(): void }) {
  const { t } = useHostTranslation();
  // An initial module failure must still make the recovery surface visible.
  useEffect(() => onRendered?.(), [onRendered]);
  return (
    <div className="page-load-error" role="alert">
      <p>{t('workspace.pageLoadFailed')}</p>
      <button type="button" onClick={() => window.location.reload()}>
        {t('workspace.reloadPage')}
      </button>
    </div>
  );
}
