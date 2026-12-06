import {
  Fragment,
  useId,
  useState,
  useMemo,
  useCallback,
  type ReactNode,
  type HTMLAttributes,
} from 'react';
import { SettingsActionButton, type SettingsActionResult } from './SettingsActionButton';
import { SettingsCopyButton, type SettingsFieldCopy } from './SettingsCopyButton';
import { useHostTranslation } from '../HostTranslation';
import { sameSetting } from '../../shared/settings-defaults';
import { SettingsFieldInput, type FieldInputState } from './SettingsFieldInput';
import { SettingsInput } from './SettingsInput';
import { SettingsHintIcon, SettingsWarningIcon } from './SettingsHintIcon';
import { SettingsStorageBadge } from './SettingsStorageBadge';
import type { SettingsStorageBadgeScope } from '../../shared/settings-page';
import { useSettingsFeedback, SettingsFieldTarget } from './SettingsStatus';
import './settings-sections.css';
import { SettingsMcpScope, SettingsMcpLock } from './SettingsMcpAccess';
import { buttonGroupProps, onButtonGroupKeyDown } from '../ui/item-navigation/ButtonGroupNavigation';
export function SettingsInputActions({
  className = '',
  wrap = false,
  onKeyDown,
  ...props
}: HTMLAttributes<HTMLDivElement> & { wrap?: boolean }) {
  return (
    <div
      {...props}
      {...buttonGroupProps()}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        onButtonGroupKeyDown(event);
      }}
      className={`settings-input-actions ${className}`}
      data-wrap={wrap || undefined}
    />
  );
}

/** A shared, wrapping action row for section bodies and field controls. */
export function SettingsActions({
  inline = false,
  className = '',
  onKeyDown,
  ...props
}: HTMLAttributes<HTMLDivElement> & { inline?: boolean }) {
  return (
    <div
      {...props}
      {...buttonGroupProps()}
      className={`settings-actions ${className}`}
      data-inline={inline || undefined}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        onButtonGroupKeyDown(event);
      }}
    />
  );
}

