import {
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import { Icon, type IconName } from '../../shared/ui-icons';
import { useSettingsFeedback } from './SettingsStatus';
import './command-link.css';

/** Host navigation keeps its existing save/selection path while sharing page-link presentation. */
export function PageNavigationLink({
  kind,
  label,
  children,
  onOpen,
  icon = kind === 'setting' ? 'settings-gear' : 'file',
  disabled,
  pending,
  focusFallback,
  scopeKey = `${kind}:${label}`,
  className = '',
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'onKeyDown' | 'children'> & {
  kind: 'page' | 'setting';
  label: string;
  children?: ReactNode;
  onOpen(): void | Promise<unknown>;
  icon?: IconName | false;
  pending?: boolean;
  focusFallback?: () => HTMLElement | null;
  scopeKey?: string;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const opening = useRef(false);
  const generation = useRef(0);
  const button = useRef<HTMLButtonElement>(null);
  const fallback = useRef(focusFallback);
  fallback.current = focusFallback;
  useLayoutEffect(() => {
    generation.current++;
    opening.current = false;
    setBusy(false);
    setError('');
    return () => {
      generation.current++;
    };
  }, [scopeKey]);
  useLayoutEffect(() => {
    if (!busy && error) {
      const target = button.current?.checkVisibility() ? button.current : fallback.current?.();
      if (target?.isConnected) target.focus({ preventScroll: true });
    }
  }, [busy, error]);
  useSettingsFeedback({ error, target: label });
  return (
    <button
      {...props}
      ref={button}
      type="button"
      role="link"
      className={`command-link ${className}`}
      title={props.title ?? label}
      aria-label={label}
      aria-busy={busy || pending || undefined}
      disabled={disabled || pending || busy}
      onKeyDown={(event) => {
        const groupKey = [
          'ArrowLeft',
          'ArrowRight',
          'ArrowUp',
          'ArrowDown',
          'Home',
          'End',
        ].includes(event.key);
        if (!groupKey || !event.currentTarget.closest('[data-button-group]'))
          event.stopPropagation();
        if (
          (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) &&
          event.key === 'Enter'
        )
          event.preventDefault();
      }}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (disabled || pending || opening.current) return;
        opening.current = true;
        const request = generation.current;
        setBusy(true);
        setError('');
        void Promise.resolve()
          .then(() => {
            if (generation.current === request) return onOpen();
          })
          .catch((reason) => {
            if (generation.current === request)
              setError(reason instanceof Error ? reason.message : String(reason));
          })
          .finally(() => {
            if (generation.current === request) {
              opening.current = false;
              setBusy(false);
            }
          });
      }}
    >
      {icon && <Icon name={icon} size={14} />}
      <span>{children ?? label}</span>
    </button>
  );
}
