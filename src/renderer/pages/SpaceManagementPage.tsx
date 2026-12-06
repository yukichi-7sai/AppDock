import { useState } from 'react';
import type { SpaceWorkViewDefinition } from '../../shared/space';
import { useHostTranslation } from '../HostTranslation';
import { Icon } from '../Icon';
import { DialogNavigationRequest } from '../settings-ui/SettingsModal';
import { ActionButton } from '../ui/controls/ActionButton';
import {
  ManagementDisplay,
  ManagementListActionsTarget,
} from '../ui/management-list/ManagementDisplay';
import { ManagementPageHeader } from '../ui/management-list/ManagementPageHeader';
import { SpaceExtensionManagement } from './SpaceExtensionManagement';
import { SpaceFolders } from './SpaceFolders';
import { spaceManagementSectionLabels, type SectionProps } from './SpaceManagementList';
import { SpaceWorkViews } from './SpaceWorkViews';

type PageProps = Omit<SectionProps, 'headerActions'> & {
  definitions: SpaceWorkViewDefinition[];
  activeId: string;
  close(): void;
};
const sections = {
  'folder-sources': SpaceFolders,
  'work-views': SpaceWorkViews,
  extensions: SpaceExtensionManagement,
};

export function SpaceManagementPage(props: PageProps) {
  const { t } = useHostTranslation();
  const title = t('space.management.title');
  const target = props.manager.target.section;
  const section = t(spaceManagementSectionLabels[target]);
  const Section = sections[target];
  const [headerActions, setHeaderActions] = useState<HTMLDivElement | null>(null);
  const [outlet, setOutlet] = useState<HTMLDivElement | null>(null);
  return (
    <section className="space-management management-view" aria-label={title}>
      <ManagementPageHeader
        managementTitle={title}
        sectionTitle={section}
        icon="settings"
        actionsRef={setHeaderActions}
      >
        <ActionButton onClick={props.close}>
          <Icon name="arrow-left" size={16} />
          {t('space.management.return')}
        </ActionButton>
      </ManagementPageHeader>
      <ManagementDisplay switching={false} listActionsRef={setOutlet}>
        <ManagementListActionsTarget.Provider value={outlet}>
          <DialogNavigationRequest.Provider value={props.manager.navigationRequest}>
            <Section {...props} headerActions={headerActions} />
          </DialogNavigationRequest.Provider>
        </ManagementListActionsTarget.Provider>
      </ManagementDisplay>
    </section>
  );
}
