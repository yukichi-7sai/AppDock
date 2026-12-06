import type { ComponentProps } from 'react';

export function LayoutVisibilityCheck(
  props: Pick<ComponentProps<'input'>, 'aria-label' | 'aria-disabled' | 'checked' | 'disabled' | 'onChange'>,
) {
  return (
    <label className="layout-visibility-check">
      <input type="checkbox" {...props} />
    </label>
  );
}
