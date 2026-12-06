// Appended to the sandboxed local UI preloads; do not import runtime modules here.
if (
  process.isMainFrame &&
  (location.protocol === 'file:' || (location.protocol === 'appdock:' && location.host === 'host'))
) {
  document.addEventListener(
    'selectstart',
    (event) => {
      const target = event.composedPath().find((node) => node instanceof HTMLElement);
      if (
        target instanceof HTMLElement &&
        (target.closest('input, textarea, [data-appdock-selectable-text]') ||
          target.isContentEditable)
      )
        return;
      // Cancel only Chromium's selection, including document-wide Ctrl+A.
      // Key and pointer events still reach the page's own selection/navigation handlers.
      event.preventDefault();
    },
    true,
  );
}