/** A section content slot for structured widgets with their own internal layout. */
export function SettingsContent({ className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={`settings-content ${className}`} />;
}

/** Reusable content blocks inside SettingsPageLayout. */
export function SettingsSection({
  title,
  storageBadge,
  description,
  hint,
  error,
  children,
  collapsible = false,
  defaultOpen = false,
  headingActions,
  variant = 'card',
  ...props
}: {
  title?: string;
  storageBadge?: SettingsStorageBadgeScope;
  description?: ReactNode;
  hint?: string;
  error?: string;
  children: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  /** Adjacent controls for a non-collapsible section heading. */
  headingActions?: ReactNode;
  variant?: 'card' | 'group' | 'row';
} & Omit<HTMLAttributes<HTMLElement>, 'title'>) {
  const id = useId();
  useSettingsFeedback({ error, target: title });
  const heading = (
    <>
      <div className="settings-title-with-hint">
        <h2 id={id}>{title}</h2>
        {storageBadge && <SettingsStorageBadge scope={storageBadge} />}
        {title && <SettingsHintIcon title={title} hint={hint} />}
        {title && props['data-setting-item' as keyof typeof props] && (
          <SettingsMcpLock
            title={title}
            level="group"
            itemId={String(props['data-setting-item' as keyof typeof props])}
          />
        )}
      </div>
      {description && <p>{description}</p>}
    </>
  );
  return collapsible ? (
    <details
      {...props}
      data-appdock-selectable-text=""
      open={defaultOpen || undefined}
      className={`settings-section settings-section-details settings-section-${variant} ${props.className ?? ''}`}
    >
      <summary>
        <div className="settings-section-heading">{heading}</div>
        <span className="settings-section-toggle" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </summary>
      <div className="settings-section-content">
        <SettingsMcpScope
          itemId={props['data-setting-item' as keyof typeof props] as string | undefined}
        >
          {children}
        </SettingsMcpScope>
      </div>
    </details>
  ) : (
    <section
      {...props}
      data-appdock-selectable-text=""
      className={`settings-section settings-section-${variant} ${props.className ?? ''}`}
      aria-labelledby={title ? id : props['aria-labelledby']}
    >
      {title && (
        <header className={headingActions ? 'settings-section-action-heading' : undefined}>
          {headingActions ? (
            <>
              <div className="settings-section-heading">{heading}</div>
              <div className="settings-section-heading-actions" {...buttonGroupProps()}>
                {headingActions}
              </div>
            </>
          ) : (
            heading
          )}
        </header>
      )}
      <div className="settings-section-content">
        <SettingsMcpScope
          itemId={props['data-setting-item' as keyof typeof props] as string | undefined}
        >
          {children}
        </SettingsMcpScope>
      </div>
    </section>
  );
}

export type SettingsFieldReset = {
  value: unknown;
  defaultValue: unknown;
  defaultLabel?: string;
  disabled?: boolean;
  /** Use the field owner's existing save path, or its local dialog setter. */
  onReset(): SettingsActionResult;
};

export type SettingsFieldRefresh = {
  disabled?: boolean;
  /** Re-read live state without restoring settings defaults. */
  onRefresh(): SettingsActionResult;
};

export function SettingsField({
  title,
  titleContent,
  storageBadge,
  group,
  description,
  hint,
  warning,
  error,
  children,
  actions,
  belowActions,
  settingKey,
  resettable,
  copyable,
  refreshable,
  ...props
}: {
  title: string;
  titleContent?: ReactNode;
  storageBadge?: SettingsStorageBadgeScope;
  group?: string;
  description?: ReactNode;
  hint?: string;
  warning?: string;
  error?: string;
  children?: ReactNode;
  actions?: ReactNode;
  belowActions?: ReactNode;
  settingKey?: string;
  disabled?: boolean;
  resettable?: SettingsFieldReset | false;
  copyable?: SettingsFieldCopy | false;
  refreshable?: SettingsFieldRefresh | false;
} & Omit<HTMLAttributes<HTMLFieldSetElement>, 'title'>) {
  const { t } = useHostTranslation();
  const [inputs, setInputs] = useState<Record<string, FieldInputState>>({});
  const [resetVersion, setResetVersion] = useState(0);
  const [inputVersion, setInputVersion] = useState(0);
  const report = useCallback((id: string, state?: FieldInputState) => {
    setInputs((current) => {
      if (current[id]?.dirty === state?.dirty && current[id]?.disabled === state?.disabled)
        return current;
      const next = { ...current };
      if (state) next[id] = state;
      else delete next[id];
      return next;
    });
  }, []);
  const inputScope = useMemo(() => ({ resetVersion, report }), [resetVersion, report]);
  const states = Object.values(inputs);
  const atDefault =
    !!resettable &&
    sameSetting(resettable.value, resettable.defaultValue) &&
    !states.some((input) => input.dirty);
  const resetDisabled =
    !!props.disabled ||
    !!(resettable && resettable.disabled) ||
    (states.length > 0 && states.every((input) => input.disabled)) ||
    atDefault;
  const defaultLabel =
    resettable &&
    (resettable.defaultLabel ??
      (resettable.defaultValue === ''
        ? t('settings.field.empty')
        : resettable.defaultValue == null
          ? t('settings.field.unset')
          : Array.isArray(resettable.defaultValue)
            ? resettable.defaultValue.join(', ')
            : String(resettable.defaultValue)));
  const errorId = useSettingsFeedback({
    error,
    target: title,
  });
  const hasControls = [children, actions, belowActions, copyable, resettable, refreshable].some(
    (node) => node != null && node !== false,
  );
  const hasFieldActions = !!(resettable || copyable || refreshable);
  const InputContainer = hasFieldActions ? 'div' : Fragment;
  return (
    <fieldset
      {...props}
      className={`settings-field ${props.className ?? ''}`}
      aria-describedby={error ? errorId : undefined}
      data-invalid={!!error}
      data-readonly={!hasControls}
      data-resettable={!!resettable || undefined}
      onInput={(event) => {
        // Let the input receive its text before feedback changes trigger another render.
        if (resettable) setInputVersion((version) => version + 1);
        props.onInput?.(event);
      }}
    >
      <legend className="sr-only">{group ? `${group}：${title}` : title}</legend>
      <div className="settings-field-label">
        <div className="settings-title-with-hint">
          {group && <small className="settings-field-group">{group}</small>}
          {titleContent ?? <strong>{title}</strong>}
          {storageBadge && <SettingsStorageBadge scope={storageBadge} />}
          <SettingsHintIcon title={title} hint={hint} />
          {warning && <SettingsWarningIcon title={title} warning={warning} />}
          <SettingsMcpLock
            title={title}
            itemId={props['data-setting-item' as keyof typeof props] as string | undefined}
            settingKey={settingKey}
          />
        </div>
        {description && <p>{description}</p>}
      </div>
      {hasControls && (
        <SettingsFieldTarget.Provider value={title}>
          <SettingsFieldInput.Provider value={resettable ? inputScope : null}>
            <div
              className="settings-field-control"
              data-action-layout={hasFieldActions || undefined}
            >
              <InputContainer {...(hasFieldActions ? { className: 'settings-field-inputs' } : {})}>
                <SettingsMcpScope
                  itemId={props['data-setting-item' as keyof typeof props] as string | undefined}
                  fieldKey={settingKey}
                >
                  {actions ? (
                    <SettingsInputActions wrap>
                      <div>{children}</div>
                      {actions}
                    </SettingsInputActions>
                  ) : (
                    children
                  )}
                  {belowActions && <SettingsActions>{belowActions}</SettingsActions>}
                </SettingsMcpScope>
              </InputContainer>
              {hasFieldActions && (
                <div className="settings-field-actions">
                  {copyable && (
                    <SettingsCopyButton
                      {...copyable}
                      disabled={props.disabled || copyable.disabled}
                      label={copyable.label ?? t('settings.field.copyValue', { title })}
                    />
                  )}
                  {resettable && (
                    <SettingsActionButton
                      icon="eraser"
                      label={t('settings.field.reset', { title })}
                      scopeKey={String(
                        props['data-setting-item' as keyof typeof props] ?? settingKey ?? title,
                      )}
                      feedbackKey={JSON.stringify([resettable.value, inputVersion])}
                      successKey={JSON.stringify([resettable.defaultValue, inputVersion])}
                      action={() => resettable.onReset()}
                      onSuccess={() => setResetVersion((version) => version + 1)}
                      successMessage={t('settings.field.resetCompleted', { title })}
                      hint={t(
                        atDefault ? 'settings.field.defaultHint' : 'settings.field.resetHint',
                        {
                          value: defaultLabel || '',
                        },
                      )}
                      disabled={resetDisabled}
                      data-settings-reset="true"
                      onPointerDown={(event) => {
                        if (event.button === 0) event.preventDefault();
                      }}
                    />
                  )}
                  {refreshable && (
                    <SettingsActionButton
                      icon="refresh"
                      label={t('settings.field.refresh', { title })}
                      scopeKey={`${String(props['data-setting-item' as keyof typeof props] ?? settingKey ?? title)}:refresh`}
                      action={() => refreshable.onRefresh()}
                      successMessage={t('settings.field.refreshed', { title })}
                      hint={t('settings.field.refreshHint')}
                      disabled={props.disabled || refreshable.disabled}
                      data-settings-refresh="true"
                    />
                  )}
                </div>
              )}
            </div>
          </SettingsFieldInput.Provider>
        </SettingsFieldTarget.Provider>
      )}
    </fieldset>
  );
}

export function SettingsChoice({
  label,
  description,
  checked,
  disabled,
  initialFocus,
  onChange,
  ariaLabel,
  settingKey,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  initialFocus?: boolean;
  onChange(checked: boolean): void;
  ariaLabel?: string;
  settingKey?: string;
}) {
  return (
    <label
      className="settings-choice"
      data-selected={checked}
      aria-disabled={disabled || undefined}
    >
      <SettingsInput
        type="checkbox"
        checked={checked}
        disabled={disabled}
        data-initial-focus={initialFocus || undefined}
        aria-label={ariaLabel ?? label}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {settingKey ? (
          <span className="settings-title-with-hint">
            <strong>{label}</strong>
            <SettingsMcpLock title={label} settingKey={settingKey} />
          </span>
        ) : (
          <strong>{label}</strong>
        )}
        {description && <small>{description}</small>}
      </span>
    </label>
  );
}
