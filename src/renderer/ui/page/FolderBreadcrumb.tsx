import { Icon } from '../../Icon';
import './folder-breadcrumb.css';

export function FolderBreadcrumb({
  items,
  label,
  openLabel,
  disabled,
  className = '',
  itemAttributes,
  onNavigate,
  onOpen,
}: {
  items: { key: string; label: string }[];
  label: string;
  openLabel: string;
  disabled?: boolean;
  className?: string;
  itemAttributes?(key: string): Record<string, string | undefined>;
  onNavigate(key: string): void;
  onOpen?(): void;
}) {
  return (
    <nav className={`folder-breadcrumb ${className}`} aria-label={label}>
      {items.map((item, index) => {
        const current = index === items.length - 1;
        const opensFolder = current && !!onOpen;
        return (
          <span key={item.key}>
            {index > 0 && <Icon name="chevron" size={12} />}
            <button
              {...itemAttributes?.(item.key)}
              type="button"
              disabled={disabled}
              aria-current={current ? 'location' : undefined}
              title={opensFolder ? `${item.label}: ${openLabel}` : item.label}
              onClick={() => (opensFolder ? onOpen!() : onNavigate(item.key))}
            >
              <span className="folder-breadcrumb-label">{item.label}</span>
              {opensFolder && <Icon name="external-link" size={12} />}
            </button>
          </span>
        );
      })}
    </nav>
  );
}
