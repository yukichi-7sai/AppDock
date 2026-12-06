import { VirtualRows, type VirtualRowsProps } from './VirtualRows';

/** Retains native table rows and the page's existing scroll container. */
export function VirtualTableBody(props: Omit<VirtualRowsProps, 'as'> & { columns: number }) {
  return <VirtualRows {...props} as="tbody" />;
}
