const stacks = new WeakMap<Document, HTMLDialogElement[]>();

/** Keep one page backdrop, with a separate effect on each covered dialog surface. */
export function registerModalBackground(dialog: HTMLDialogElement) {
  const document = dialog.ownerDocument;
  let stack = stacks.get(document);
  if (!stack) stacks.set(document, (stack = []));
  const dialogs = stack;
  const update = () => {
    for (const [index, element] of dialogs.entries()) {
      element.toggleAttribute('data-dialog-nested', index > 0);
      element.toggleAttribute('data-dialog-covered', index < dialogs.length - 1);
    }
  };
  dialogs.push(dialog);
  update();
  return () => {
    const index = dialogs.indexOf(dialog);
    if (index < 0) return;
    dialogs.splice(index, 1);
    dialog.removeAttribute('data-dialog-nested');
    dialog.removeAttribute('data-dialog-covered');
    update();
    if (!dialogs.length) stacks.delete(document);
  };
}
