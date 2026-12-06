import { DetailAction } from '../ui/page/DetailToolbar';
import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { IconButton } from '../ui/controls/IconButton';
import { useHostTranslation } from '../HostTranslation';
import { useSettingsFeedback } from './SettingsStatus';
import './settings-action-icon.css';

export type SettingsActionResult = void | boolean | Promise<unknown>;
const successDurationMs = 3000;
type State = { phase: 'idle' | 'pending' | 'success'; error?: string; key?: string };

/** Shared completion feedback; the callback must settle only after the operation succeeds. */
export function SettingsActionButton({
  action,
  onSuccess,
  successMessage,
  failureMessage,
  feedbackKey,
  successKey = feedbackKey,
  scopeKey,
  disabled,
  icon,
  toolbar,
  hint,
  label,
  ...props
}: Omit<ComponentProps<typeof IconButton>, 'onClick'> & {
  toolbar?: boolean;
  action(): SettingsActionResult;
  onSuccess?(): void;
  successMessage: string;
  failureMessage?: string;
  feedbackKey?: string;
  successKey?: string;
  scopeKey?: string;
}) {
  const { t } = useHostTranslation();
  const [state, setState] = useState<State>({ phase: 'idle' });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const operation = useRef<{ before?: string; after?: string } | undefined>(undefined);
  const current = useRef({ feedbackKey });
  current.current = { feedbackKey };
  const clear = () => {
    clearTimeout(timer.current);
    operation.current = undefined;
  };
  useLayoutEffect(() => {
    clear();
    setState({ phase: 'idle' });
    return clear;
  }, [scopeKey, label]);
  useLayoutEffect(() => {
    const pending = operation.current;
    if (pending && feedbackKey !== pending.before && feedbackKey !== pending.after) {
      clear();
      setState({ phase: 'idle' });
    } else if (!pending) {
      setState((previous) => {
        if (previous.key === feedbackKey) return previous;
        clearTimeout(timer.current);
        return { phase: 'idle', key: feedbackKey };
      });
    }
  }, [feedbackKey]);
  const success = state.phase === 'success' && state.key === feedbackKey;
  const errorId = useSettingsFeedback({
    target: label,
    error: state.error,
    message: success ? successMessage : undefined,
    busy: state.phase === 'pending',
  });
  const run = async () => {
    if (disabled || operation.current) return;
    clearTimeout(timer.current);
    const request = { before: feedbackKey, after: successKey };
    operation.current = request;
    setState({ phase: 'pending' });
    try {
      const result = await action();
      if (operation.current !== request) return;
      if (result === false) {
        setState({ phase: 'idle', key: current.current.feedbackKey });
        return;
      }
      onSuccess?.();
      setState({ phase: 'success', key: request.after });
      timer.current = setTimeout(() => {
        setState({ phase: 'idle', key: current.current.feedbackKey });
      }, successDurationMs);
    } catch (error) {
      if (operation.current === request)
        setState({
          phase: 'idle',
          key: current.current.feedbackKey,
          error: failureMessage ?? String(error),
        });
    } finally {
      if (operation.current === request) operation.current = undefined;
    }
  };
  const control = {
    icon: success ? ('check' as const) : state.phase === 'pending' ? ('refresh' as const) : icon,
    label,
    disabled: disabled || state.phase === 'pending',
    'aria-busy': state.phase === 'pending' || undefined,
    'aria-describedby': state.error ? errorId : props['aria-describedby'],
    'data-action-state': success ? 'success' : state.phase,
    onClick: () => void run(),
  };
  const title = success
    ? successMessage
    : state.phase === 'pending'
      ? t('common.processing')
      : hint;
  if (toolbar) return <DetailAction {...props} {...control} title={title ?? label} />;
  return <IconButton {...props} {...control} hint={title} />;
}
