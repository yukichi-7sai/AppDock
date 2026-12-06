import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActionButton } from '../ui/controls/ActionButton';
import { SettingsInput } from '../settings-ui/SettingsInput';
import { SettingsModal } from '../settings-ui/SettingsModal';
import { buttonGroupProps } from '../ui/item-navigation/ButtonGroupNavigation';
import { useHostTranslation } from '../HostTranslation';
import {
  spaceContains,
  spaceName,
  spaceRelativeKey,
  spaceRootId,
  type SpacePageModel,
  type SpaceSelection,
} from './space-presentation';

export type SpaceEditState = {
  token: string;
  kind: 'rename' | 'new-folder' | 'move' | 'permanent';
  selection: SpaceSelection;
  destination: string;
  opener: HTMLElement | null;
};

export function SpaceEditDialog({
  value,
  title,
  roots,
  writable,
  tree,
  close,
  submit,
}: {
  value: SpaceEditState;
  title: string;
  rootPath: string;
  roots: SpacePageModel['content']['roots'];
  writable(id: string): boolean;
  tree(key: string, choose: (key: string) => void): ReactNode;
  close(): void;
  submit(name: string, destination: string): Promise<string>;
}) {
  const { t } = useHostTranslation();
  const [name, setName] = useState(
    value.kind === 'rename' ? spaceName(value.selection[0].key) : t('space.newFolderName'),
  );
  const [destination, setDestination] = useState(value.destination),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const end = value.kind === 'rename' ? name.lastIndexOf('.') : -1;
    input.current?.setSelectionRange(0, end > 0 ? end : name.length);
  }, []);
  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      setError(await submit(name, destination));
    } finally {
      setBusy(false);
    }
  };
  const invalidDestination =
    !writable(destination) ||
    (value.kind === 'move' &&
      value.selection.some((entry) => spaceContains(entry.key, destination)));
  return (
    <SettingsModal
      labelledBy="space-edit-title"
      returnFocus={value.opener}
      onClose={close}
      busy={busy}
      closeDisabled={busy}
      error={error}
      className="space-edit"
      header={<h2 id="space-edit-title">{title}</h2>}
      footer={
        <footer {...buttonGroupProps()}>
          <ActionButton
            data-initial-focus={value.kind === 'permanent' ? true : undefined}
            disabled={busy}
            onClick={close}
          >
            {t('common.cancel')}
          </ActionButton>
          <ActionButton
            disabled={invalidDestination}
            pending={busy}
            appearance={value.kind === 'permanent' ? 'destructive' : 'filled'}
            onClick={() => void confirm()}
          >
            {t('common.ok')}
          </ActionButton>
        </footer>
      }
    >
      {value.selection.length > 0 && (
        <>
          <p>{t('space.selection', { count: value.selection.length })}</p>
          <ul>
            {value.selection.map((entry) => (
              <li key={entry.key}>
                {roots.find((root) => root.id === spaceRootId(entry.key))?.path}\
                {spaceRelativeKey(entry.key).replaceAll('/', '\\')}
              </li>
            ))}
          </ul>
          <p>{t('space.folderScope')}</p>
        </>
      )}
      {(value.kind === 'rename' || value.kind === 'new-folder') && (
        <label>
          {t('space.sort.name')}
          <SettingsInput
            ref={input}
            data-initial-focus
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                !event.nativeEvent.isComposing &&
                event.keyCode !== 229
              ) {
                event.preventDefault();
                void confirm();
              }
            }}
          />
        </label>
      )}
      {value.kind === 'move' && (
        <div className="space-destination">{tree(destination, setDestination)}</div>
      )}
      {value.kind === 'permanent' && <p>{t('space.permanentWarning')}</p>}
    </SettingsModal>
  );
}
