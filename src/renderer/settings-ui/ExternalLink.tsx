import type { ComponentPropsWithoutRef, MouseEventHandler } from 'react';
import { Icon } from '../../shared/ui-icons';
import './external-link.css';

/** Navigation stays with the caller: browser URLs and OS settings use their approved opener. */
export function ExternalLink({
  href,
  onOpen,
  disabled,
  pending,
  children,
  className = '',
  ...props
}: Omit<ComponentPropsWithoutRef<'a'>, 'onClick' | 'onAuxClick'> & {
  href: string;
  onOpen?: MouseEventHandler<HTMLAnchorElement>;
  disabled?: boolean;
  pending?: boolean;
}) {
  const activate: MouseEventHandler<HTMLAnchorElement> = (event) => {
    if (disabled || pending) {
      event.preventDefault();
      return;
    }
    if (onOpen) {
      event.preventDefault();
      onOpen(event);
    }
  };
  return (
    <a
      {...props}
      className={`external-link ${className}`}
      href={disabled || pending ? undefined : href}
      role="link"
      rel="noopener noreferrer"
      target="_blank"
      aria-disabled={disabled || pending || undefined}
      aria-busy={pending || undefined}
      onClick={activate}
      onAuxClick={(event) => {
        if (event.button === 1) activate(event);
      }}
    >
      <span>{children}</span>
      <Icon name="external-link" size={13} />
    </a>
  );
}
