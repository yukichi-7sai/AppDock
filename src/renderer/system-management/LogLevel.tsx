import { Icon } from '../../shared/ui-icons';

export function LogLevel({ level }: { level: string }) {
  return (
    <span className={`log-level ${level}`}>
      {level === 'warn' && <Icon name="warning" size={14} />}
      {level === 'error' && <Icon name="error" size={14} />}
      {level.toUpperCase()}
    </span>
  );
}
