export type DataFolderMode = 'portable' | 'roaming' | 'custom';
export type DataFolderChoice = { mode: 'portable' | 'roaming' } | { mode: 'custom'; path: string };

export interface DataFolderInfo {
  mode: DataFolderMode;
  path: string;
  canChange: boolean;
}

export interface DataFolderPlan {
  id: string;
  path: string;
  action: 'copy' | 'use' | 'same';
  backupPath?: string;
}
