import { useLayoutEffect, useRef, useState } from 'react';
import { htmlExternalResourcesSetting } from '../../../shared/core-plugins/space-extensions';
import { isSpaceHtmlName, spaceHtmlPreviewUrl } from '../../../shared/space-extensions';
import { SpacePreviewPreparing } from '../SpacePreviewStatus';
import type { SpaceEntry } from '../space-presentation';
import { reference, type ModuleContext, type SpaceModuleUI } from './types';

function HtmlPane({
  ctx,
  entry,
  panelId,
}: {
  ctx: ModuleContext;
  entry: SpaceEntry;
  panelId: string;
}) {
  const [token] = useState(() => crypto.randomUUID());
  const [source, setSource] = useState<string>();
  const [loadedDocument, setLoadedDocument] = useState<{
    address: string;
    externalResources: boolean;
  }>();
  const [navigating, setNavigating] = useState(false);
  const [failed, setFailed] = useState(false);
  const context = useRef(ctx);
  const displayed = useRef<Document>(null);
  const listeners = useRef<AbortController>(null);
  const navigation = useRef(0);
  context.current = ctx;
  const externalResources =
    ctx.module.settingValues?.[htmlExternalResourcesSetting.id] ??
    htmlExternalResourcesSetting.defaultValue;

  useLayoutEffect(() => {
    let mounted = true;
    void context.current.call({ operation: 'read', token, entry: reference(entry) }, true).then(
      (result) => {
        if (!mounted) return;
        if (result.source && spaceHtmlPreviewUrl(result.source)) setSource(result.source);
        else setFailed(true);
      },
      () => {
        if (mounted) setFailed(true);
      },
    );
    return () => {
      mounted = false;
      navigation.current++;
      listeners.current?.abort();
      void context.current.call({ operation: 'close', token, input: displayed.current?.URL }, true);
    };
  }, [token]);

  const bindLinks = (frame: HTMLIFrameElement) => {
    const document = frame.contentDocument;
    const current = spaceHtmlPreviewUrl(document?.URL ?? '');
    if (!document?.defaultView || !current) {
      setFailed(true);
      return;
    }
    const address = current.href.split('#')[0];
    if (address !== source?.split('#')[0]) return;
    listeners.current?.abort();
    displayed.current = document;
    setFailed(false);
    setLoadedDocument({ address, externalResources });
    const controller = new AbortController();
    listeners.current = controller;
    // The preview is a separate document. Copy only its host frame's scrollbar appearance.
    const scrollbars = new document.defaultView.CSSStyleSheet();
    const syncScrollbars = () => {
      const { scrollbarWidth, scrollbarColor } = getComputedStyle(frame);
      scrollbars.replaceSync(`
        :root, :root * {
          scrollbar-width: ${scrollbarWidth} !important;
          scrollbar-color: ${scrollbarColor} !important;
        }
      `);
    };
    syncScrollbars();
    document.adoptedStyleSheets.push(scrollbars);
    const stopAppearance = window.appdockAppearance.onChanged(syncScrollbars);
    controller.signal.addEventListener('abort', () => stopAppearance(), { once: true });
    const activate = (event: MouseEvent) => {
      if (!event.isTrusted || (event.type === 'auxclick' ? event.button !== 1 : event.button !== 0))
        return;
      const element = event.target as Element | null;
      const raw = element?.closest?.('a[href], area[href]')?.getAttribute('href');
      if (raw === null || raw === undefined) return;
      event.preventDefault();
      const url = URL.parse(raw, current);
      if (!url) return;
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        void context.current.call({ operation: 'open-external', token, input: url.href });
        return;
      }
      if (!spaceHtmlPreviewUrl(url.href)) return;
      const request = ++navigation.current;
      setFailed(false);
      if (
        current.pathname === url.pathname &&
        current.search === url.search &&
        url.href.includes('#')
      ) {
        setNavigating(false);
        frame.contentWindow?.location.assign(url.href);
        return;
      }
      setNavigating(true);
      void context.current.call({ operation: 'navigate', token, input: url.href }, true).then(
        (result) => {
          if (request !== navigation.current) return;
          setNavigating(false);
          if (result.source && spaceHtmlPreviewUrl(result.source)) setSource(result.source);
          else setFailed(true);
        },
        () => {
          if (request !== navigation.current) return;
          setNavigating(false);
          setFailed(true);
        },
      );
    };
    document.addEventListener('click', activate, { signal: controller.signal, capture: true });
    document.addEventListener('auxclick', activate, { signal: controller.signal, capture: true });
  };

  const preparing =
    navigating ||
    !source ||
    loadedDocument?.address !== source.split('#')[0] ||
    loadedDocument.externalResources !== externalResources;
  return (
    <>
      {failed && <span role="status">{ctx.t('space.error.preview')}</span>}
      {!failed && preparing && <SpacePreviewPreparing />}
      {source && (
        <iframe
          key={String(externalResources)}
          className="space-html-preview"
          id={panelId}
          sandbox="allow-same-origin"
          title={ctx.t('spaceExtensions.html')}
          src={source}
          onLoad={(event) => bindLinks(event.currentTarget)}
        />
      )}
    </>
  );
}

export const htmlUI: SpaceModuleUI = {
  id: 'html-preview',
  accepts: (entry) => !entry.directory && isSpaceHtmlName(entry.name),
  menu(ctx, entries, _pointed, opener, selectionSize) {
    const [entry] = entries;
    if (selectionSize !== 1 || !isSpaceHtmlName(entry.name)) return [];
    return [{
      label: ctx.t('space.action.openInBrowser'),
      icon: 'external-link',
      disabled: ctx.model.content.busy,
      run: () => void ctx.call({ operation: 'open-in-browser', entry: reference(entry) }, false, opener),
    }];
  },
  resizeBottom: true,
  bottom: ({ ctx, entry, panelId }) =>
    entry && (
      <HtmlPane
        key={JSON.stringify([entry.rootId, entry.key, entry.generation])}
        ctx={ctx}
        entry={entry}
        panelId={panelId}
      />
    ),
};
