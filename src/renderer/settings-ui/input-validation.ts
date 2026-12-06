import type { OperationIssue } from '../../shared/operation-issue';
import { flushSync } from 'react-dom';
import { inputValidationMessage, type InputValidation } from '../../shared/input-validation';
import { trackPopoverPosition } from '../ui/popover/position';
import './input-validation.css';

export type ValidatedInput =
  HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement;
export interface InputValidationOptions {
  validation?: InputValidation;
  validationKey?: string;
  onValidationReveal?(): void;
}
const inputs = new WeakMap<ValidatedInput, ReturnType<typeof attachInputValidation>>();
let active: { hide(): void } | undefined;

/** The control owns its issue; the scope only coordinates confirmation and focus. */
export function attachInputValidation(
  element: ValidatedInput,
  options: () => InputValidationOptions,
) {
  const doc = element.ownerDocument;
  const popup = doc.createElement('div');
  popup.className = 'input-validation-popover';
  popup.id = `input-validation-${crypto.randomUUID()}`;
  popup.popover = 'manual';
  popup.setAttribute('aria-live', 'polite');
  popup.setAttribute('aria-atomic', 'true');
  (element.closest('dialog') ?? doc.body).append(popup);
  let touched = false,
    message: string | undefined,
    external: { value: string; message: string } | undefined;
  let tracking: ReturnType<typeof trackPopoverPosition> | undefined;
  let frame = 0;
  let disposed = false;
  const previousInvalid = element.getAttribute('aria-invalid');
  const hide = () => {
    tracking?.dispose();
    tracking = undefined;
    if (popup.matches(':popover-open')) popup.hidePopover();
    if (active === controller) active = undefined;
  };
  const show = () => {
    if (
      disposed ||
      !message ||
      !element.checkVisibility() ||
      element.matches(':disabled, [readonly]') ||
      element.closest('[inert]')
    )
      return;
    if (active === controller && popup.matches(':popover-open')) return;
    active?.hide();
    active = controller;
    popup.showPopover();
    const position = trackPopoverPosition(element, popup, {
      gap: 4,
      constrainToSide: true,
      onUnavailable: hide,
    });
    if (position.active) tracking = position;
  };
  const reflect = (next: string | undefined) => {
    if (message === next) return;
    message = next;
    popup.textContent = next ?? '';
    const described = (element.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .filter((id) => id && id !== popup.id);
    if (next) {
      element.setAttribute('aria-invalid', 'true');
      element.setAttribute('data-input-invalid', '');
      described.push(popup.id);
    } else {
      hide();
      if (previousInvalid === null) element.removeAttribute('aria-invalid');
      else element.setAttribute('aria-invalid', previousInvalid);
      element.removeAttribute('data-input-invalid');
    }
    if (described.length) element.setAttribute('aria-describedby', described.join(' '));
    else element.removeAttribute('aria-describedby');
  };
  const validate = (display = true, includeExternal = true) => {
    if (!options().validation || element.matches(':disabled, [readonly]')) return true;
    touched = true;
    if (!includeExternal || external?.value !== element.value) external = undefined;
    reflect(inputValidationMessage(element.value, options().validation!) ?? external?.message);
    if (message && display) show();
    return !message;
  };
  const present = () => {
    flushSync(() => options().onValidationReveal?.());
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (disposed || !element.isConnected || !message) return;
      element.focus();
      element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      show();
    });
  };
  const outside = (event: Event) => {
    if (event.target !== element) hide();
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') hide();
  };
  const scroll = (event: Event) => {
    // Typing a long value scrolls inside the input without moving its anchor.
    if (event.target !== element) hide();
  };
  // Closing on scroll keeps the explanation from covering another control.
  doc.addEventListener('pointerdown', outside, true);
  doc.addEventListener('scroll', scroll, true);
  doc.addEventListener('keydown', escape, true);
  element.addEventListener('focus', show);
  element.addEventListener('pointerenter', show);
  const observer = new MutationObserver(() => {
    if (
      !element.isConnected ||
      !element.checkVisibility() ||
      element.matches(':disabled, [readonly]') ||
      element.closest('[inert]')
    )
      hide();
  });
  // Tab switches and modal lifetime do not necessarily resize the anchor.
  // Observe only this control's ancestors, not every mutation of the whole form.
  for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement)
    observer.observe(ancestor, {
      attributes: true,
      attributeFilter: ['hidden', 'disabled', 'readonly', 'inert', 'class', 'style', 'open'],
    });
  const controller = {
    hide,
    validate,
    present,
    get invalid() {
      return !!message;
    },
    get key() {
      return options().validationKey;
    },
    change() {
      if (touched) validate();
    },
    reset() {
      touched = false;
      external = undefined;
      reflect(undefined);
    },
    issue(issue: OperationIssue) {
      touched = true;
      external = { value: element.value, message: issue.message };
      reflect(issue.message);
      present();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      reflect(undefined);
      popup.remove();
      inputs.delete(element);
      doc.removeEventListener('pointerdown', outside, true);
      doc.removeEventListener('scroll', scroll, true);
      doc.removeEventListener('keydown', escape, true);
      element.removeEventListener('focus', show);
      element.removeEventListener('pointerenter', show);
    },
  };
  inputs.set(element, controller);
  return controller;
}

function scopeInputs(scope: HTMLElement | null, selector = 'input, textarea, select, button') {
  return [...(scope?.querySelectorAll<ValidatedInput>(selector) ?? [])]
    .filter((element) => !element.matches(':disabled, [readonly]'))
    .map((element) => inputs.get(element))
    .filter((controller) => controller !== undefined);
}

export function validateInputScope(scope: HTMLElement | null, selector?: string) {
  let first: ReturnType<typeof attachInputValidation> | undefined;
  for (const controller of scopeInputs(scope, selector))
    // A conflict may have been resolved externally. Recheck it at the save boundary.
    if (!controller.validate(false, false)) first ??= controller;
  first?.present();
  return !first;
}

/** Auxiliary actions such as discovery validate their own inputs, not the whole form. */
export function validateInputControl(element: ValidatedInput | null) {
  const controller = element ? inputs.get(element) : undefined;
  if (!controller || controller.validate(false, false)) return true;
  controller.present();
  return false;
}

export function presentInputIssue(scope: HTMLElement | null, issue: OperationIssue) {
  if (!issue.field) return false;
  // Call after releasing pending state so the target can accept focus.
  const controller = scopeInputs(scope).find((candidate) => candidate.key === issue.field);
  if (!controller) return false;
  controller.issue(issue);
  return true;
}
