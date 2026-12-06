import { useState } from 'react';
import { useHostTranslation } from '../HostTranslation';
import { SettingsDialog } from '../settings-ui/SettingsModal';
import { SettingsChoice, SettingsField } from '../settings-ui/SettingsSections';

interface RootChoice {
  id: string;
  name: string;
  description: string;
  available: boolean;
}

export function SpaceWorkViewFolderPicker({
  choices, initial, replacingSubfolder, choose, close,
}: {
  choices: RootChoice[];
  initial: string[];
  replacingSubfolder: boolean;
  choose(ids: string[]): void;
  close(): void;
}) {
  const { t } = useHostTranslation();
  const [selected, setSelected] = useState(() => new Set(initial));
  const [clearRequested, setClearRequested] = useState(false);
  const retainingSubfolder = replacingSubfolder && !clearRequested;
  const hasSelection = selected.size > 0;
  const toggle = (id: string, checked: boolean) => {
    setSelected((old) => {
      const next = new Set(old);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };
  return (
    <SettingsDialog
      title={t('space.workViews.displayFolder')}
      onClose={close}
      valid={hasSelection || !retainingSubfolder}
      onApply={async () => choose([...selected].sort())}
      secondaryAction={{
        label: t('space.workViews.clearFolder'),
        disabled: !hasSelection && !retainingSubfolder,
        onClick: () => {
          setSelected(new Set());
          setClearRequested(true);
        },
      }}
    >
      <SettingsField
        title={t('space.workViews.rootChoices')}
        description={t(retainingSubfolder && !hasSelection
          ? 'space.workViews.replaceSubfolderHelp'
          : 'space.workViews.rootChoicesHelp')}
      >
        {choices.map((root) => (
          <SettingsChoice key={root.id} label={root.name} description={root.description}
            checked={selected.has(root.id)} disabled={!root.available && !initial.includes(root.id)}
            onChange={(checked) => toggle(root.id, checked)} />
        ))}
      </SettingsField>
    </SettingsDialog>
  );
}
