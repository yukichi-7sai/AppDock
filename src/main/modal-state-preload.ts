import { ipcRenderer } from 'electron';
// Track native host dialogs so main-process chrome actions also respect modal state.
window.addEventListener('DOMContentLoaded', () => {
  let state = 'none';
  const update = () => {
    const focused = document.activeElement?.closest('dialog:modal');
    // Disabling all controls during submission can move focus to the document body.
    const modal = focused ?? Array.from(document.querySelectorAll('dialog:modal')).at(-1);
    const canConfirm =
      document.hasFocus() && !!modal?.querySelector('button[aria-keyshortcuts="Control+Enter"]');
    const next = canConfirm ? 'confirm' : modal ? 'open' : 'none';
    if (next === state) return;
    state = next;
    void ipcRenderer.invoke('dock:hostModal', state).catch(() => {});
  };
  document.addEventListener('focusin', update);
  window.addEventListener('focus', update);
  window.addEventListener('blur', update);
  new MutationObserver(update).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['open'],
  });
  update();
});
