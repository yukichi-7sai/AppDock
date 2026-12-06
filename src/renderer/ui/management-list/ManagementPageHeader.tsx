import type { ComponentProps } from 'react';
import { PageHeader } from '../page/PageHeader';

type Props = Pick<
  ComponentProps<typeof PageHeader>,
  'icon' | 'titleAside' | 'actionsRef' | 'actionsInert' | 'children'
> & {
  managementTitle: string;
  sectionTitle: string;
};

export function ManagementPageHeader({ managementTitle, sectionTitle, ...header }: Props) {
  return (
    <PageHeader
      {...header}
      className="center-page-header"
      title={`${managementTitle} › ${sectionTitle}`}
    />
  );
}
