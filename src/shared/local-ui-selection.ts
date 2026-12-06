/** Only text controls and explicitly marked regions allow native selection on local pages. */
export const localUiSelectionCss = `
:root,
:root :not([data-appdock-selectable-text], [data-appdock-selectable-text] *) {
  user-select: none !important;
}
:root [data-appdock-selectable-text] {
  user-select: text;
}
:root :is(input, textarea, :read-write) {
  user-select: text !important;
}
`;
