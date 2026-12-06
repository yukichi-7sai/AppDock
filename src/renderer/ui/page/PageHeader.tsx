import type { ReactNode, Ref } from 'react';
import { Icon, type IconName } from '../../Icon';
import { buttonGroupProps } from '../item-navigation/ButtonGroupNavigation';
import '../navigation-pane/navigation-pane.css';
import './page-ui.css';

/** Page actions stay outside the independently scrolling content and side panes. */
export function PageHeader({
  title,
  icon,
  titleAside,
  children,
  className = '',
  actionsClassName = '',
  actionsRef,
  actionsInert,
}: {
  title: string;
  icon: IconName;
  titleAside?: ReactNode;
  children?: ReactNode;
  className?: string;
  actionsClassName?: string;
  /** Place view actions in this outlet, before any fixed actions passed as children. */
  actionsRef?: Ref<HTMLDivElement>;
  actionsInert?: boolean;
}) {
  const heading = (
    <h1>
      <Icon name={icon} size={19} />
      {title}
    </h1>
  );
  return (
    <header className={`navigation-header page-header ${className}`}>
      {titleAside ? (
        <div className="page-header-title">
          {heading}
          {titleAside}
        </div>
      ) : (
        heading
      )}
      {(children || actionsRef) && (
        <div
          inert={actionsInert}
          className={`navigation-header-actions page-header-actions ${actionsClassName}`}
          {...buttonGroupProps()}
        >
          {actionsRef && <div ref={actionsRef} className="page-header-action-outlet" />}
          {children}
        </div>
      )}
    </header>
  );
}
