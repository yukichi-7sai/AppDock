export function Toggle({
  checked,
  describedBy,
  label,
  onChange,
  disabled = false,
  pending = false,
}: {
  checked: boolean;
  describedBy?: string;
  label: string;
  onChange(v: boolean): void;
  disabled?: boolean;
  pending?: boolean;
}) {
  return (
    <button
      type="button"
      className="toggle"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      aria-describedby={describedBy}
      aria-disabled={pending || undefined}
      onClick={() => {
        if (!pending) onChange(!checked);
      }}
      disabled={disabled}
    >
      <span />
    </button>
  );
}
