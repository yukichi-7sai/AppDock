import { useId, type ReactNode } from 'react';
import { useHostTranslation } from '../../HostTranslation';
import { IconButton } from '../controls/IconButton';
import { SettingsModal } from '../../settings-ui/SettingsModal';
import { type MediaPreviewNavigation } from './navigation';
import './preview.css';

export function MediaPreviewDialog({
  title,
  children,
  onClose,
  returnFocus,
  error,
  className = '',
  navigation,
  resolveReturnFocus,
}: {
  title: string;
  children: ReactNode;
  onClose(): void;
  returnFocus?: HTMLElement | null;
  error?: string;
  className?: string;
  navigation?: MediaPreviewNavigation;
  resolveReturnFocus?: () => HTMLElement | null;
}) {
  const titleId = useId();
  const { t } = useHostTranslation();
  const closeLabel = t('settings.registeredImagePicker.close');
  return (
    <SettingsModal
      labelledBy={titleId}
      className={`media-preview-dialog ${className}`}
      returnFocus={returnFocus}
      resolveReturnFocus={resolveReturnFocus}
      closeOnBackdrop
      onClose={onClose}
      error={error}
      collapseStatusWhenEmpty
      onKeyDown={(event) => {
        if (
          !navigation ||
          event.nativeEvent.isComposing ||
          event.nativeEvent.keyCode === 229 ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          !['ArrowLeft', 'ArrowRight'].includes(event.key)
        )
          return;
        if (
          event.target instanceof Element &&
          event.target.closest('input, textarea, select, [contenteditable="true"]')
        )
          return;
        event.preventDefault();
        navigation.navigate(event.key === 'ArrowLeft' ? -1 : 1);
      }}
      header={
        <header className="media-preview-heading">
          <h2 id={titleId}>{title}</h2>
          {navigation && navigation.total > 1 && (
            <span className="media-preview-position" role="status">
              {navigation.index + 1} / {navigation.total}
            </span>
          )}
          <IconButton icon="close" label={closeLabel} data-initial-focus onClick={onClose} />
        </header>
      }
    >
      <div
        className="media-preview-content"
        onDoubleClick={(event) => {
          if (event.button === 0 && event.target instanceof HTMLImageElement) {
            event.stopPropagation();
            onClose();
          }
        }}
      >
        {children}
      </div>
    </SettingsModal>
  );
}
